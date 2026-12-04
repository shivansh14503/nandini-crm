import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { findConversionOrganization, organizationNameRuleBlocks } from '../organizations/organization.service.js';
import { redactHiddenLinks, resolveConversionLinks, toConversionPreview } from './lead.conversion.js';
import type { OrganizationDto } from '../organizations/organization.mapper.js';
import type { ContactDto } from '../contacts/contact.mapper.js';

/**
 * Lead conversion links (DAT-01 §7.1): which existing organization / contact Convert links, over an in-memory stand-in
 * for the transaction client. Only the reads the link rules make are faked: equality on plain columns (compared
 * ignoring case, as SQL Server's collation does), `NOT: { id }`, and the name candidate query (every live row; the
 * in-memory ranking then decides, as it does on the real rows). Row-level access scopes (`AND`) are left to the code's
 * own `canAccessRecord` filter.
 */

type Row = Record<string, unknown> & { id: string };

const same = (a: unknown, b: unknown) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);

function matches(row: Row, where: Record<string, unknown>): boolean {
    return Object.entries(where).every(([key, value]) => {
        if (key === 'OR' || key === 'AND') return true;
        if (key === 'NOT') return !matches(row, value as Record<string, unknown>);
        return same(row[key], value);
    });
}

const byCreated = (a: Row, b: Row) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id);

function table(rows: Row[]) {
    return {
        async findFirst({ where }: { where: Record<string, unknown> }) {
            return [...rows].sort(byCreated).find((row) => matches(row, where)) ?? null;
        },
        async findMany({ where, take }: { where: Record<string, unknown>; take?: number }) {
            const found = [...rows].sort(byCreated).filter((row) => matches(row, where));
            return take === undefined ? found : found.slice(0, take);
        },
    };
}

function fakeTx(organizations: Row[], contacts: Row[] = []): TransactionClient {
    return { organization: table(organizations), contact: table(contacts) } as unknown as TransactionClient;
}

let seq = 0;
const org = (organizationName: string, extra: Partial<Row> = {}): Row => ({
    id: `org-${++seq}`,
    accountCode: `ORG-${seq}`,
    organizationName,
    tradeName: organizationName,
    billingCity: null,
    billingState: null,
    accountStatus: 'Active',
    gstNumber: null,
    isDeleted: false,
    assignedTo: 'palak',
    createdBy: 'palak',
    createdAt: `2026-01-${String(seq).padStart(2, '0')}`,
    ...extra,
});
const contact = (mobile: string, extra: Partial<Row> = {}): Row => ({
    id: `con-${++seq}`,
    contactCode: `CON-${seq}`,
    name: `Contact ${seq}`,
    organizationName: 'ACME',
    mobile,
    isDeleted: false,
    assignedTo: 'palak',
    createdBy: 'palak',
    createdAt: `2026-02-${String(seq).padStart(2, '0')}`,
    ...extra,
});

const nameRule = (action: 'block' | 'warn', enabled = true, fields: string[] = ['organizationName', 'tradeName']) => [
    { id: 'organizations.legalName', enabled: true, action: 'block' as const, targets: [{ module: 'organizations' as const, fields: ['organizationName'], scope: 'live' as const }] },
    { id: 'organizations.name', enabled, action, targets: [{ module: 'organizations' as const, fields, scope: 'live' as const }] },
];
const BLOCK = nameRule('block');
const WARN = nameRule('warn');

const admin: AuthUser = { id: 1, username: 'asha', role: 'Admin' };
/** A scoped role: sees only the records it owns or created. */
const palak: AuthUser = { id: 2, username: 'palak', role: 'Sales Executive' };

const isForbiddenAt = (path: string) => (err: unknown) => err instanceof HttpError && err.statusCode === 403 && err.errors?.[0]?.path[0] === path;

describe('organizationNameRuleBlocks', () => {
    it('is true only while organizations.name is on and blocks', () => {
        assert.equal(organizationNameRuleBlocks(BLOCK), true);
        assert.equal(organizationNameRuleBlocks(WARN), false);
        assert.equal(organizationNameRuleBlocks(nameRule('block', false)), false);
        assert.equal(organizationNameRuleBlocks([]), false);
    });
});

