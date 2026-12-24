import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { usernamesByName } from '../contracts/contract.listQuery.js';
import { col, escapeLike, inJsonList, likeContains, numberOf, textField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, loadRowsByIds, type ListParts } from '../shared/listQuery/listEngine.js';
import { fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { DEV_PROJECT_CODE_PREFIX, DEV_PROJECT_DEVELOPER_STATUSES, DEV_PROJECT_ENDED_STATUSES, DEV_PROJECT_TESTING_STATUSES } from './devProject.constants.js';
import { DEV_PROJECT_INCLUDE, toDevProjectDto, type DevProjectDto } from './devProject.mapper.js';

/**
 * Server-side Development Projects list on the shared list engine (listEngine.ts): the table, the My Projects /
 * Overdue pills, the cards (Running, Pending Testing, Pending Developer Reply, Closed; the summary's status groups
 * give their counts) and the search box.
 */

const DP = 'dp';

/** Whether any line of the project's requirement checklist is one. */
const anyRequirement = (predicate: (value: Prisma.Sql) => Prisma.Sql) =>
    Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[DevelopmentProjectRequirement] AS [req] WHERE [req].[projectId] = ${col(DP, 'id')} AND ${predicate(Prisma.raw('[req].[text]'))})`;

export const DEV_PROJECT_SHAPE: ModuleTableShape = {
    alias: DP,
    columns: new Set(Object.values(Prisma.DevelopmentProjectScalarFieldEnum)),
    dayColumns: new Set(['expectedCloseDate']),
    bitColumns: new Set(['isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'DevelopmentProject',
    specialSource: (key) => (key === 'requirements' ? { exists: anyRequirement } : undefined),
};

/** Quick view pills (`'all'` = none). */
export const DEV_PROJECT_PILLS = ['my_projects', 'overdue'] as const;

/** Built-in cards, without "All Projects". */
export const DEV_PROJECT_BUCKETS = ['running', 'pending_testing', 'pending_developer', 'closed'] as const;

/** Statuses after which a project can't be overdue: deployed, closed or cancelled. */
const DONE_STATUSES = ['Deployed', ...DEV_PROJECT_ENDED_STATUSES];

const statusIn = (statuses: readonly string[]) => Prisma.sql`${col(DP, 'status')} IN (${Prisma.join([...statuses])})`;

type DevProjectParts = ListParts;

function pillSql(pill: string, user: AuthUser, parts: DevProjectParts): Prisma.Sql | null {
    switch (pill) {
        case 'my_projects':
            // Projects the user works on: assigned to them (developer) or created by them (Support).
            return Prisma.sql`(${col(DP, 'assignedTo')} = ${user.username} OR ${col(DP, 'createdBy')} = ${user.username})`;
        case 'overdue':
            // Past the Expected Close Date and not yet deployed, closed or cancelled.
            return Prisma.sql`(${col(DP, 'expectedCloseDate')} IS NOT NULL AND ${col(DP, 'expectedCloseDate')} < CAST(${parts.ctx.today} AS DATE) AND NOT ${statusIn(DONE_STATUSES)})`;
        default:
            return null;
    }
}

export function bucketSql(bucket: string): Prisma.Sql | null {
    switch (bucket) {
        case 'running':
            return Prisma.sql`NOT ${statusIn(DEV_PROJECT_ENDED_STATUSES)}`;
        case 'pending_testing':
            return statusIn(DEV_PROJECT_TESTING_STATUSES);
        case 'pending_developer':
            return statusIn(DEV_PROJECT_DEVELOPER_STATUSES);
        case 'closed':
            return statusIn(['Project Closed']);
        default:
            return null;
    }
}

/**
 * The search box: a project number prefix (`DP-0042`), else contains on the number, organization, contact, Tally
 * serial, status and developer (username and full name).
 */
function searchSql(search: string, parts: DevProjectParts): Prisma.Sql | null {
    const code = codeSearchPrefix(search, DEV_PROJECT_CODE_PREFIX);
    if (code) return Prisma.sql`${col(DP, 'projectNumber')} LIKE ${`${escapeLike(code)}%`}`;
    const like = likeContains(search);
    const contains = ['projectNumber', 'organizationName', 'contact', 'tallySerialNo', 'status', 'assignedTo'].map((c) => Prisma.sql`${col(DP, c)} LIKE ${like}`);
    const developers = usernamesByName(parts.ctx.userAliases, search);
    if (developers.length) contains.push(inJsonList(col(DP, 'assignedTo'), developers));
    return Prisma.sql`(${Prisma.join(contains, ' OR ')})`;
}

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/** Developer / Created By sort by the user's full name; custom number fields by their numeric value. */
function sortExprFor(sortBy: string, parts: DevProjectParts): Prisma.Sql | null {
    if (sortBy === 'assignedTo' || sortBy === 'createdBy') {
        const username = col(DP, sortBy);
        return Prisma.sql`ISNULL((SELECT TOP 1 NULLIF([u].[fullName], '') FROM [dbo].[Users] AS [u] WHERE [u].[Username] = ${username}), ${username})`;
    }
    const field = (parts.configs.fieldsByModule['development-projects'] ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
    if (field && !field.isSystem && NUMBER_TYPES.has(field.fieldType)) {
        const scalar = fieldScalar(DEV_PROJECT_SHAPE, field);
        return scalar ? numberOf(scalar) : null;
    }
    return null;
}

/** List rows (the GET list's DTO) for the given ids, in that order. */
export function devProjectRowsByIds(ids: string[]): Promise<DevProjectDto[]> {
    return loadRowsByIds(ids, (chunk) => prisma.developmentProject.findMany({ where: { id: { in: chunk }, isDeleted: false }, include: DEV_PROJECT_INCLUDE }), toDevProjectDto);
}

export const devProjectListQueries = createListQueries<DevProjectDto>({
    formModule: 'development-projects',
    permissionModule: 'development-projects',
    table: '[dbo].[DevelopmentProject]',
    shape: DEV_PROJECT_SHAPE,
    pills: DEV_PROJECT_PILLS,
    pillSql,
    buckets: DEV_PROJECT_BUCKETS,
    bucketSql,
    defaultGroupBy: 'status',
    defaultSort: 'createdAt',
    sortExprFor,
    searchSql: (search, parts) => searchSql(search, parts),
    extendFields: (fields) => {
        // Columns that are not form fields: the Project ID and Status filters.
        if (!fields.has('projectNumber')) fields.set('projectNumber', textField('projectNumber', { scalar: col(DP, 'projectNumber') }));
        if (!fields.has('status')) fields.set('status', textField('status', { scalar: col(DP, 'status') }));
    },
    rowsByIds: (ids) => devProjectRowsByIds(ids),
});
