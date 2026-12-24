import { z } from 'zod';
import { ENV } from '../../../config/env.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { cacheService } from '../../../services/cache.service.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { financialYearStartMonth } from '../../company-settings/companySettings.service.js';
import { conditionGroupSchema, MAX_RULES } from '../../conditions/conditions.validator.js';
import { isConditionGroup, type ConditionGroup } from '../../conditions/core/conditions.js';
import { formConfigService, type FormConfigsPayload } from '../../form-configs/formConfig.service.js';
import type { CrmModuleKey } from '../../form-configs/formConfig.defaults.js';
import { reportModuleSchema } from '../../reports/report.definition.js';
import { REPORT_QUERIES } from '../../reports/report.queries.js';
import type { PermissionModule } from '../../roles/permissions.js';
import { helpdeskTeamsOf } from '../../roles/roleRegistry.js';
import { accessLevel, canDo, ownersFor } from '../../shared/accessControl.js';
import { col, inJsonList } from '../../shared/listQuery/criteriaSql.js';
import type { ReportScope } from '../../shared/listQuery/listEngine.js';
import { accessScopeSql } from '../../shared/listQuery/listQuery.js';
import { dayTextSql, utcOffsetMinutes } from '../../shared/listQuery/reportSql.js';
import { MAX_LIST_ROWS, MAX_ROW_COLUMNS } from '../dashboard.definition.js';
import { peopleSchema, periodRule, periodSchema, resolvePeriod, usesFinancialYear, type PeopleChoice, type Period } from '../dashboard.filters.js';
import { pickedOwners, viewerCacheKey } from '../dashboard.run.js';
import { screenPeriod, type ScreenPeriod } from './screen.period.js';
import type { DaysDto, RowModule, ScreenKey } from './screen.types.js';

/**
 * What every dashboard screen starts from: who asks, whose records, which of them, over which days, and when. A screen reads
 * its body, checks what the role lists and who may be picked, and only then looks in the cache (`cachedScreen`), so nobody
 * is answered from a cache they may not read.
 *
 * A dashlet can narrow the records of a module besides (`records`): by conditions that mean what they mean in a report, and
 * by the days of a date of theirs. The module's own list engine says which records meet them, once per answer (`lookedUp`),
 * and one place narrows to those (`narrowedSql`), so every number, list and panel of an answer is about the same records.
 * They aren't written into each query: SQL Server takes seconds to plan a screen's queries with a few conditions in them,
 * and gives up on many.
 */

export const DEFAULT_PERIOD: Period = { preset: 'this_month' };

const fieldKey = z.string().trim().min(1).max(200);

const rulesIn = (group: ConditionGroup): number => group.conditions.reduce((sum, node) => sum + (isConditionGroup(node) ? rulesIn(node) : 1), 0);

/** What a dashlet asks of the records of one module, besides the people and the period. */
const recordsAskSchema = z.object({
    /** Conditions they must meet: a tree like a report's (RPT-05), over the module's filter fields. One that can't be tested holds for no record. */
    conditions: conditionGroupSchema.refine((group) => rulesIn(group) <= MAX_RULES, { message: `A dashlet can have at most ${MAX_RULES} conditions.` }).nullish(),
    /** Only those whose date `field` falls in `period`: for what shows how things stand now. */
    within: z.object({ field: fieldKey, period: periodSchema }).nullish(),
    /** Fields their rows carry besides the usual (`RecordRowDto.cells`): column keys of the module's reports. */
    columns: z.array(fieldKey).max(MAX_ROW_COLUMNS).default([]),
});
/** By module. A module the numbers aren't made of is not looked at. */
export const recordsAsksSchema = z.partialRecord(reportModuleSchema, recordsAskSchema).default({});
export type RecordsAsks = z.infer<typeof recordsAsksSchema>;

/** Rows a dashlet wants of its list, when that is more than the answer holds by itself. */
export const rowsSchema = z.number().int().min(1).max(MAX_LIST_ROWS).nullish();
/** Rows an answer holds: `usual`, or as many as a dashlet asked for (pure). */
export const mostRows = (usual: number, asked: number | null | undefined): number => Math.max(usual, asked ?? 0);

/** The body of a screen that covers a period. */
export const screenSchema = z.object({
    /** Whose records; default everyone's the viewer can see. */
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default(DEFAULT_PERIOD),
    records: recordsAsksSchema,
    rows: rowsSchema,
    /** Somebody pressed Refresh: not from the cache. */
    fresh: z.boolean().default(false),
});

/** The body of a screen that shows how things stand now. */
export const nowScreenSchema = screenSchema.pick({ people: true, records: true, rows: true, fresh: true });

/** The clock of one run: every part of a screen is counted against the same moment. */
export interface Clock {
    now: Date;
    timeZone: string;
    /** The business day of `now`. */
    day: string;
}

export function clockAt(now: Date): Clock {
    const timeZone = ENV.BUSINESS_TIMEZONE;
    return { now, timeZone, day: zonedDayOf(now, timeZone) };
}

