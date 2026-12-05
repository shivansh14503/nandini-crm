import type { MassModuleKey } from '../mass-actions/massAction.modules.js';

/**
 * "Linked since" for "Undo this import" (DAT-04 PR D, spec §5.3): the records that point at a record the import created
 * and were not themselves created by that import (another person's contact on an imported organization, a quotation on
 * an imported opportunity…). A created record with any such link is never deleted by the undo, whatever the admin
 * ticks: deleting it would orphan work done since. Only live children count; the record's own follow-up activities do
 * not (the module's delete cancels them with it). Pure: statement text and parameters only, unit tested in
 * importUndo.plan.test.ts.
 *
 * A child "created by this import" has a CREATE entry under the import's request id. Links by id need no date: any link
 * to a record the import created was made after the import started. Links by name (an organization's leads, a partner
 * company's tickets) also need the child to be newer than the import, since older rows may carry the same name.
 */

export interface UndoLinkSpec {
    /** `<Table>.<column>`. */
    key: string;
    /** What the reason calls the children: "contact" / "contacts". */
    one: string;
    many: string;
    table: string;
    /** The child column holding the parent id (or, `byName`, the parent's name). */
    column: string;
    /** Polymorphic link: the column naming the parent's module, and its value. */
    moduleColumn?: string;
    moduleValue?: string;
    /** Activities: leave out follow-up activities (they belong to their lead / opportunity and go with it). */
    skipFollowUps?: boolean;
    /** Link by name: the parent column the child's `column` holds (matched only for children newer than the import). */
    byName?: string;
    /** The child has no `isDeleted` / audit entry of its own (line items): its parent row is checked instead. */
    via?: { table: string; column: string };
}

const fk = (table: string, column: string, one: string, many: string, extra: Partial<UndoLinkSpec> = {}): UndoLinkSpec => ({ key: `${table}.${column}`, one, many, table, column, ...extra });
const related = (module: string): UndoLinkSpec => ({
    key: 'Activity.relatedId',
    one: 'activity',
    many: 'activities',
    table: 'Activity',
    column: 'relatedId',
    moduleColumn: 'relatedModule',
    moduleValue: module,
    skipFollowUps: true,
});

/** The table of each module's records. */
export const UNDO_TABLES: Readonly<Record<MassModuleKey, string>> = {
    leads: 'Lead',
    contacts: 'Contact',
    organizations: 'Organization',
    opportunities: 'Opportunity',
    quotations: 'Quotation',
    contracts: 'Contract',
    tickets: 'Ticket',
    referrals: 'Referral',
    activities: 'Activity',
    products: 'Product',
    'partner-companies': 'PartnerCompany',
};

/**
 * The links that keep a created record (spec §5.3, checked against the schema): Referral links run through Lead /
 * Opportunity `referredById`, and a partner company is named by tickets (`Ticket.partnerCompany`), not by referrals.
 */
export const IMPORT_UNDO_LINKS: Readonly<Record<MassModuleKey, readonly UndoLinkSpec[]>> = {
    organizations: [
        fk('Contact', 'organizationId', 'contact', 'contacts'),
        fk('Lead', 'organizationName', 'lead', 'leads', { byName: 'organizationName' }),
        fk('Lead', 'convertedOrganizationId', 'converted lead', 'converted leads'),
        fk('Opportunity', 'organizationId', 'opportunity', 'opportunities'),
        fk('Quotation', 'organizationId', 'quotation', 'quotations'),
        fk('Contract', 'organizationId', 'contract', 'contracts'),
        fk('Ticket', 'organizationId', 'ticket', 'tickets'),
        fk('Activity', 'organizationId', 'activity', 'activities', { skipFollowUps: true }),
        related('organizations'),
        fk('Organization', 'parentOrganizationId', 'child organization', 'child organizations'),
    ],
    contacts: [
        fk('Opportunity', 'contactId', 'opportunity', 'opportunities'),
        fk('Quotation', 'contactId', 'quotation', 'quotations'),
        fk('Contract', 'contactId', 'contract', 'contracts'),
        fk('Ticket', 'contactId', 'ticket', 'tickets'),
        fk('Activity', 'contactId', 'activity', 'activities', { skipFollowUps: true }),
        related('contacts'),
        fk('Lead', 'convertedContactId', 'converted lead', 'converted leads'),
    ],
    leads: [related('leads')],
    opportunities: [
        fk('Quotation', 'opportunityId', 'quotation', 'quotations'),
        fk('Contract', 'opportunityId', 'contract', 'contracts'),
        related('opportunities'),
        fk('Lead', 'convertedOpportunityId', 'converted lead', 'converted leads'),
    ],
    quotations: [fk('Quotation', 'revisionOfId', 'revision', 'revisions'), related('quotations')],
    contracts: [related('contracts')],
    tickets: [related('tickets')],
    referrals: [fk('Lead', 'referredById', 'lead', 'leads'), fk('Opportunity', 'referredById', 'opportunity', 'opportunities')],
    activities: [],
    products: [
        fk('OpportunityLineItem', 'productId', 'opportunity line item', 'opportunity line items', { via: { table: 'Opportunity', column: 'opportunityId' } }),
        fk('QuotationLineItem', 'productId', 'quotation line item', 'quotation line items', { via: { table: 'Quotation', column: 'quotationId' } }),
    ],
    'partner-companies': [fk('Ticket', 'partnerCompany', 'ticket', 'tickets', { byName: 'partnerName' })],
};

