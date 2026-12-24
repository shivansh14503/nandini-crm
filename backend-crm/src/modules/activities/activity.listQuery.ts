import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { addDays, zonedStartOfDay } from '../../utils/zonedTime.js';
import { VIDEO_PROVIDER_LABELS } from '../calendar-sync/conference.rules.js';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '../form-configs/formConfig.defaults.js';
import { activeOptionValues } from '../products/product.listQuery.js';
import { hasGlobalAccess, type AccessAction } from '../shared/accessControl.js';
import { col, dateRange, likeContains, numberOf, type SqlFilterField } from '../shared/listQuery/criteriaSql.js';
import { createListQueries, type ListParts } from '../shared/listQuery/listEngine.js';
import { accessScopeSql, fieldScalar, type ModuleTableShape } from '../shared/listQuery/listQuery.js';
import { ACTIVITY_MAX_DURATION_DAYS, NOTE_TYPE, PLANNED_STATUS } from './activity.schedule.js';
import type { ActivityView } from './activity.mapper.js';
import { toActivityViews, WITH_ATTENDEES } from './activity.service.js';

/**
 * Server-side Activities list (performance point 1, CRM-153) on the shared list engine (listEngine.ts): the table, its
 * quick view pills, the load window, the search box and the sort keys. The semantics mirror what ActivitiesMasterView
 * computed in the browser over the activities of its load window. There are no built-in cards: the summary counts by
 * an admin's scorecard field (default Status).
 *
 * Access: the activities the user may see (activity.access.ts `activityScopeWhere`): the role's Activities › View
 * scope, plus every activity the user is invited to as an attendee.
 */

const A = 'a';
const DAY_MS = 86_400_000;

/** Video meeting by name (`Google Meet`), as the list shows it: the column holds the provider's key. */
const VIDEO_MEETING = Prisma.sql`(CASE ${col(A, 'conferenceProvider')} ${Prisma.join(
    Object.entries(VIDEO_PROVIDER_LABELS).map(([provider, label]) => Prisma.sql`WHEN ${provider} THEN ${label}`),
    ' ',
)} END)`;

/** Whether any of the activity's attendees is one: by name, by email, or a colleague by full name (as the search box finds them). */
const anyAttendee = (predicate: (value: Prisma.Sql) => Prisma.Sql) =>
    Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[ActivityAttendee] AS [att] LEFT JOIN [dbo].[Users] AS [au] ON [au].[Username] = [att].[username]
        CROSS APPLY (VALUES ([att].[name]), ([att].[email]), ([au].[fullName])) AS [who]([text]) WHERE [att].[activityId] = ${col(A, 'id')} AND ${predicate(Prisma.raw('[who].[text]'))})`;

export const ACTIVITY_SHAPE: ModuleTableShape = {
    alias: A,
    columns: new Set(Object.values(Prisma.ActivityScalarFieldEnum)),
    dayColumns: new Set(),
    bitColumns: new Set(['allDay', 'externalOrganizer', 'seriesException', 'isDeleted']),
    customDataColumn: 'customDataJson',
    customValueEntity: 'Activity',
    specialSource: (key) => {
        if (key === 'videoMeeting') return { scalar: VIDEO_MEETING };
        if (key === 'attendees') return { exists: anyAttendee };
        return undefined;
    },
};

/** SQL twin of `activityScopeWhere`: the role's scope for `action` (`list` on the list), or an invitation (attendee row) of the user. */
export function activityAccessSql(user: AuthUser, action: AccessAction = 'view'): Prisma.Sql {
    if (hasGlobalAccess(user, 'activities', action)) return Prisma.sql`1 = 1`;
    const invited = Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[ActivityAttendee] AS [att] WHERE [att].[activityId] = ${col(A, 'id')} AND [att].[username] = ${user.username})`;
    return Prisma.sql`(${accessScopeSql(user, 'activities', A, action)} OR ${invited})`;
}

// ── Pills ────────────────────────────────────────────────────────────────────

/** The fixed pills; the type pills (`type:<Followup Type value>`) follow the active Followup Type options. */
export const ACTIVITY_FIXED_PILLS = ['mine', 'today', 'overdue', 'next7'] as const;
export const ACTIVITY_TYPE_PILL_PREFIX = 'type:';

/** Every pill key right now: the fixed ones, then one per active Followup Type option (Calls, Meetings, Tasks, Notes …). */
export function activityPills(parts: Pick<ListParts, 'configs'>): string[] {
    return [...ACTIVITY_FIXED_PILLS, ...activeOptionValues(parts.configs, FOLLOWUP_TYPE_CATEGORY_KEY).map((v) => `${ACTIVITY_TYPE_PILL_PREFIX}${v}`)];
}