/** The modules whose records the screens count and list. */
export type CountedModule = Exclude<RowModule, 'approvals'>;

/** What was asked of the records of one module. */
export interface AskedRecords {
    /** What they must meet to count; null = all of them do. */
    tests: Pick<ReportScope, 'conditions' | 'narrow'> | null;
    /** The days one of their dates falls in, which `tests` hold too: for a list that is about that date itself (`daysOfOwn`). */
    within: (DaysDto & { field: string }) | null;
    /** The ids of those that meet it; null until they are `lookedUp`. */
    kept: readonly string[] | null;
    /** The fields their rows carry besides the usual. */
    columns: readonly string[];
}

/** Whose records, which of them, for whom, and when: what the loaders of a screen's parts take. */
export interface Asked {
    user: AuthUser;
    clock: Clock;
    /** What Assigned To holds on the records the page is narrowed to; null = everyone's the viewer can see. */
    owners: string[] | null;
    /** By module; one that isn't in here is taken as it is. */
    records: Partial<Record<CountedModule, AskedRecords>>;
    /** Somebody pressed Refresh: `cachedScreen` counts again. */
    fresh: boolean;
}

/** The month the company's year begins in, for a period that goes by it. */
const yearStart = async ({ preset }: Period): Promise<number> => (usesFinancialYear(preset) ? financialYearStartMonth() : 1);

/** The days a period covers; null = every date. */
export const periodDays = async (period: Period, { day }: Clock): Promise<DaysDto | null> => resolvePeriod(period, day, await yearStart(period))?.range ?? null;

/** What was asked of the records of `modules`; nothing is said about a module nothing was asked of. */
async function askedRecords(asks: RecordsAsks, modules: readonly CountedModule[], clock: Clock): Promise<Asked['records']> {
    const records: Asked['records'] = {};
    for (const module of modules) {
        const { conditions, within, columns = [] } = asks[module] ?? {};
        const days = within ? await periodDays(within.period, clock) : null;
        const narrow = within && days ? [periodRule(within.field, days)] : [];
        const tests = conditions?.conditions.length || narrow.length ? { conditions, narrow } : null;
        if (tests || columns.length) records[module] = { tests, within: within && days ? { field: within.field, ...days } : null, kept: null, columns };
    }
    return records;
}

/**
 * Who asks, and for whose records: the people picked on the page. `records` is what a dashlet asks besides, as far as it is
 * about `modules`, the ones the screen counts. 403 for a person the viewer may not pick.
 */
export async function askedBy(
    user: AuthUser,
    people: PeopleChoice,
    now: Date,
    { records = {}, modules = [], fresh = false }: { records?: RecordsAsks; modules?: readonly CountedModule[]; fresh?: boolean } = {},
): Promise<Asked> {
    const clock = clockAt(now);
    const owners = await pickedOwners(people, user);
    return { user, clock, owners, records: await askedRecords(records, modules, clock), fresh };
}

/** The same with the ids of the records that count, which the SQL pieces below narrow to. Call it once the cache has no answer. */
export async function lookedUp(asked: Asked): Promise<Asked> {
    const modules = Object.keys(asked.records) as CountedModule[];
    const records = await Promise.all(
        modules.map(async (module) => {
            const own = asked.records[module]!;
            return [module, own.tests ? { ...own, kept: await REPORT_QUERIES[module].conditionIds(own.tests, asked.user) } : own] as const;
        }),
    );
    return { ...asked, records: Object.fromEntries(records) };
}

/** The days a dashlet asked for, when they are of the very date a list is about: the list is then of those days, not of its usual ones. Pure. */
export function daysOfOwn({ records }: Pick<Asked, 'records'>, module: CountedModule, field: string): DaysDto | null {
    const within = records[module]?.within;
    return within?.field === field ? { from: within.from, to: within.to } : null;
}

/** The same viewer without anything the page or a dashlet narrows: for whether there is any record at all. */
export const unnarrowed = (asked: Asked): Asked => ({ ...asked, owners: null, records: {} });

/** The period picked on the page; `span` is what "all time" covers. */
export async function askedPeriod(period: Period, clock: Clock, span: DaysDto | null = null): Promise<ScreenPeriod> {
    return screenPeriod(period, clock.day, await yearStart(period), span);
}

/** Refuses a role that lists none of `modules`: the screen's tab isn't shown to it either. */
export function assertLists(user: AuthUser, ...modules: PermissionModule[]): void {
    if (!modules.some((module) => canDo(user, module, 'list'))) throw HttpError.forbidden('Your role doesn’t show the records of this dashboard.');
}

/**
 * Whose records of a module the viewer sees in full: a figure about one person is shown only for them. Of anyone else the
 * viewer may still see a record or two (one they created themselves), and a count of those would read as that person's
 * whole work. A helpdesk team's lead sees all its tickets, so its members count for them too.
 */
