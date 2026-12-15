import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { accessLevel, ownersFor, type AccessAction } from '../shared/accessControl.js';
import { col, dateField, escapeLike, inJsonList, likeContains, optionsField, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import type { ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { DOCUMENT_INCLUDE, toDocumentDto, type DocumentDto } from './document.mapper.js';

/**
 * Server-side Documents list (performance point 1, CRM-152) on the shared list engine (listEngine.ts). The semantics
 * mirror what DocumentsMasterView used to compute in the browser.
 *
 * A document's row spans three tables: the Document itself, its Opportunity (live flag, owner, stage, organization,
 * contact, code and label) and its uploaded RecordFile (name and type; never the file's bytes). The engine inserts
 * `table` as `<table> AS [d]`, so the list runs over one derived table that exposes all of them as columns.
 */

const D = 'd';

/** `x` when it isn't empty, else NULL (JavaScript `||` on strings: whitespace-only text still counts). */
const nonEmpty = (expr: string) => `CASE WHEN DATALENGTH(${expr}) > 0 THEN ${expr} END`;

/**
 * The opportunity's label, as `opportunityLabel` (document.mapper.ts) builds it: its name, else its product
 * categories (the JSON array's strings) joined with ', ', else its organization.
 */
const OPPORTUNITY_LABEL_SQL = `COALESCE(${nonEmpty('o.opportunityName')}, ${nonEmpty('pc.products')}, o.organizationName)`;

/** The opportunity's product categories (the JSON array's strings, in order) joined with ', '; NULL when none. */
const PRODUCTS_APPLY_SQL = `OUTER APPLY (
    SELECT STRING_AGG(CAST(j.[value] AS NVARCHAR(MAX)), N', ') WITHIN GROUP (ORDER BY TRY_CAST(j.[key] AS INT)) AS products
    FROM OPENJSON(CASE WHEN ISJSON(o.productCategoryJson) = 1 AND LEFT(LTRIM(o.productCategoryJson), 1) = N'[' THEN o.productCategoryJson END) AS j
    WHERE j.[type] = 1
) AS pc`;

/**
 * The file's kind, as `fileKind` (documentDisplay.tsx) reads the MIME type, in the same order and case-sensitively
 * ('' when the document has no file).
 */
const FILE_KIND_SQL = `CASE
    WHEN f.id IS NULL THEN N''
    WHEN f.mimeType COLLATE Latin1_General_BIN LIKE N'application/pdf' THEN N'pdf'
    WHEN f.mimeType COLLATE Latin1_General_BIN LIKE N'image/%' THEN N'image'
    WHEN f.mimeType COLLATE Latin1_General_BIN LIKE N'%word%' THEN N'word'
    WHEN f.mimeType COLLATE Latin1_General_BIN LIKE N'%excel%' OR f.mimeType COLLATE Latin1_General_BIN LIKE N'%spreadsheet%' THEN N'excel'
    ELSE N'other'
END`;

/** One row per document with its opportunity's and file's columns (see DOCUMENT_SHAPE). */
export const DOCUMENT_LIST_TABLE = `(SELECT
    dd.id, dd.opportunityId, dd.documentNo, dd.documentDate, dd.documentFileId, dd.createdBy, dd.updatedBy, dd.createdAt, dd.updatedAt,
    o.isDeleted, o.assignedTo, o.createdBy AS oppCreatedBy, o.salesStage, o.organizationName, o.contact, o.opportunityCode,
    f.fileName, f.mimeType, ${FILE_KIND_SQL} AS fileKind,
    ${OPPORTUNITY_LABEL_SQL} AS opportunityLabel,
    ISNULL(${nonEmpty('ua.fullName')}, o.assignedTo) AS assignedToName,
    ISNULL(${nonEmpty('uc.fullName')}, dd.createdBy) AS createdByName
FROM [dbo].[Document] AS dd
JOIN [dbo].[Opportunity] AS o ON o.id = dd.opportunityId
LEFT JOIN [dbo].[RecordFile] AS f ON f.id = dd.documentFileId
LEFT JOIN [dbo].[Users] AS ua ON ua.[Username] = o.assignedTo
LEFT JOIN [dbo].[Users] AS uc ON uc.[Username] = dd.createdBy
${PRODUCTS_APPLY_SQL})`;

const DOCUMENT_SHAPE: ModuleTableShape = {
    alias: D,
    columns: new Set([
        'id',
        'opportunityId',
        'documentNo',
        'documentDate',
        'documentFileId',
        'createdBy',
        'updatedBy',
        'createdAt',
        'updatedAt',
        'isDeleted',
        'assignedTo',
        'oppCreatedBy',
        'salesStage',
        'organizationName',
        'contact',
        'opportunityCode',
        'fileName',
        'mimeType',
        'fileKind',
        'opportunityLabel',
        'assignedToName',
        'createdByName',
    ]),
    dayColumns: new Set(['documentDate']),
    bitColumns: new Set(['isDeleted']),
    // Documents have no form and no custom fields.
    customDataColumn: 'id',
    customValueEntity: null,
};

// ── Access ───────────────────────────────────────────────────────────────────

/**
 * Row-level access is the opportunity's (its owner or creator), as `buildAccessScopeWhere(user, 'assignedTo',
 * 'documents')` applied inside `opportunity` does. Not the document's own `createdBy` (the uploader).
 */
export function documentAccessSql(user: AuthUser, action: AccessAction = 'view'): Prisma.Sql {
    const owners = ownersFor(user, accessLevel(user, 'documents', action));
    if (owners === null) return Prisma.sql`1 = 1`;
    if (owners.length === 0) return Prisma.sql`1 = 0`;
    const owner = col(D, 'assignedTo');
    const creator = col(D, 'oppCreatedBy');
    if (owners.length <= 100) {
        const list = Prisma.join(owners);
        return Prisma.sql`(${owner} IN (${list}) OR ${creator} IN (${list}))`;
    }
    return Prisma.sql`(${inJsonList(owner, owners)} OR ${inJsonList(creator, owners)})`;
}

// ── Pills ────────────────────────────────────────────────────────────────────

/** Quick view pills of the Documents list (`'all'` = none). */
export const DOCUMENT_PILLS = ['my_documents', 'recent'] as const;

/** "Added in 7 Days": created in the last 7 × 24 hours (a rolling window, as the list always counted it). */
export const RECENT_WINDOW_MS = 7 * 86_400_000;

type DocumentParts = ListParts<unknown>;

function pillSql(pill: string, user: AuthUser): Prisma.Sql | null {
    switch (pill) {
        case 'my_documents':
            // The opportunity's owner (one per opportunity).
            return user.username ? Prisma.sql`${col(D, 'assignedTo')} = ${user.username}` : Prisma.sql`1 = 0`;
        case 'recent':
            return Prisma.sql`${col(D, 'createdAt')} >= ${new Date(Date.now() - RECENT_WINDOW_MS)}`;
        default:
            return null;
    }
}

// ── Search ───────────────────────────────────────────────────────────────────

/** Columns the search box looks in: what the table shows (people by username and full name). */
const SEARCH_COLUMNS = [
    'documentNo',
    'fileName',
    'opportunityCode',
    'opportunityLabel',
    'organizationName',
    'contact',
    'assignedTo',
    'assignedToName',
    'createdBy',
    'createdByName',
] as const;

/** An opportunity code prefix (OPP…), else contains on the document no, file, opportunity, organization, contact and people. */
export function documentSearchSql(search: string): Prisma.Sql | null {
    const code = codeSearchPrefix(search, 'OPP');
    if (code) return Prisma.sql`${col(D, 'opportunityCode')} LIKE ${`${escapeLike(code)}%`}`;
    const like = likeContains(search);
    return Prisma.sql`(${Prisma.join(
        SEARCH_COLUMNS.map((c) => Prisma.sql`${col(D, c)} LIKE ${like}`),
        ' OR ',
    )})`;
}

// ── Sorting ──────────────────────────────────────────────────────────────────

/** Table column ids that sort by another column: the file by its name, the opportunity by its label, people by full name. */
const SORT_COLUMNS: Record<string, string> = {
    documentFile: 'fileName',
    opportunity: 'opportunityLabel',
    assignedTo: 'assignedToName',
    createdBy: 'createdByName',
};

/**
 * Natural sort key of a text (as the browser's `localeCompare(..., { numeric: true })` ordered DOC-9 before DOC-10):
 * the text with its first run of digits left-padded to 30 places.
 */
export function naturalSortKey(expr: Prisma.Sql): Prisma.Sql {
    const text = Prisma.sql`ISNULL(${expr}, N'')`;
    const start = Prisma.sql`PATINDEX(N'%[0-9]%', ${text} + N'0')`;
    const rest = Prisma.sql`SUBSTRING(${text}, ${start}, 4000)`;
    const run = Prisma.sql`(PATINDEX(N'%[^0-9]%', ${rest} + N'x') - 1)`;
    return Prisma.sql`(LEFT(${text}, ${start} - 1) + RIGHT(REPLICATE(N'0', 30) + LEFT(${rest}, ${run}), 30) + SUBSTRING(${rest}, ${run} + 1, 4000))`;
}

/** Natural (number-aware) sort for these keys. */
const NATURAL_SORT: Record<string, string> = { documentNo: 'documentNo', documentFile: 'fileName' };

function sortExprFor(sortBy: string): Prisma.Sql | null {
    if (NATURAL_SORT[sortBy]) return naturalSortKey(col(D, NATURAL_SORT[sortBy]));
    const column = SORT_COLUMNS[sortBy];
    return column ? col(D, column) : null;
}

// ── Filter dialog ────────────────────────────────────────────────────────────

/** The Filter dialog's fields (useDocumentFilterFields): no form, so every field is registered here. */
function extendFields(fields: DocumentParts['fields'], parts: DocumentParts): void {
    const userAliases = (v: string) => parts.ctx.userAliases.get(v.toLowerCase()) ?? [];
    fields.set('documentDate', dateField('documentDate', col(D, 'documentDate'), 'day'));
    fields.set('createdAt', dateField('createdAt', col(D, 'createdAt'), 'timestamp'));
    fields.set('updatedAt', dateField('updatedAt', col(D, 'updatedAt'), 'timestamp'));
    fields.set('documentNo', textField('documentNo', { scalar: col(D, 'documentNo') }));
    fields.set('documentFile', textField('documentFile', { scalar: Prisma.sql`ISNULL(${col(D, 'fileName')}, N'')` }));
    fields.set('fileType', optionsField('fileType', { scalar: col(D, 'fileKind') }));
    fields.set('salesStage', optionsField('salesStage', { scalar: col(D, 'salesStage') }));
    fields.set('organizationName', textField('organizationName', { scalar: col(D, 'organizationName') }));
    fields.set('opportunity', textField('opportunity', { scalar: Prisma.sql`(${col(D, 'opportunityLabel')} + N' ' + ${col(D, 'opportunityCode')})` }));
    fields.set('assignedTo', optionsField('assignedTo', { scalar: col(D, 'assignedTo') }, { aliases: userAliases }));
    fields.set('createdBy', optionsField('createdBy', { scalar: col(D, 'createdBy') }, { aliases: userAliases }));
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/** List rows (the GET list's DTO) for the given ids, in that order. */
export function documentRowsByIds(ids: string[]): Promise<DocumentDto[]> {
    return loadRowsByIds(
        ids,
        (chunk) => prisma.document.findMany({ where: { id: { in: chunk }, opportunity: { isDeleted: false } }, include: DOCUMENT_INCLUDE }),
        toDocumentDto,
    );
}

export const documentListQueries = createListQueries<DocumentDto>({
    permissionModule: 'documents',
    table: DOCUMENT_LIST_TABLE,
    shape: DOCUMENT_SHAPE,
    pills: DOCUMENT_PILLS,
    pillSql: (pill, user) => pillSql(pill, user),
    // No cards on this list: the summary is only read for the pill counts.
    defaultGroupBy: 'salesStage',
    defaultSort: 'createdAt',
    sortExprFor,
    searchSql: (search) => documentSearchSql(search),
    accessSql: documentAccessSql,
    extendFields,
    rowsByIds: (ids) => documentRowsByIds(ids),
});