describe('findConversionOrganization', () => {
    it('always links an exact legal name, whatever organizations.name says', async () => {
        const acme = org('ACME TRADERS PVT LTD');
        for (const rules of [BLOCK, WARN, nameRule('block', false)]) {
            const found = await findConversionOrganization(fakeTx([acme]), 'acme traders pvt ltd', rules);
            assert.equal(found?.row.id, acme.id);
            assert.equal(found?.matchKind, 'exact');
            assert.equal(found?.matchedField, 'organizationName');
        }
    });

    it('links a canonical twin only while organizations.name blocks', async () => {
        const acme = org('ACME TRADERS PRIVATE LIMITED');
        const blocked = await findConversionOrganization(fakeTx([acme]), 'ACME TRADERS PVT LTD', BLOCK);
        assert.equal(blocked?.row.id, acme.id);
        assert.equal(blocked?.matchKind, 'canonical');
        assert.equal(await findConversionOrganization(fakeTx([acme]), 'ACME TRADERS PVT LTD', WARN), null);
        assert.equal(await findConversionOrganization(fakeTx([acme]), 'ACME TRADERS PVT LTD', nameRule('block', false)), null);
    });

    it('links an exact trade name only while organizations.name blocks', async () => {
        const acme = org('ACME HOLDINGS PVT LTD', { tradeName: 'ACME MART' });
        const blocked = await findConversionOrganization(fakeTx([acme]), 'ACME MART', BLOCK);
        assert.equal(blocked?.row.id, acme.id);
        assert.equal(blocked?.matchedField, 'tradeName');
        assert.equal(await findConversionOrganization(fakeTx([acme]), 'ACME MART', WARN), null);
    });

    it("links a trade name or canonical twin only when organizations.name targets the column that matched", async () => {
        const legalOnly = nameRule('block', true, ['organizationName']);
        const trade = org('ACME TRADERS PVT LTD', { tradeName: 'ACME' });
        // The rule's own lookup (findCompanyNames) ignores a trade-name match here, so the conversion doesn't link it.
        assert.equal(await findConversionOrganization(fakeTx([trade]), 'ACME', legalOnly), null);
        const twin = org('ACME TRADERS PRIVATE LIMITED', { tradeName: null });
        const linked = await findConversionOrganization(fakeTx([twin]), 'ACME TRADERS PVT LTD', legalOnly);
        assert.equal(linked?.row.id, twin.id);
        assert.equal(linked?.matchedField, 'organizationName');
        // Trade name only: the legal-name twin isn't the rule's match either.
        assert.equal(await findConversionOrganization(fakeTx([twin]), 'ACME TRADERS PVT LTD', nameRule('block', true, ['tradeName'])), null);
    });

    it('ignores deleted organizations and blank names', async () => {
        const gone = org('ACME TRADERS PVT LTD', { isDeleted: true });
        assert.equal(await findConversionOrganization(fakeTx([gone]), 'ACME TRADERS PVT LTD', BLOCK), null);
        assert.equal(await findConversionOrganization(fakeTx([org('X')]), '   ', BLOCK), null);
    });
});