export function seesWorkOf(user: AuthUser, module: PermissionModule): (username: string) => boolean {
    const owners = ownersFor(user, accessLevel(user, module, 'list'));
    if (owners === null) return () => true;
    const seen = new Set(owners.map((name) => name.trim().toLowerCase()));
    const led = module === 'tickets' ? helpdeskTeamsOf(user.username).lead : [];
    return (username) => seen.has(username.trim().toLowerCase()) || helpdeskTeamsOf(username).member.some((team) => led.includes(team));
}

/** How long a screen is reused: how things stand now ages faster than a period's figures. Every record write drops it sooner. */
const CACHE_SECONDS = { today: 60, sales: 120, support: 60, team: 120, renewals: 120, attention: 60 } as const satisfies Record<ScreenKey | 'attention', number>;

/** What one user's screen is kept under: everything that tells one answer from another (pure). */
export function screenCacheKey(screen: keyof typeof CACHE_SECONDS, { user, clock, owners, records }: Asked, extra: unknown): string {
    const asked = Object.entries(records).map(([module, { tests, columns }]) => [module, tests, columns]);
    return viewerCacheKey(`screen:${screen}`, user, [clock.day, owners, asked, extra]);
}

/** One user's screen, from the cache or counted now. `extra` is what else it was asked for (the period's days). */
export function cachedScreen<T>(screen: keyof typeof CACHE_SECONDS, asked: Asked, extra: unknown, load: () => Promise<T>): Promise<T> {
    return cacheService.getOrSetGuarded(screenCacheKey(screen, asked, extra), CACHE_SECONDS[screen], load, { refresh: asked.fresh });
}

// ── SQL pieces ───────────────────────────────────────────────────────────────

/** What the records of `alias` are narrowed to: the page's people, and what a dashlet asks of the module. It holds no access rule. */
export function narrowedSql({ owners, records }: Asked, module: CountedModule, alias: string): Prisma.Sql {
    const { tests, kept } = records[module] ?? { tests: null, kept: null };
    const theirs = owners ? inJsonList(col(alias, 'assignedTo'), owners) : Prisma.sql`1 = 1`;
    if (!tests) return theirs;
    // Rather no number than one about more records than were asked for.
    if (!kept) throw new Error(`Which ${module} count wasn’t looked up.`);
    return Prisma.sql`${theirs} AND ${inJsonList(col(alias, 'id'), kept)}`;
}

/** The records of `alias` the viewer lists and the page is narrowed to. Tickets and activities have rules of their own (helpdesk teams, invitations). */
export const seenSql = (asked: Asked, module: Exclude<CountedModule, 'tickets' | 'activities'>, alias: string): Prisma.Sql =>
    Prisma.sql`${accessScopeSql(asked.user, module, alias, 'list')} AND ${narrowedSql(asked, module, alias)}`;

/** Which of the records `ids` count under what was asked of their module: for records that were found some other way than by the SQL above. */
export async function countedOf({ user, records }: Asked, module: CountedModule, ids: readonly string[]): Promise<(id: string) => boolean> {
    const { tests, kept } = records[module] ?? { tests: null, kept: null };
    if (!tests) return () => true;
    if (ids.length === 0) return () => false;
    const counted = new Set((kept ?? (await REPORT_QUERIES[module].conditionIds({ ...tests, ids }, user))).map((id) => id.toLowerCase()));
    return (id) => counted.has(id.toLowerCase());
}

/** A moment that falls on one of `days` (business days). Seeks an index on the column. */
export const onDaysSql = (moment: Prisma.Sql, days: DaysDto, { timeZone }: Clock): Prisma.Sql =>
    Prisma.sql`${moment} >= ${zonedStartOfDay(days.from, timeZone)} AND ${moment} < ${zonedStartOfDay(addDays(days.to, 1), timeZone)}`;

/** The business day (`YYYY-MM-DD`) of a moment. */
export const dayOfSql = (moment: Prisma.Sql, { timeZone }: Clock): Prisma.Sql => dayTextSql(moment, 'timestamp', utcOffsetMinutes(timeZone));

// ── Dropdowns ────────────────────────────────────────────────────────────────

export type Configs = FormConfigsPayload;

/** The admin's forms and dropdowns, removed options included (records may still hold them). */
export const loadConfigs = (): Promise<Configs> => formConfigService.getAllConfigs(true);

/** The options of a form field's dropdown, in the admin's order. */
export function optionsOf(configs: Configs, module: CrmModuleKey, fieldKey: string) {
    const key = configs.fieldsByModule[module].find((field) => field.fieldKey === fieldKey)?.dropdownCategoryKey;
    return configs.categories.find((category) => category.key === key)?.options ?? [];
}

/** What a stored dropdown value is called now; the value itself when its option is gone. */
export function labelsOf(configs: Configs, module: CrmModuleKey, fieldKey: string): (value: string | null | undefined) => string {
    const labels = new Map(optionsOf(configs, module, fieldKey).map((option) => [option.value.trim().toLowerCase(), option.label]));
    return (value) => labels.get((value ?? '').trim().toLowerCase()) ?? (value ?? '').trim();
}