const notNote = () => Prisma.sql`${col(A, 'followupType')} <> ${NOTE_TYPE}`;
const planned = () => Prisma.sql`${col(A, 'status')} = ${PLANNED_STATUS}`;

/**
 * A pill's predicate at `now` (the business clock's today is `today`), as the browser's `predicates`:
 * - mine: the user is the owner.
 * - today: not a note; all-day: its days include today; timed: it starts today.
 * - overdue: Planned, not a note, its end (else start) before now (`isActivityOverdue`).
 * - next7: Planned, not a note, starts in the next 7 × 24 hours.
 * - type:<value>: that Followup Type.
 */
export function activityPillSql(pill: string, user: AuthUser, today: string, timeZone: string, now: Date = new Date()): Prisma.Sql | null {
    const startAt = col(A, 'startAt');
    const endAt = col(A, 'endAt');
    switch (pill) {
        case 'mine':
            return user.username ? Prisma.sql`${col(A, 'assignedTo')} = ${user.username}` : Prisma.sql`1 = 0`;
        case 'today': {
            const dayStart = zonedStartOfDay(today, timeZone);
            const nextDayStart = zonedStartOfDay(addDays(today, 1), timeZone);
            // All-day: startDay ≤ today ≤ endDay, where endDay is the day before its (exclusive) end.
            const allDay = Prisma.sql`${col(A, 'allDay')} = 1 AND ${startAt} < ${nextDayStart} AND (CASE WHEN ${endAt} > ${startAt} THEN ${endAt} ELSE DATEADD(MILLISECOND, 1, ${startAt}) END) > ${dayStart}`;
            const timed = Prisma.sql`${col(A, 'allDay')} = 0 AND ${startAt} >= ${dayStart} AND ${startAt} < ${nextDayStart}`;
            return Prisma.sql`${notNote()} AND ((${allDay}) OR (${timed}))`;
        }
        case 'overdue':
            return Prisma.sql`${planned()} AND ${notNote()} AND ISNULL(${endAt}, ${startAt}) < ${now}`;
        case 'next7':
            return Prisma.sql`${planned()} AND ${notNote()} AND ${startAt} >= ${now} AND ${startAt} < ${new Date(now.getTime() + 7 * DAY_MS)}`;
        default:
            if (pill.startsWith(ACTIVITY_TYPE_PILL_PREFIX)) return Prisma.sql`${col(A, 'followupType')} = ${pill.slice(ACTIVITY_TYPE_PILL_PREFIX.length)}`;
            return null;
    }
}

// ── Load window ──────────────────────────────────────────────────────────────

/**
 * The list's load window as a filter condition (`window`, between two business days, inclusive): activities whose
 * time overlaps it (`activityRangeWhere`), and notes (no schedule) written in it, as GET /api/activities?from&to.
 */
export function activityWindowField(): SqlFilterField {
    return {
        key: 'window',
        kind: 'date',
        match: (c, ctx) => {
            const range = dateRange(c, ctx.today);
            if (!range) return null;
            const [fromDay, toDay] = range;
            const from = fromDay ? zonedStartOfDay(fromDay, ctx.timeZone) : null;
            const to = toDay ? zonedStartOfDay(addDays(toDay, 1), ctx.timeZone) : null;
            const startAt = col(A, 'startAt');
            const timed: Prisma.Sql[] = [Prisma.sql`${startAt} IS NOT NULL`];
            if (to) timed.push(Prisma.sql`${startAt} < ${to}`);
            if (from) {
                timed.push(Prisma.sql`${startAt} >= ${new Date(from.getTime() - ACTIVITY_MAX_DURATION_DAYS * DAY_MS)}`);
                timed.push(Prisma.sql`(${col(A, 'endAt')} > ${from} OR ${startAt} >= ${from})`);
            }
            const notes: Prisma.Sql[] = [Prisma.sql`${col(A, 'followupType')} = ${NOTE_TYPE}`];
            if (from) notes.push(Prisma.sql`${col(A, 'createdAt')} >= ${from}`);
            if (to) notes.push(Prisma.sql`${col(A, 'createdAt')} < ${to}`);
            return Prisma.sql`((${Prisma.join(timed, ' AND ')}) OR (${Prisma.join(notes, ' AND ')}))`;
        },
    };
}

// ── Search ───────────────────────────────────────────────────────────────────

