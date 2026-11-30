import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { LINK_FORBIDDEN_MESSAGE, linksFromTarget, relatedChanged, resolveActivityLinks, TARGET_MAPPERS, toLinkTarget } from './activity.links.js';
import { clipLabel } from '../shared/opportunityLabel.js';
import { activityInputSchema } from './activity.validator.js';

const owned = { id: 'r1', assignedTo: 'palak', createdBy: 'palak', isDeleted: false };
const pick = (row: ReturnType<(typeof TARGET_MAPPERS)[keyof typeof TARGET_MAPPERS]>) => ({
    code: row.code,
    label: row.label,
    organization: [row.organizationId ?? null, row.organizationName],
    contact: [row.contactId ?? null, row.contact],
});
const linked = { organizationName: 'ACME', organizationId: 'o1', contact: 'Asha', contactId: 'c1' };

describe('TARGET_MAPPERS', () => {
    it('maps each related module to code, label, organization and contact', () => {
        assert.deepEqual(pick(TARGET_MAPPERS.leads({ ...owned, leadCode: 'LD-0001', name: 'Ravi', organizationName: 'ACME' })), {
            code: 'LD-0001',
            label: 'Ravi',
            organization: [null, 'ACME'],
            contact: [null, ''],
        });
        assert.deepEqual(
            pick(TARGET_MAPPERS.opportunities({ ...owned, ...linked, opportunityCode: 'OPP-0001', opportunityName: null, productCategoryJson: '["CRM","ERP"]' })),
            { code: 'OPP-0001', label: 'CRM, ERP', organization: ['o1', 'ACME'], contact: ['c1', 'Asha'] },
        );
        assert.deepEqual(pick(TARGET_MAPPERS.contacts({ ...owned, id: 'c7', contactCode: 'CON-0007', name: 'Meera', organizationName: 'ACME', organizationId: 'o1' })), {
            code: 'CON-0007',
            label: 'Meera',
            organization: ['o1', 'ACME'],
            contact: ['c7', 'Meera'],
        });
        assert.deepEqual(pick(TARGET_MAPPERS.organizations({ ...owned, id: 'o9', assignedTo: null, accountCode: 'ORG-0009', organizationName: 'GLOBEX' })), {
            code: 'ORG-0009',
            label: 'GLOBEX',
            organization: ['o9', 'GLOBEX'],
            contact: [null, ''],
        });
        assert.equal(TARGET_MAPPERS.organizations({ ...owned, assignedTo: null, accountCode: 'ORG-1', organizationName: 'X' }).assignedTo, '');
        assert.deepEqual(pick(TARGET_MAPPERS.quotations({ ...owned, ...linked, quotationCode: 'QT-0001', quotationTitle: 'Annual licence' })), {
            code: 'QT-0001',
            label: 'Annual licence',
            organization: ['o1', 'ACME'],
            contact: ['c1', 'Asha'],
        });
        assert.equal(TARGET_MAPPERS.tickets({ ...owned, ...linked, ticketNumber: 'TKT-1', ticketSubject: null }).label, 'ACME');
        assert.equal(TARGET_MAPPERS.tickets({ ...owned, ...linked, ticketNumber: 'TKT-1', ticketSubject: 'Login fails' }).label, 'Login fails');
        assert.equal(TARGET_MAPPERS.contracts({ ...owned, ...linked, contractNumber: 'CTR-1', contractTitle: '' }).label, 'ACME');
        assert.equal(TARGET_MAPPERS.contracts({ ...owned, ...linked, contractNumber: 'CTR-1', contractTitle: 'AMC' }).module, 'contracts');
    });

    it("clips a nameless opportunity's product list to the Related To column", () => {
        const products = Array.from({ length: 12 }, (_, i) => `Product category number ${String(i + 1).padStart(2, '0')}`);
        const row = { ...owned, ...linked, opportunityCode: 'OPP-0002', opportunityName: null, productCategoryJson: JSON.stringify(products) };
        const label = TARGET_MAPPERS.opportunities(row).label;
        assert.ok(products.join(', ').length > 200);
        assert.equal(label.length, 200);
        assert.ok(label.startsWith('Product category number 01, Product category number 02'));
        assert.ok(label.endsWith('…'));
        // A name or a short list is kept as it is.
        assert.equal(TARGET_MAPPERS.opportunities({ ...row, opportunityName: 'Renewal 2026' }).label, 'Renewal 2026');
        assert.equal(TARGET_MAPPERS.opportunities({ ...row, productCategoryJson: '["CRM"]' }).label, 'CRM');
    });

    it('clips labels without splitting a surrogate pair', () => {
        assert.equal(clipLabel('abcdef', 6), 'abcdef');
        assert.equal(clipLabel('abcdefg', 6), 'abcde…');
        assert.equal(clipLabel('abc  defg', 6), 'abc…');
        assert.equal(clipLabel('abcd😀ef', 6), 'abcd…');
    });

    it('drops the check-only fields for the picker', () => {
        const target = toLinkTarget(TARGET_MAPPERS.leads({ ...owned, leadCode: 'LD-1', name: 'Ravi', organizationName: null }));
        assert.ok(!('isDeleted' in target) && !('createdBy' in target));
        assert.equal(target.organizationName, '');
        assert.ok(!('organizationId' in target && target.organizationId !== undefined));
    });
});

