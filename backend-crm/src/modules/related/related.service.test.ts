import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { contactListQueries } from '../contacts/contact.listQuery.js';
import { leadListQueries } from '../leads/lead.listQuery.js';
import { opportunityListQueries } from '../opportunities/opportunity.listQuery.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { ProductDto } from '../products/product.mapper.js';
import { composeProductRow, relatedContextOf, relatedWhere, RELATED_MODULES_OF } from './related.service.js';

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };

describe('relatedContextOf (the drawer\'s extractEntityContext)', () => {
    it('takes an organization\'s own id and name as its links', () => {
        const ctx = relatedContextOf('organization', { id: 'o1', organizationName: ' ACME PVT LTD ', accountCode: 'ORG-1' });
        assert.equal(ctx.orgId, 'o1');
        assert.equal(ctx.orgName, 'acme pvt ltd');
        assert.equal(ctx.contactId, '');
        assert.equal(ctx.title, 'ACME PVT LTD');
    });

    it('takes a contact\'s own id / name and its organization link', () => {
        const ctx = relatedContextOf('contact', { id: 'c1', name: 'Rajesh Sharma', organizationId: 'o1', organizationName: 'ACME' });
        assert.equal(ctx.contactId, 'c1');
        assert.equal(ctx.contactName, 'rajesh sharma');
        assert.equal(ctx.orgId, 'o1');
    });

    it('falls back to the title for the organization name, as the drawer did', () => {
        const ctx = relatedContextOf('ticket', { id: 't1', name: '', opportunityCode: '' });
        assert.equal(ctx.orgName, '');
        const opp = relatedContextOf('opportunity', { id: 'p1', opportunityCode: 'OPP-9', organizationName: '' });
        assert.equal(opp.orgName, 'opp-9');
        assert.equal(opp.oppId, 'p1');
    });
});