describe('resolveConversionLinks', () => {
    it('links an organization the user cannot view by name, flagged hidden (and redacted in the preview)', async () => {
        const theirs = org('ACME TRADERS PVT LTD', { assignedTo: 'nupur', createdBy: 'nupur' });
        const links = await resolveConversionLinks(fakeTx([theirs]), { organizationName: 'ACME TRADERS PVT LTD' }, palak, { organizations: BLOCK });
        assert.equal(links.organization?.row.id, theirs.id);
        assert.equal(links.organization?.visible, false);
        assert.deepEqual(toConversionPreview(links).organization, { visible: false, matchKind: 'exact' });

        const own = await resolveConversionLinks(fakeTx([theirs]), { organizationName: 'ACME TRADERS PVT LTD' }, admin, { organizations: BLOCK });
        assert.deepEqual(toConversionPreview(own).organization, {
            visible: true,
            id: theirs.id,
            code: theirs.accountCode,
            name: theirs.organizationName,
            matchKind: 'exact',
            matchedField: 'organizationName',
        });
    });

    it('refuses an explicit organization or contact the user cannot view (403 on the Convert Lead field)', async () => {
        const theirs = org('ACME TRADERS PVT LTD', { assignedTo: 'nupur', createdBy: 'nupur' });
        await assert.rejects(
            resolveConversionLinks(fakeTx([theirs]), { organizationName: 'OTHER', existingOrganizationId: theirs.id }, palak, { organizations: BLOCK }),
            isForbiddenAt('organizationName'),
        );
        const hidden = contact('+919811234567', { assignedTo: 'nupur', createdBy: 'nupur' });
        await assert.rejects(
            resolveConversionLinks(fakeTx([], [hidden]), { contactMobile: '+919811234567', existingContactId: hidden.id }, palak, { organizations: BLOCK }),
            isForbiddenAt('contactMobile'),
        );
    });

    it('takes an explicit visible pick over the name, and falls back to the name when the pick was deleted', async () => {
        const picked = org('PICKED PVT LTD');
        const named = org('NAMED PVT LTD');
        const links = await resolveConversionLinks(fakeTx([picked, named]), { organizationName: 'NAMED PVT LTD', existingOrganizationId: picked.id }, palak, { organizations: BLOCK });
        assert.equal(links.organization?.row.id, picked.id);
        assert.equal(links.organization?.matchKind, 'selected');

        const deleted = org('GONE PVT LTD', { isDeleted: true });
        const fallback = await resolveConversionLinks(fakeTx([deleted, named]), { organizationName: 'NAMED PVT LTD', existingOrganizationId: deleted.id }, palak, { organizations: BLOCK });
        assert.equal(fallback.organization?.row.id, named.id);
    });

    it('links a contact by mobile only for exactly one visible contact with that exact number', async () => {
        const mobile = '+919811234567';
        const one = contact(mobile);
        assert.equal((await resolveConversionLinks(fakeTx([], [one]), { contactMobile: mobile }, palak, { organizations: BLOCK })).contact?.row.id, one.id);

        // Two contacts share it: the user picks one (or confirms a new one), nothing is linked silently.
        const two = contact(mobile);
        assert.equal((await resolveConversionLinks(fakeTx([], [one, two]), { contactMobile: mobile }, palak, { organizations: BLOCK })).contact, null);

        // The only one is hidden from the user: not linked either.
        const hidden = contact(mobile, { assignedTo: 'nupur', createdBy: 'nupur' });
        assert.equal((await resolveConversionLinks(fakeTx([], [hidden]), { contactMobile: mobile }, palak, { organizations: BLOCK })).contact, null);

        // Another number written differently isn't the same mobile here (the contacts.mobile rule warns about it).
        assert.equal((await resolveConversionLinks(fakeTx([], [contact('9811234567')]), { contactMobile: mobile }, palak, { organizations: BLOCK })).contact, null);
        // Deleted contacts don't count.
        assert.equal((await resolveConversionLinks(fakeTx([], [contact(mobile, { isDeleted: true })]), { contactMobile: mobile }, palak, { organizations: BLOCK })).contact, null);
    });

    it('links the oldest contact with the mobile, even a hidden one, while a contact mobile rule blocks', async () => {
        const mobile = '+919811234567';
        const blockMobile = [{ id: 'contacts.mobile', enabled: true, action: 'block' as const, field: 'mobile', targets: [{ module: 'contacts' as const, fields: ['mobile', 'officePhone'], scope: 'live' as const }] }];
        const rules = { organizations: BLOCK, contacts: blockMobile };
        const hidden = contact(mobile, { assignedTo: 'nupur', createdBy: 'nupur' });
        const links = await resolveConversionLinks(fakeTx([], [hidden]), { contactMobile: mobile }, palak, rules);
        assert.equal(links.contact?.row.id, hidden.id);
        assert.equal(links.contact?.visible, false);
        // The preview names nothing of it.
        assert.deepEqual(toConversionPreview(links).contact, { visible: false });

        // Two or more: the oldest, visible or not.
        const mine = contact(mobile);
        const two = await resolveConversionLinks(fakeTx([], [mine, hidden]), { contactMobile: mobile }, palak, rules);
        assert.equal(two.contact?.row.id, hidden.id);
        assert.equal(two.contact?.visible, false);
        const visible = await resolveConversionLinks(fakeTx([], [mine, hidden]), { contactMobile: mobile }, admin, rules);
        assert.equal(visible.contact?.visible, true);

        // A warn rule (the default) or a block rule that doesn't target contacts' Mobile: today's rule (one visible only).
        for (const contacts of [blockMobile.map((r) => ({ ...r, action: 'warn' as const })), blockMobile.map((r) => ({ ...r, targets: [{ module: 'leads' as const, fields: ['mobile'], scope: 'live' as const }] }))]) {
            assert.equal((await resolveConversionLinks(fakeTx([], [hidden]), { contactMobile: mobile }, palak, { organizations: BLOCK, contacts })).contact, null);
        }
    });

    it('lists only visible same-mobile contacts as candidates, and only when asked', async () => {
        const mobile = '+919811234567';
        const mine = contact(mobile);
        const theirs = contact(mobile, { assignedTo: 'nupur', createdBy: 'nupur' });
        const tx = fakeTx([], [mine, theirs]);
        assert.deepEqual((await resolveConversionLinks(tx, { contactMobile: mobile }, palak, { organizations: BLOCK })).contactCandidates, []);
        const preview = toConversionPreview(await resolveConversionLinks(tx, { contactMobile: mobile }, palak, { organizations: BLOCK }, { candidates: true }));
        assert.deepEqual(preview.contactCandidates, [{ id: mine.id, code: mine.contactCode, name: mine.name, organizationName: 'ACME' }]);
        assert.equal(preview.contact, null);
    });

    it('links nothing when no name or mobile is given', async () => {
        const links = await resolveConversionLinks(fakeTx([org('ACME')], [contact('+919811234567')]), {}, admin, { organizations: BLOCK });
        assert.deepEqual(toConversionPreview(links), { organization: null, contact: null, contactCandidates: [] });
    });
});