describe('linksFromTarget / relatedChanged', () => {
    const target = toLinkTarget(TARGET_MAPPERS.quotations({ ...owned, ...linked, quotationCode: 'QT-1', quotationTitle: 'Q' }));

    it('fills organization and contact from a picked record', () => {
        assert.deepEqual(linksFromTarget({}, target), { organization: { id: 'o1', name: 'ACME' }, contact: { id: 'c1', name: 'Asha' } });
        assert.deepEqual(linksFromTarget({}, null), { organization: null, contact: null });
    });

    it('lets explicit ids win', () => {
        assert.deepEqual(linksFromTarget({ organizationId: 'o2', contactId: 'c2' }, target), { organization: null, contact: null });
        assert.deepEqual(linksFromTarget({ contactId: 'c2' }, target).organization, { id: 'o1', name: 'ACME' });
    });

    it('tells a newly picked record from the stored one', () => {
        const stored = { relatedModule: 'leads', relatedId: 'l1' };
        assert.equal(relatedChanged({ relatedModule: 'leads', relatedId: 'l1' }, stored), false);
        assert.equal(relatedChanged({ relatedModule: 'leads', relatedId: 'l2' }, stored), true);
        assert.equal(relatedChanged({}, stored), true);
        assert.equal(relatedChanged({ relatedModule: 'leads', relatedId: 'l1' }, undefined), true);
        assert.equal(relatedChanged({}, undefined), false);
    });
});