const SEARCH_COLUMNS = ['subject', 'followupType', 'relatedTo', 'relatedCode', 'organizationName', 'contact', 'location', 'remarks', 'assignedTo'] as const;

/**
 * The search box: contains on the subject, type, related record (label and number), organization, contact, location,
 * remarks, the owner (username and full name) and the attendees (name, email or colleague's full name).
 */
export function activitySearchSql(search: string): Prisma.Sql | null {
    const q = search.trim();
    if (!q) return null;
    const like = likeContains(q);
    const parts = SEARCH_COLUMNS.map((c) => Prisma.sql`${col(A, c)} LIKE ${like}`);
    parts.push(Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[Users] AS [u] WHERE [u].[Username] = ${col(A, 'assignedTo')} AND [u].[fullName] LIKE ${like})`);
    parts.push(Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[ActivityAttendee] AS [att] LEFT JOIN [dbo].[Users] AS [au] ON [au].[Username] = [att].[username]
        WHERE [att].[activityId] = ${col(A, 'id')} AND ([att].[name] LIKE ${like} OR [att].[email] LIKE ${like} OR [au].[fullName] LIKE ${like}))`);
    return Prisma.sql`(${Prisma.join(parts, ' OR ')})`;
}

// ── Sort ─────────────────────────────────────────────────────────────────────

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/** A user column's full name (the username when the user has none or is gone). */
const userNameExpr = (column: string) =>
    Prisma.sql`ISNULL((SELECT TOP 1 NULLIF([u].[fullName], '') FROM [dbo].[Users] AS [u] WHERE [u].[Username] = ${col(A, column)}), ${col(A, column)})`;

/**
 * Sort keys that aren't plain text (the browser's `sortValue`): Start by its time (a note by when it was written), End
 * likewise, people by full name, attendees by how many; custom number fields by value.
 */
export function activitySortExprFor(sortBy: string, parts: Pick<ListParts, 'configs'>): Prisma.Sql | null {
    switch (sortBy) {
        case 'startAt':
            return Prisma.sql`ISNULL(${col(A, 'startAt')}, ${col(A, 'createdAt')})`;
        case 'endAt':
            return Prisma.sql`COALESCE(${col(A, 'endAt')}, ${col(A, 'startAt')}, ${col(A, 'createdAt')})`;
        case 'assignedTo':
        case 'createdBy':
            return userNameExpr(sortBy);
        case 'attendees':
            return Prisma.sql`(SELECT COUNT(*) FROM [dbo].[ActivityAttendee] AS [att] WHERE [att].[activityId] = ${col(A, 'id')})`;
        default: {
            const field = (parts.configs.fieldsByModule.activities ?? []).find((f) => f.fieldKey === sortBy && !f.isDeleted);
            if (field && !field.isSystem && NUMBER_TYPES.has(field.fieldType)) {
                const scalar = fieldScalar(ACTIVITY_SHAPE, field);
                return scalar ? numberOf(scalar) : null;
            }
            return null;
        }
    }
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/** List rows (the GET list's views, with `viewer`) for `ids`, in that order; no access filter (the engine scopes ids). */
export async function activityRowsByIds(ids: string[], user: AuthUser): Promise<ActivityView[]> {
    const byId = new Map<string, ActivityView>();
    for (let i = 0; i < ids.length; i += 1000) {
        const rows = await prisma.activity.findMany({ where: { id: { in: ids.slice(i, i + 1000) }, isDeleted: false }, include: WITH_ATTENDEES });
        for (const view of await toActivityViews(rows, user)) byId.set(view.id, view);
    }
    return ids.map((id) => byId.get(id)).filter((v): v is ActivityView => v !== undefined);
}

export const activityListQueries = createListQueries<ActivityView>({
    formModule: 'activities',
    permissionModule: 'activities',
    table: '[dbo].[Activity]',
    shape: ACTIVITY_SHAPE,
    pills: (parts) => activityPills(parts),
    pillSql: (pill, user, parts) => activityPillSql(pill, user, parts.ctx.today, parts.ctx.timeZone),
    // No built-in cards: the cards only exist once an admin saves a scorecard (by its dropdown field).
    defaultGroupBy: 'status',
    defaultSort: 'startAt',
    sortExprFor: (sortBy, parts) => activitySortExprFor(sortBy, parts),
    searchSql: (search) => activitySearchSql(search),
    accessSql: activityAccessSql,
    extendFields: (fields) => {
        fields.set('window', activityWindowField());
    },
    rowsByIds: activityRowsByIds,
});