describe('relatedWhere', () => {
    it('lists only the modules the entity\'s Related tab shows', () => {
        const ctx = relatedContextOf('ticket', { id: 't1', organizationId: 'o1' });
        assert.equal(relatedWhere('leads', ctx, admin), null);
        assert.equal(relatedWhere('opportunities', ctx, admin), null);
    });

    it('a converted lead lists the organization, contact and opportunity of its conversion, by id only (CRM-386)', () => {
        const ctx = relatedContextOf('lead', {
            id: 'l1',
            organizationName: 'ACME',
            convertedOrganizationId: 'o1',
            convertedContactId: 'c1',
            convertedOpportunityId: 'p1',
        });
        assert.deepEqual(RELATED_MODULES_OF.lead, ['organizations', 'contacts', 'opportunities']);
        const org = relatedWhere('organizations', ctx, admin)!;
        assert.match(org.sql, /^\[o\]\.\[id\] = \?$/);
        assert.deepEqual(org.values, ['o1']);
        const contact = relatedWhere('contacts', ctx, admin)!;
        assert.match(contact.sql, /^\[c\]\.\[id\] = \?$/);
        assert.deepEqual(contact.values, ['c1']);
        const opp = relatedWhere('opportunities', ctx, admin)!;
        assert.match(opp.sql, /^\[o\]\.\[id\] = \?$/);
        assert.deepEqual(opp.values, ['p1']);
        assert.equal(relatedWhere('quotations', ctx, admin), null);
    });

    it('a lead not converted yet lists nothing, even when an organization shares its name', () => {
        const ctx = relatedContextOf('lead', { id: 'l1', organizationName: 'ACME', name: 'Ravi' });
        for (const m of ['organizations', 'contacts', 'opportunities'] as const) assert.equal(relatedWhere(m, ctx, admin)!.sql, '1 = 0');
    });

    it('a record lists only its own contact and organization, never the rest of its organization (CRM-591)', () => {
        for (const e of ['opportunity', 'quotation', 'ticket', 'contract'] as const) {
            const ctx = relatedContextOf(e, { id: 'r1', organizationId: 'o1', organizationName: 'ACME', contactId: 'c1', contact: 'Ravi' });
            const contacts = relatedWhere('contacts', ctx, admin)!;
            assert.equal(contacts.sql, '[c].[id] = ?');
            assert.deepEqual(contacts.values, ['c1']);
            const orgs = relatedWhere('organizations', ctx, admin)!;
            assert.equal(orgs.sql, '[o].[id] = ?');
            assert.deepEqual(orgs.values, ['o1']);
        }
        // Saved without the links: the contact by name within its organization, the organization by name.
        const unlinked = relatedContextOf('ticket', { id: 't1', organizationName: 'ACME', contact: 'Ravi' });
        const contacts = relatedWhere('contacts', unlinked, admin)!;
        assert.match(contacts.sql, /^\(LTRIM\(RTRIM\(\[c\]\.\[name\]\)\) = \? AND LTRIM\(RTRIM\(\[c\]\.\[organizationName\]\)\) = \?\)$/);
        assert.deepEqual(contacts.values, ['ravi', 'acme']);
        assert.deepEqual(relatedWhere('organizations', unlinked, admin)!.values, ['acme']);
        // No contact at all: none.
        assert.equal(relatedWhere('contacts', relatedContextOf('contract', { id: 'k1', organizationId: 'o1' }), admin)!.sql, '1 = 0');
        // An organization still lists all its contacts.
        assert.equal(relatedWhere('contacts', relatedContextOf('organization', { id: 'o1', organizationName: 'ACME' }), admin)!.sql, '[c].[organizationId] = ?');
    });

    it('a contact\'s opportunities, quotations, tickets and contracts are by contact id only', () => {
        const ctx = relatedContextOf('contact', { id: 'c1', name: 'Ravi', organizationId: 'o1' });
        for (const [module, alias] of [['opportunities', 'o'], ['quotations', 'q'], ['tickets', 't'], ['contracts', 'ct']] as const) {
            const where = relatedWhere(module, ctx, admin)!;
            assert.equal(where.sql, `[${alias}].[contactId] = ?`);
            assert.deepEqual(where.values, ['c1']);
        }
    });

    it('a product\'s quotations and opportunities hold it on a line item', () => {
        const ctx = relatedContextOf('product', { id: 'p1', productName: 'Tally' });
        assert.match(relatedWhere('quotations', ctx, admin)!.sql, /\[dbo\]\.\[QuotationLineItem\] AS \[li\] WHERE \[li\]\.\[quotationId\] = \[q\]\.\[id\] AND \[li\]\.\[productId\] = \?/);
        assert.match(relatedWhere('opportunities', ctx, admin)!.sql, /\[dbo\]\.\[OpportunityLineItem\]/);
        const orgs = relatedWhere('organizations', ctx, admin)!;
        assert.match(orgs.sql, /\[o\]\.\[id\] IN \(SELECT \[q\]\.\[organizationId\]/);
        assert.match(orgs.sql, /\[o\]\.\[id\] IN \(SELECT \[op\]\.\[organizationId\]/);
    });

    it('an opportunity\'s quotations and contracts are by opportunity id; an organization\'s leads only those converted into it', () => {
        const opp = relatedContextOf('opportunity', { id: 'p1', organizationId: 'o1' });
        assert.equal(relatedWhere('quotations', opp, admin)!.sql, '[q].[opportunityId] = ?');
        assert.equal(relatedWhere('contracts', opp, admin)!.sql, '[ct].[opportunityId] = ?');
        // Its sub-opportunities, any status (CRM-621).
        const subs = relatedWhere('sub_opportunities', opp, admin)!;
        assert.equal(subs.sql, '[so].[opportunityId] = ?');
        assert.deepEqual(subs.values, ['p1']);
        assert.equal(relatedWhere('sub_opportunities', relatedContextOf('organization', { id: 'o1' }), admin), null);
        const leads = relatedWhere('leads', relatedContextOf('organization', { id: 'o1', organizationName: 'ACME ' }), admin)!;
        assert.equal(leads.sql, '[l].[convertedOrganizationId] = ?');
        assert.deepEqual(leads.values, ['o1']);
    });

    it('a contact and an opportunity list the converted lead behind them, by id only (CRM-493)', () => {
        assert.ok(RELATED_MODULES_OF.contact.includes('leads'));
        assert.ok(RELATED_MODULES_OF.opportunity.includes('leads'));
        const contact = relatedWhere('leads', relatedContextOf('contact', { id: 'c1', name: 'Ravi', organizationId: 'o1', organizationName: 'ACME' }), admin)!;
        assert.equal(contact.sql, '[l].[convertedContactId] = ?');
        assert.deepEqual(contact.values, ['c1']);
        const opp = relatedWhere('leads', relatedContextOf('opportunity', { id: 'p1', organizationId: 'o1', organizationName: 'ACME' }), admin)!;
        assert.equal(opp.sql, '[l].[convertedOpportunityId] = ?');
        assert.deepEqual(opp.values, ['p1']);
        // An organization's leads are only those converted into it, never unconverted ones sharing its name (CRM-591).
        const org = relatedWhere('leads', relatedContextOf('organization', { id: 'o1', organizationName: 'ACME' }), admin)!;
        assert.equal(org.sql, '[l].[convertedOrganizationId] = ?');
    });

    it('a quotation or contract lists only its own opportunity, never the organization\'s others (CRM-590)', () => {
        for (const e of ['quotation', 'contract'] as const) {
            const ctx = relatedContextOf(e, { id: 'r1', organizationId: 'o1', opportunityId: 'p1', opportunityCode: 'OPP-1', organizationName: 'ACME' });
            const where = relatedWhere('opportunities', ctx, admin)!;
            assert.equal(where.sql, '[o].[id] = ?');
            assert.deepEqual(where.values, ['p1']);
            // No opportunity linked: none (a contract's opportunity is optional), not the organization's.
            const unlinked = relatedWhere('opportunities', relatedContextOf(e, { id: 'r1', organizationId: 'o1', organizationName: 'ACME' }), admin)!;
            assert.equal(unlinked.sql, '1 = 0');
        }
        // A quotation saved without the link still finds its opportunity by number.
        const byCode = relatedWhere('opportunities', relatedContextOf('quotation', { id: 'q1', opportunityCode: 'OPP-1' }), admin)!;
        assert.deepEqual(byCode.values, ['opp-1']);
    });

    it('an organization lists its member organizations by their parent link (CRM-303)', () => {
        const ctx = relatedContextOf('organization', { id: 'o1', organizationName: 'ACME' });
        assert.ok(RELATED_MODULES_OF.organization.includes('member_organizations'));
        const members = relatedWhere('member_organizations', ctx, admin)!;
        assert.match(members.sql, /^\[o\]\.\[parentOrganizationId\] = \?$/);
        assert.deepEqual(members.values, ['o1']);
        // Only an organization has members.
        assert.equal(relatedWhere('member_organizations', relatedContextOf('contact', { id: 'c1', organizationId: 'o1' }), admin), null);
    });

    it('an organization lists the organizations naming it Partner Company, or whose converted leads did (CRM-659, CRM-663)', () => {
        const ctx = relatedContextOf('organization', { id: 'o1', organizationName: ' Acme Partners ' });
        assert.ok(RELATED_MODULES_OF.organization.includes('customers'));
        const customers = relatedWhere('customers', ctx, admin)!;
        // Never itself. An organization whose own Partner Company is this one's name (CRM-663); one without its own,
        // when a live, converted lead converted into it names this one.
        assert.match(customers.sql, /^\(\[o\]\.\[id\] <> \? AND/);
        assert.match(customers.sql, /LTRIM\(RTRIM\(ISNULL\(\[o\]\.\[partnerCompany\], N''\)\)\) = \?\s+OR \(LTRIM\(RTRIM\(ISNULL\(\[o\]\.\[partnerCompany\], N''\)\)\) = N'' AND/);
        assert.match(customers.sql, /\[l\]\.\[isDeleted\] = 0/);
        assert.match(customers.sql, /\[l\]\.\[convertedOrganizationId\] IS NOT NULL/);
        assert.match(customers.sql, /LTRIM\(RTRIM\(\[l\]\.\[partnerCompany\]\)\) = \?/);
        assert.deepEqual(customers.values, ['o1', 'acme partners', 'acme partners']);
        // Only an organization has customers.
        for (const e of ['contact', 'lead', 'opportunity'] as const) assert.equal(relatedWhere('customers', relatedContextOf(e, { id: 'r1', organizationId: 'o1' }), admin), null, e);
    });

    it('a referral lists the organizations naming it Referred By, or whose converted leads did, by id (CRM-659, CRM-663)', () => {
        assert.deepEqual(RELATED_MODULES_OF.referral, ['customers']);
        const ctx = relatedContextOf('referral', { id: 'r1', name: 'Ravi Kumar' });
        const customers = relatedWhere('customers', ctx, admin)!;
        // An organization whose own Referred By is the referral (CRM-663); one without its own, through its converted leads.
        assert.match(customers.sql, /^\(\[o\]\.\[referredById\] = \?\s+OR \(\[o\]\.\[referredById\] IS NULL AND/);
        assert.match(customers.sql, /\[l\]\.\[convertedOrganizationId\] IS NOT NULL AND \[l\]\.\[referredById\] = \?\)\)\)$/);
        assert.doesNotMatch(customers.sql, /partnerCompany/);
        assert.deepEqual(customers.values, ['r1', 'r1']);
        // Nothing else of a referral is a related module.
        assert.equal(relatedWhere('organizations', ctx, admin), null);
    });

    it('a sub-opportunity lists its own organization, contact and lines, and its parent\'s quotations, contracts and leads (CRM-660)', () => {
        assert.deepEqual(RELATED_MODULES_OF['sub-opportunity'], ['quotations', 'contracts', 'contacts', 'organizations', 'products', 'leads']);
        const ctx = relatedContextOf('sub-opportunity', {
            id: 's1',
            subOpportunityCode: 'OPP-0001-S1',
            opportunityId: 'p1',
            opportunityCode: 'OPP-0001',
            organizationId: 'o1',
            contactId: 'c1',
            details: { organizationName: ' ACME ', contact: 'Ravi' },
            lineItems: [{ productId: 'pr1', productName: 'Tally' }],
        });
        assert.equal(ctx.title, 'ACME');
        assert.equal(ctx.oppId, 'p1');
        assert.equal(ctx.lineItems.length, 1);
        for (const [module, sql] of [
            ['quotations', '[q].[opportunityId] = ?'],
            ['contracts', '[ct].[opportunityId] = ?'],
            ['leads', '[l].[convertedOpportunityId] = ?'],
        ] as const) {
            const where = relatedWhere(module, ctx, admin)!;
            assert.equal(where.sql, sql, module);
            // The parent opportunity's, never the sub-opportunity's own id.
            assert.deepEqual(where.values, ['p1'], module);
        }
        assert.deepEqual(relatedWhere('organizations', ctx, admin)!.values, ['o1']);
        assert.deepEqual(relatedWhere('contacts', ctx, admin)!.values, ['c1']);
        // Never its siblings, nor tickets.
        assert.equal(relatedWhere('sub_opportunities', ctx, admin), null);
        assert.equal(relatedWhere('tickets', ctx, admin), null);
    });
});

describe('composeProductRow', () => {
    const product = { id: 'p1', productName: 'Tally Prime', productCode: 'PRD-1', status: 'Inactive' } as unknown as ProductDto;

    it('is the catalogue product only, without the line item values (CRM-446)', () => {
        const row = composeProductRow({ id: 'li1', productId: 'p1', productName: 'Tally Prime', quantity: 2, tallySerialNo: '712345678' }, product);
        assert.equal(row.id, 'p1');
        assert.equal(row.productId, 'p1');
        assert.equal(row.serialNumber, 'PRD-1');
        assert.equal(row.status, 'Inactive');
        assert.equal(row.quantity, undefined);
        assert.equal(row.tallySerialNo, undefined);
    });

    it('a typed product without a catalogue match keeps its name and counts as Active', () => {
        const row = composeProductRow({ id: 'li2', productId: '', productName: 'Custom work' }, undefined);
        assert.equal(row.id, 'typed:custom work');
        assert.equal(row.productName, 'Custom work');
        assert.equal(row.serialNumber, '-');
        assert.equal(row.status, 'Active');
    });
});

describe('related records follow the records the user may open, not the list (CRM-493)', () => {
    // Creates leads and converts them; the Contacts / Organizations lists are off (View None), Opportunities are Own.
    const creator: AuthUser = { id: 2, username: 'nupur', role: 'Creator' };
    const NOTHING = /1 = 0/;
    let sql: string[] = [];

    const capture = () => {
        sql = [];
        // The client is a proxy without own methods: swap the property, put back after each test.
        Object.assign(prisma, {
            $queryRaw: async (query: Prisma.Sql) => {
                sql.push(query.sql);
                return query.sql.includes("COUNT(*)") ? [{ total: 0 }] : [];
            },
        });
    };
    const queryRaw = prisma.$queryRaw;
    afterEach(() => {
        Object.assign(prisma, { $queryRaw: queryRaw });
        setSnapshotForTests(null);
    });

    it('counts and pages related records at the open scope: View None still lists them, Own lists the user\'s', async () => {
        setSnapshotForTests([
            {
                name: 'Creator',
                adminPanel: false,
                permissions: { leads: { view: 'none', create: 'all' }, contacts: { view: 'none', create: 'all' }, opportunities: { view: 'own', create: 'all' } },
            },
        ]);
        capture();
        await contactListQueries.countWhere(relatedWhere('contacts', relatedContextOf('lead', { id: 'l1', convertedContactId: 'c1' }), creator)!, creator);
        assert.equal(sql.length, 1);
        assert.doesNotMatch(sql[0], NOTHING);

        capture();
        await opportunityListQueries.countWhere(relatedWhere('opportunities', relatedContextOf('lead', { id: 'l1', convertedOpportunityId: 'p1' }), creator)!, creator);
        // Own: assigned to or created by the user (the converter creates the records).
        assert.match(sql[0], /\[o\]\.\[assignedTo\] IN \(\?\) OR \[o\]\.\[createdBy\] IN \(\?\)/);
        assert.doesNotMatch(sql[0], NOTHING);
    });

    it('reads the lead itself at the open scope, while reports keep the list scope', async () => {
        setSnapshotForTests([{ name: 'Creator', adminPanel: false, permissions: { leads: { view: 'none', create: 'all' } } }]);
        capture();
        await leadListQueries.fullRows({ ids: ['l1'] }, creator, 'view');
        assert.doesNotMatch(sql[0], NOTHING);
        capture();
        await leadListQueries.fullRows({ ids: ['l1'] }, creator);
        assert.match(sql[0], NOTHING);
    });

    it('a module with no right at all stays shut', async () => {
        setSnapshotForTests([{ name: 'Creator', adminPanel: false, permissions: { leads: { view: 'none', create: 'all' } } }]);
        capture();
        await contactListQueries.countWhere(relatedWhere('contacts', relatedContextOf('lead', { id: 'l1', convertedContactId: 'c1' }), creator)!, creator);
        assert.match(sql[0], NOTHING);
    });
});