describe('resolveActivityLinks', () => {
    const lead = { id: 'l1', leadCode: 'LD-0001', name: 'Ravi', organizationName: 'ACME', assignedTo: 'ravi', createdBy: 'ravi', isDeleted: false };
    const tx = {
        lead: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === lead.id ? lead : null) },
        organization: {
            findUnique: async ({ where }: { where: { id: string } }) => (where.id === 'o2' ? { id: 'o2', organizationName: 'GLOBEX', isDeleted: false } : null),
            findFirst: async ({ where }: { where: { organizationName: string } }) => (where.organizationName === 'ACME' ? { id: 'o1', organizationName: 'ACME' } : null),
        },
        contact: { findFirst: async () => null, findUnique: async () => null },
    } as unknown as TransactionClient;
    const input = (body: Record<string, unknown>) =>
        activityInputSchema.parse({ followupType: 'Call', subject: 'Call back', assignedTo: 'palak', startAt: '2026-11-26T10:00:00+05:30', ...body });
    const exec: AuthUser = { id: 1, username: 'palak', role: 'Sales Executive' };
    const owner: AuthUser = { id: 2, username: 'ravi', role: 'Sales Executive' };

    it('stores the code and label of a picked record and links its organization by name', async () => {
        const links = await resolveActivityLinks(tx, input({ relatedModule: 'leads', relatedId: 'l1', relatedTo: 'typed' }), undefined, owner);
        assert.deepEqual(links, {
            relatedModule: 'leads',
            relatedId: 'l1',
            relatedTo: 'Ravi',
            relatedCode: 'LD-0001',
            organization: { id: 'o1', name: 'ACME' },
            contact: { id: null, name: '' },
        });
    });

    it("refuses linking a record the user can't access, unless it is unchanged", async () => {
        await assert.rejects(
            resolveActivityLinks(tx, input({ relatedModule: 'leads', relatedId: 'l1' }), undefined, exec),
            (err: unknown) => err instanceof HttpError && err.statusCode === 403 && err.message === LINK_FORBIDDEN_MESSAGE,
        );
        const previous = { relatedModule: 'leads', relatedId: 'l1', relatedTo: 'Ravi', relatedCode: 'LD-0001', organizationId: null, contactId: null };
        const links = await resolveActivityLinks(tx, input({ relatedModule: 'leads', relatedId: 'l1', organizationName: 'Typed Org' }), previous, exec);
        assert.equal(links.relatedCode, 'LD-0001');
        // An unchanged record doesn't refill the organization: the typed name stays.
        assert.deepEqual(links.organization, { id: null, name: 'TYPED ORG' });
    });

    it('validates explicit ids and lets them win over the picked record', async () => {
        const links = await resolveActivityLinks(tx, input({ relatedModule: 'leads', relatedId: 'l1', organizationId: 'o2' }), undefined, owner);
        assert.deepEqual(links.organization, { id: 'o2', name: 'GLOBEX' });
        await assert.rejects(resolveActivityLinks(tx, input({ organizationId: 'missing' }), undefined, owner), (err: unknown) => err instanceof HttpError && err.statusCode === 400);
        await assert.rejects(resolveActivityLinks(tx, input({ relatedModule: 'leads', relatedId: 'zz' }), undefined, owner), (err: unknown) => err instanceof HttpError && err.statusCode === 400);
    });

    it('keeps a deleted organization / contact on a system write (it mirrors a record that still points at them)', async () => {
        const deletedTx = {
            organization: { findUnique: async () => ({ id: 'o9', organizationName: 'OLD CO', isDeleted: true }) },
            contact: { findUnique: async () => ({ id: 'c9', name: 'Gone', isDeleted: true }) },
        } as unknown as TransactionClient;
        const body = input({ organizationId: 'o9', contactId: 'c9' });
        const deleted = (err: unknown) => err instanceof HttpError && err.statusCode === 400 && /has been deleted/.test(err.message);
        // A user can't newly link a deleted record…
        await assert.rejects(resolveActivityLinks(deletedTx, body, undefined, owner), deleted);
        // …but a system insert (user null) keeps the links of the record it mirrors.
        const links = await resolveActivityLinks(deletedTx, body, undefined, null);
        assert.deepEqual(links.organization, { id: 'o9', name: 'OLD CO' });
        assert.deepEqual(links.contact, { id: 'c9', name: 'Gone' });
        // A missing record is still refused.
        const missingTx = { organization: { findUnique: async () => null }, contact: { findUnique: async () => null } } as unknown as TransactionClient;
        await assert.rejects(resolveActivityLinks(missingTx, body, undefined, null), (err: unknown) => err instanceof HttpError && err.statusCode === 400);
    });

    it('uses rows the caller already holds instead of reading them again, with the same result and checks', async () => {
        const reads: string[] = [];
        const counting = {
            lead: { findUnique: async (args: { where: { id: string } }) => (reads.push('lead'), tx.lead.findUnique(args as never)) },
            organization: { findUnique: async () => (reads.push('organization'), { id: 'o2', organizationName: 'GLOBEX', isDeleted: false }) },
            contact: { findUnique: async () => (reads.push('contact'), { id: 'c1', name: 'Asha', isDeleted: false }) },
        } as unknown as TransactionClient;
        const body = input({ relatedModule: 'leads', relatedId: 'l1', organizationId: 'o2', contactId: 'c1' });
        const read = await resolveActivityLinks(counting, body, undefined, owner);
        assert.deepEqual(reads, ['lead', 'organization', 'contact']);
        reads.length = 0;
        const known = { related: TARGET_MAPPERS.leads(lead), organization: { id: 'o2', name: 'GLOBEX' }, contact: { id: 'c1', name: 'Asha' } };
        assert.deepEqual(await resolveActivityLinks(counting, body, undefined, owner, known), read);
        assert.deepEqual(reads, []);
        // The related record's checks still run on the row passed in.
        await assert.rejects(resolveActivityLinks(counting, body, undefined, exec, known), (err: unknown) => err instanceof HttpError && err.statusCode === 403);
        // A row for another record than the input names is ignored.
        await resolveActivityLinks(counting, body, undefined, owner, { related: { ...known.related, id: 'l2' }, organization: { id: 'o3', name: 'X' } });
        assert.deepEqual(reads, ['lead', 'organization', 'contact']);
    });
});
