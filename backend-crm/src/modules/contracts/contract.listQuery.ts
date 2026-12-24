import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { col, dateField, escapeLike, inJsonList, likeContains, numberOf, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { toContractDto, type ContractDto } from './contract.mapper.js';

/**
 * Server-side Contracts list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the table,
 * the My Contracts / Expiring in 30 Days pills and the search box. The status cards are the module's default
 * scorecard (one card per Contract Status option), so they go through the engine's `card` and need no buckets.
 * The semantics mirror what ContractsMasterView used to compute in the browser.
 */

const CT = 'ct';

/** "Expired": a system Contract Status option (an admin can't remove it); Expiring in 30 Days leaves it out. */
export const EXPIRED_STATUS = 'Expired';
/** "Expiring in 30 Days": End Date from today up to this many days ahead (EXPIRING_SOON_DAYS in the frontend). */
export const EXPIRING_SOON_DAYS = 30;

export const CONTRACT_SHAPE: ModuleTableShape = {
    alias: CT,
    columns: new Set(Object.values(Prisma.ContractScalarFieldEnum)),
    dayColumns: new Set(['startDate', 'endDate', 'invoiceDate']),
    wallClockColumns: new Set(['renewalReminderDate']),
    bitColumns: new Set(['isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Contract',
    specialSource: (key) => (key === 'contractType' ? { jsonArray: col(CT, 'contractTypeJson') } : undefined),
};

/** Quick view pills of the Contracts list (`'all'` = none). */
export const CONTRACT_PILLS = ['my_contracts', 'expiring_soon'] as const;

interface ContractExtra {
    /** Whether the app shows contract numbers (Document Series): the search box matches them only then. */
    showNumber: boolean;
}
type ContractParts = ListParts<ContractExtra>;

function pillSql(pill: string, user: AuthUser, parts: ContractParts): Prisma.Sql | null {
    switch (pill) {
        case 'my_contracts':
            // One Contract Manager per contract: an exact match (the list compared `assignedTo === username`).
            return Prisma.sql`${col(CT, 'assignedTo')} = ${user.username}`;
        case 'expiring_soon': {
            // As `isContractExpiringSoon`: an End Date from today to 30 days ahead, Expired left out (case-sensitive,
            // as the browser compared it).
            const today = Prisma.sql`CAST(${parts.ctx.today} AS DATE)`;
            const end = col(CT, 'endDate');
            return Prisma.sql`(${end} IS NOT NULL AND ${col(CT, 'status')} COLLATE Latin1_General_CS_AS <> ${EXPIRED_STATUS} AND ${end} >= ${today} AND ${end} <= DATEADD(DAY, ${EXPIRING_SOON_DAYS}, ${today}))`;
        }
        default:
            return null;
    }
}

// ── Search ───────────────────────────────────────────────────────────────────

/**
 * Usernames whose full name contains the search text (case-insensitive), so the search box finds a Contract
 * Manager by the name the table shows. The "(You)" spellings the filter aliases carry are left out.
 */
export function usernamesByName(userAliases: ReadonlyMap<string, readonly string[]>, search: string): string[] {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const out: string[] = [];
    for (const [username, names] of userAliases) {
        if (names.some((n) => !n.endsWith(' (You)') && n.toLowerCase().includes(q))) out.push(username);
    }
    return out;
}

/**
 * The search box: a contract number prefix (`CTR-0042`, only while numbers are shown), else contains on the
 * contract title, organization, contact, opportunity, Contract Manager (username and full name), Tally serial,
 * bill number and (while shown) the number.
 */
export function searchSql(search: string, parts: Pick<ContractParts, 'ctx' | 'extra'>): Prisma.Sql | null {
    const { showNumber } = parts.extra;
    const code = showNumber ? codeSearchPrefix(search, 'CTR') : null;
    if (code) return Prisma.sql`${col(CT, 'contractNumber')} LIKE ${`${escapeLike(code)}%`}`;

    const like = likeContains(search);
    const columns = ['contractTitle', 'organizationName', 'contact', 'opportunity', 'assignedTo', 'tallySerialNo', 'invoiceNo'];
    if (showNumber) columns.push('contractNumber');
    const contains = columns.map((c) => Prisma.sql`${col(CT, c)} LIKE ${like}`);
    const managers = usernamesByName(parts.ctx.userAliases, search);
    if (managers.length) contains.push(inJsonList(col(CT, 'assignedTo'), managers));
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

// ── Sorting ──────────────────────────────────────────────────────────────────

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/**
 * Contract Manager / Created By sort by the user's full name (the username when the user has none or is gone);
 * custom number / amount fields sort by their numeric value (stored as JSON text, they'd sort as text otherwise).
 */
function sortExprFor(sortBy: string, parts: ContractParts): Prisma.Sql | null {
    if (sortBy === 'assignedTo' || sortBy === 'createdBy') {
        const username = col(CT, sortBy);
        return Prisma.sql`ISNULL((SELECT TOP 1 NULLIF([u].[fullName], '') FROM [dbo].[Users] AS [u] WHERE [u].[Username] = ${username}), ${username})`;
    }
    const field = (parts.configs.fieldsByModule.contracts ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
    if (field && !field.isSystem && NUMBER_TYPES.has(field.fieldType)) {
        const scalar = fieldScalar(CONTRACT_SHAPE, field);
        return scalar ? numberOf(scalar) : null;
    }
    return null;
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/** List rows (the GET list's DTO) for the given ids, in that order. */
export function contractRowsByIds(ids: string[]): Promise<ContractDto[]> {
    return loadRowsByIds(ids, (chunk) => prisma.contract.findMany({ where: { id: { in: chunk }, isDeleted: false } }), toContractDto);
}

export const contractListQueries = createListQueries<ContractDto, ContractExtra>({
    formModule: 'contracts',
    permissionModule: 'contracts',
    table: '[dbo].[Contract]',
    shape: CONTRACT_SHAPE,
    pills: CONTRACT_PILLS,
    pillSql,
    defaultGroupBy: 'status',
    defaultSort: 'createdAt',
    sortExprFor,
    searchSql: (search, parts) => searchSql(search, parts),
    loadExtra: async () => ({ showNumber: (await shownNumberModules()).has('contract') }),
    extendFields: (fields) => {
        // The Contract Number column's filter (documentNumberColumn: text on the number).
        if (!fields.has('contractNumber')) fields.set('contractNumber', textField('contractNumber', { scalar: col(CT, 'contractNumber') }));
        // The renewal reminder is a wall clock stored as fake UTC: its stored day is the day the list filtered on.
        if (fields.has('renewalReminderDate')) {
            fields.set('renewalReminderDate', dateField('renewalReminderDate', Prisma.sql`CAST(${col(CT, 'renewalReminderDate')} AS DATE)`, 'day'));
        }
    },
    rowsByIds: (ids) => contractRowsByIds(ids),
});