/** A statement and its positional parameters (`@P1`…), for `$queryRawUnsafe`. */
export interface Sql {
    sql: string;
    params: unknown[];
}

const q = (name: string) => `[${name.replace(/]/g, '')}]`;
const table = (name: string) => `[dbo].${q(name)}`;
const nstr = (value: string) => `N'${value.replace(/'/g, "''")}'`;

/**
 * One statement counting, per created record (`id`) and link (`k`), its live children not created by the import.
 * `ids` go in as one JSON parameter (`OPENJSON`), so any number stays one parameter; callers still batch by 1,000.
 * Returns null when the module has no links.
 */
export function linkCountsSql(module: MassModuleKey, ids: readonly string[], importId: string, since: Date): Sql | null {
    const links = IMPORT_UNDO_LINKS[module];
    if (links.length === 0 || ids.length === 0) return null;
    const params: unknown[] = [JSON.stringify(ids), importId, since];
    const idsRef = '@P1';
    const importRef = '@P2';
    const sinceRef = '@P3';
    const parent = table(UNDO_TABLES[module]);
    const notByImport = (alias: string) =>
        `NOT EXISTS (SELECT 1 FROM [dbo].[AuditLog] a WHERE a.[requestId] = ${importRef} AND a.[action] = N'CREATE' AND a.[entityId] = ${alias}.[id])`;
    const parts = links.map((link) => {
        const where: string[] = [];
        let from: string;
        let idColumn: string;
        if (link.byName) {
            from = `${parent} p JOIN ${table(link.table)} t ON t.${q(link.column)} = p.${q(link.byName)}`;
            idColumn = 'p.[id]';
            where.push(`p.[id] IN (SELECT [value] FROM OPENJSON(${idsRef}))`, `t.[createdAt] > ${sinceRef}`);
        } else {
            from = `${table(link.table)} t`;
            idColumn = `t.${q(link.column)}`;
            where.push(`t.${q(link.column)} IN (SELECT [value] FROM OPENJSON(${idsRef}))`);
        }
        let owner = 't';
        if (link.via) {
            from += ` JOIN ${table(link.via.table)} v ON v.[id] = t.${q(link.via.column)}`;
            owner = 'v';
        }
        where.push(`${owner}.[isDeleted] = 0`, notByImport(owner));
        if (link.moduleColumn && link.moduleValue) where.push(`t.${q(link.moduleColumn)} = ${nstr(link.moduleValue)}`);
        if (link.skipFollowUps) where.push(`t.[origin] <> N'followup'`);
        return `SELECT ${nstr(link.key)} AS [k], ${idColumn} AS [id], COUNT_BIG(*) AS [n] FROM ${from} WHERE ${where.join(' AND ')} GROUP BY ${idColumn}`;
    });
    return { sql: parts.join('\nUNION ALL\n'), params };
}

/** One row of `linkCountsSql`. */
export interface LinkCountRow {
    k: string;
    id: string;
    n: number | bigint;
}

/** Per record, why it is kept: "Has 3 contacts and 1 opportunity added since". */
export function linkReasons(module: MassModuleKey, rows: readonly LinkCountRow[]): Map<string, string> {
    const byKey = new Map(IMPORT_UNDO_LINKS[module].map((link) => [link.key, link]));
    const perRecord = new Map<string, Map<string, number>>();
    for (const row of rows) {
        const n = Number(row.n);
        if (!n) continue;
        const counts = perRecord.get(row.id) ?? new Map<string, number>();
        counts.set(row.k, (counts.get(row.k) ?? 0) + n);
        perRecord.set(row.id, counts);
    }
    const reasons = new Map<string, string>();
    for (const [id, counts] of perRecord) {
        // The same key can come from two specs (Activity.relatedId of one module only), so words are summed per noun.
        const words = new Map<string, { n: number; link: UndoLinkSpec }>();
        for (const [key, n] of counts) {
            const link = byKey.get(key);
            if (!link) continue;
            const seen = words.get(link.many);
            words.set(link.many, { n: (seen?.n ?? 0) + n, link });
        }
        const parts = [...words.values()].map(({ n, link }) => `${n} ${n === 1 ? link.one : link.many}`);
        if (parts.length === 0) continue;
        const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
        reasons.set(id, `Has ${list} added since`);
    }
    return reasons;
}