describe('redactHiddenLinks (the convert response)', () => {
    const organization = { id: 'org-1', organizationName: 'ACME TRADERS PVT LTD', gstNumber: '27AAPFU0939F1ZV', panNumber: 'AAPFU0939F', assignedTo: 'nupur' } as unknown as OrganizationDto;
    const created = { id: 'con-1', name: 'Ravi', organizationName: 'ACME TRADERS PVT LTD', mobile: '+919811234567' } as unknown as ContactDto;

    it("returns only the id of a linked organization or contact the user can't open", () => {
        const links = {
            organization: { row: {} as never, visible: false, matchKind: 'exact' as const, matchedField: 'organizationName' as const },
            contact: null,
            contactCandidates: [],
        };
        const result = redactHiddenLinks({ organization, contact: created }, links, 'acme traders pvt ltd');
        assert.deepEqual(result.organization, { visible: false, id: 'org-1' });
        // The new contact shows the typed name, not the hidden organization's legal name.
        assert.equal((result.contact as ContactDto).organizationName, 'acme traders pvt ltd');
        const json = JSON.stringify(result);
        for (const secret of ['ACME TRADERS PVT LTD', '27AAPFU0939F1ZV', 'AAPFU0939F', 'nupur']) assert.ok(!json.includes(secret), secret);

        const hiddenContact = redactHiddenLinks({ organization, contact: created }, { ...links, organization: null, contact: { row: {} as never, visible: false } }, 'x');
        assert.deepEqual(hiddenContact.contact, { visible: false, id: 'con-1' });
        assert.equal((hiddenContact.organization as OrganizationDto).gstNumber, '27AAPFU0939F1ZV');
    });
});
