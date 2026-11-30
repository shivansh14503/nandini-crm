import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { anyValue, booleanField, col, escapeLike, likeContains, numberField, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import type { ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { toQuotationDto, toQuotationListDto } from './quotation.mapper.js';
import { quotationInclude, quotationListInclude } from './quotation.service.js';

/**
 * Server-side Quotations list (performance point 1, CRM-152) on the shared list engine (listEngine.ts): the
 * module's table, quick view pills and search box. The cards are the quote stage scorecard (a dropdown
 * scorecard), so the screen always sends `card` and there are no built-in buckets. The semantics mirror what
 * QuotationsMasterView used to compute in the browser.
 */

const Q = 'q';

export const QUOTATION_SHAPE: ModuleTableShape = {
    alias: Q,
    columns: new Set(Object.values(Prisma.QuotationScalarFieldEnum)),
    dayColumns: new Set(['quotationDate', 'validUntil']),
    bitColumns: new Set(['roundOff', 'copyAddressFromBilling', 'isDeleted']),
    customDataColumn: 'customDataJson',
    // Product Category (copied from the opportunity) is a JSON list, filtered element by element as on opportunities.
    specialSource: (key) => (key === 'productCategory' ? { jsonArray: col(Q, 'productCategoryJson') } : undefined),
};

/** Quick view pills of the Quotations list (`'all'` = none). */
export const QUOTATION_PILLS = ['high_value', 'my_quotes'] as const;
/** "High Value" pill: Grand Total of ₹1 lakh or more. */
export const QUOTATION_HIGH_VALUE = 100000;
/** `updatedAt` is stamped on create too; a gap under this is the same save (RecordAuditFooter `wasModified`). */
const CREATE_STAMP_TOLERANCE_MS = 2000;

export type QuotationParts = ListParts<{ shownNumbers: Set<string> }>;

/** The Revised column: edited by someone, or updated clearly later than created (`wasModified`). */
export const revisedSql = Prisma.sql`(NULLIF(${col(Q, 'updatedBy')}, '') IS NOT NULL OR DATEDIFF_BIG(MILLISECOND, ${col(Q, 'createdAt')}, ${col(Q, 'updatedAt')}) > ${CREATE_STAMP_TOLERANCE_MS})`;

function pillSql(pill: string, user: AuthUser): Prisma.Sql | null {
    switch (pill) {
        case 'high_value':
            return Prisma.sql`${col(Q, 'grandTotal')} >= ${QUOTATION_HIGH_VALUE}`;
        case 'my_quotes':
            // Comma-separated assignees: the user is one of them (the list used `includes`).
            return user.username ? Prisma.sql`${col(Q, 'assignedTo')} LIKE ${likeContains(user.username)}` : Prisma.sql`1 = 0`;
        default:
            return null;
    }
}

/**
 * The search box: a quotation number prefix (`QT-0042`), else contains on the title, subject, organization,
 * contact, opportunity name and Product Category, plus the quotation / opportunity numbers when the document series
 * shows them.
 */
export function quotationSearchSql(search: string, parts: Pick<QuotationParts, 'extra'>): Prisma.Sql | null {
    // The number fast path only while numbers are shown (the browser searched the number only then).
    const code = parts.extra.shownNumbers.has('quotation') ? codeSearchPrefix(search, 'QT') : null;
    if (code) return Prisma.sql`${col(Q, 'quotationCode')} LIKE ${`${escapeLike(code)}%`}`;
    const like = likeContains(search);
    const columns = ['quotationTitle', 'quotationSubject', 'organizationName', 'contact', 'opportunity'];
    if (parts.extra.shownNumbers.has('quotation')) columns.push('quotationCode');
    const contains = columns.map((c) => Prisma.sql`${col(Q, c)} LIKE ${like}`);
    // Product categories element by element (a LIKE on the JSON text would also match its quotes and commas).
    contains.push(anyValue({ jsonArray: col(Q, 'productCategoryJson') }, (value) => Prisma.sql`${value} LIKE ${like}`));
    if (parts.extra.shownNumbers.has('opportunity')) {
        contains.push(
            Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[Opportunity] AS [qo] WHERE [qo].[id] = ${col(Q, 'opportunityId')} AND [qo].[opportunityCode] LIKE ${like})`
        );
    }
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

export const quotationListQueries = createListQueries({
    formModule: 'quotations',
    permissionModule: 'quotations',
    table: '[dbo].[Quotation]',
    shape: QUOTATION_SHAPE,
    pills: QUOTATION_PILLS,
    pillSql: (pill, user) => pillSql(pill, user),
    defaultGroupBy: 'quoteStage',
    defaultSort: 'createdAt',
    searchSql: quotationSearchSql,
    loadExtra: async () => ({ shownNumbers: new Set<string>(await shownNumberModules()) }),
    extendFields: (fields) => {
        // The columns' own filter specs (quotationColumns.tsx), for the ones that aren't form fields.
        if (!fields.has('quotationCode')) fields.set('quotationCode', textField('quotationCode', { scalar: col(Q, 'quotationCode') }));
        if (!fields.has('grandTotal')) fields.set('grandTotal', numberField('grandTotal', col(Q, 'grandTotal')));
        if (!fields.has('revised')) fields.set('revised', booleanField('revised', revisedSql));
    },
    // A page carries lean rows (no line items, CRM-159; the drawer loads the record by id); the CSV export and the
    // related records endpoint full ones.
    rowsByIds: (ids) =>
        loadRowsByIds(
            ids,
            (chunk) => prisma.quotation.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: quotationListInclude }),
            toQuotationListDto
        ),
    fullRowsByIds: (ids) =>
        loadRowsByIds(
            ids,
            (chunk) => prisma.quotation.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: quotationInclude }),
            toQuotationDto
        ),
});
