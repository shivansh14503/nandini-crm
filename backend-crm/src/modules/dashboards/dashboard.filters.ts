import { z } from 'zod';
import { addDays, daysBetween } from '../../utils/zonedTime.js';
import { HttpError } from '../../utils/httpError.js';
import { isConditionGroup, type ConditionGroup, type ConditionOperator, type ConditionRule } from '../conditions/core/conditions.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { reportCatalog } from '../reports/report.catalog.js';
import type { ReportDefinition, ReportModule } from '../reports/report.definition.js';

/**
 * The Dashboard page's filters (Jira CRM-595): whose records its widgets show (everyone the viewer can see, the viewer,
 * their team, or one person) and for which period, with the period before it to compare a number with.
 *
 * Both only ever narrow a widget's report: its run adds them as tests on top of the report's own conditions and the
 * viewer's own access, so picking a person never shows a record the viewer couldn't already open.
 *
 * - People: records are a person's by their owner field (Assigned To, whatever the module's form calls it). A module
 *   without one (products) shows everyone's.
 * - Period: each widget goes by one date field of its report's module: the one its dashboard names, else the date the
 *   report groups by, else the day the record was created. A report that already keeps dates of its own (a "next 90
 *   days" condition, an Overdue / Today grouping) is left alone unless its widget names a field, or has a period of its
 *   own: somebody picked that one for this very report, so it goes by the date the report keeps.
 *
 * Pure (the service resolves "today", the financial year and the viewer's reports); unit tested in
 * dashboard.filters.test.ts.
 */

// ── Period ───────────────────────────────────────────────────────────────────

export const PERIOD_PRESETS = [
    'all',
    'today',
    'yesterday',
    'tomorrow',
    'this_week',
    'last_week',
    'next_week',
    'this_month',
    'last_month',
    'next_month',
    'this_quarter',
    'last_quarter',
    'next_quarter',
    'this_year',
    'last_7_days',
    'last_30_days',
    'last_90_days',
    'next_7_days',
    'next_30_days',
    'next_90_days',
    'custom',
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];
/**
 * The periods a dashboard can open on (CRM-596): the ones counted from today that a whole page can go by. All time is no
 * default, two fixed dates would go stale, and days still ahead only make sense for a dashlet that lists what is planned.
 */
export const DEFAULT_PERIOD_PRESETS = ['today', 'this_week', 'this_month', 'last_month', 'this_quarter', 'last_quarter', 'this_year', 'last_7_days', 'last_30_days', 'last_90_days'] as const satisfies readonly PeriodPreset[];
export type DefaultPeriodPreset = (typeof DEFAULT_PERIOD_PRESETS)[number];
/** A stored default period as far as it still reads; null = none. */
export const defaultPeriodOf = (stored: string | null): DefaultPeriodPreset | null => DEFAULT_PERIOD_PRESETS.find((preset) => preset === stored) ?? null;

/**
 * A day named in a request: of the period, or of what was pressed on a chart. Within these years on purpose: the period
 * before a longer one would start before the year 1, where neither a date nor SQL Server can follow.
 */
export const daySchema = z.iso
    .date({ error: 'A date must be a real day, YYYY-MM-DD.' })
    .refine((day) => day >= '1900-01-01' && day <= '2999-12-31', { error: 'Pick a date between the years 1900 and 2999.' });

/** The period a page or a dashlet shows: a preset counted from today, or the viewer's own two dates (either order). */
export const periodSchema = z
    .object({ preset: z.enum(PERIOD_PRESETS), from: daySchema.nullish(), to: daySchema.nullish() })
    .refine((p) => p.preset !== 'custom' || Boolean(p.from && p.to), { message: 'Pick both dates of the period.', path: ['from'] });
export type Period = z.infer<typeof periodSchema>;

/** Calendar days, both included. */
export interface PeriodRange {
    from: string;
    to: string;
}

export interface ResolvedPeriod {
    range: PeriodRange;
    /**
     * What a number is compared with: the period before, only as far as today is into this one while it still runs. Null
     * for a period that hasn't begun: what is planned can't be held against what was done.
     */
    previous: PeriodRange | null;
}

/** Quarters and years follow the company's financial year (Admin › Company Settings). */
export const usesFinancialYear = (preset: PeriodPreset) => preset === 'this_quarter' || preset === 'last_quarter' || preset === 'next_quarter' || preset === 'this_year';

/** The first day of the month `months` after (before, when negative) the month of `day`. */
function monthStart(day: string, months = 0): string {
    return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + months, 1)).toISOString().slice(0, 10);
}

/** The first day of the `span`-month block of the financial year that holds `day` (3 = its quarter, 12 = the year). */
function blockStart(day: string, fyStartMonth: number, span: number): string {
    const intoYear = (Number(day.slice(5, 7)) - fyStartMonth + 12) % 12;
    return monthStart(day, -(intoYear % span));
}

const earlier = (a: string, b: string) => (a < b ? a : b);

/**
 * The days a period covers and the days it is compared with; null for "all time". A calendar period (week, month,
 * quarter, year) is whole, so dates still ahead count; while it runs, the one before is cut as many days in ("1 to 17
 * December" against "1 to 17 November"), a finished one is compared with the whole one before. A run of days
 * (the last 30, the viewer's own dates) is compared with as many days just before it, and one that ends after today with as
 * many of those as have passed. "The next 7 days" start today, as in
 * the Filter dialog.
 */
export function resolvePeriod(period: Period, today: string, fyStartMonth: number): ResolvedPeriod | null {
    const block = (range: PeriodRange, before: PeriodRange): ResolvedPeriod => {
        if (range.from > today) return { range, previous: null };
        const running = today < range.to;
        return { range, previous: running ? { from: before.from, to: earlier(addDays(before.from, daysBetween(range.from, today)), before.to) } : before };
    };
    const months = (start: string, span: number): PeriodRange => ({ from: start, to: addDays(monthStart(start, span), -1) });
    const monthBlock = (start: string, span: number) => block(months(start, span), months(monthStart(start, -span), span));
    const run = (from: string, to: string): ResolvedPeriod => {
        const before = addDays(from, -(daysBetween(from, to) + 1));
        return { range: { from, to }, previous: from > today ? null : { from: before, to: earlier(addDays(before, daysBetween(from, today)), addDays(from, -1)) } };
    };
    // Monday to Sunday, as the Filter dialog's "this week".
    const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    const week = (weeks: number) => ({ from: addDays(monday, 7 * weeks), to: addDays(monday, 7 * weeks + 6) });
    /** Days from today on, planned and not done yet: nothing to compare them with. */
    const ahead = (days: number): ResolvedPeriod => ({ range: { from: today, to: addDays(today, days - 1) }, previous: null });
    switch (period.preset) {
        case 'all':
            return null;
        case 'today':
            return run(today, today);
        case 'yesterday':
            return run(addDays(today, -1), addDays(today, -1));
        case 'tomorrow':
            return run(addDays(today, 1), addDays(today, 1));
        case 'this_week':
            return block(week(0), week(-1));
        case 'last_week':
            return block(week(-1), week(-2));
        case 'next_week':
            return block(week(1), week(0));
        case 'this_month':
            return monthBlock(monthStart(today), 1);
        case 'last_month':
            return monthBlock(monthStart(today, -1), 1);
        case 'next_month':
            return monthBlock(monthStart(today, 1), 1);
        case 'this_quarter':
            return monthBlock(blockStart(today, fyStartMonth, 3), 3);
        case 'last_quarter':
            return monthBlock(monthStart(blockStart(today, fyStartMonth, 3), -3), 3);
        case 'next_quarter':
            return monthBlock(monthStart(blockStart(today, fyStartMonth, 3), 3), 3);
        case 'this_year':
            return monthBlock(blockStart(today, fyStartMonth, 12), 12);
        case 'last_7_days':
            return run(addDays(today, -6), today);
        case 'last_30_days':
            return run(addDays(today, -29), today);
        case 'last_90_days':
            return run(addDays(today, -89), today);
        case 'next_7_days':
            return ahead(7);
        case 'next_30_days':
            return ahead(30);
        case 'next_90_days':
            return ahead(90);
        case 'custom': {
            const [from, to] = [period.from!, period.to!].sort();
            return run(from, to);
        }
    }
}

// ── People ───────────────────────────────────────────────────────────────────

export const usernameSchema = z.string().trim().min(1).max(50);

/** Whose records the page shows. */
export const peopleSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('everyone') }),
    z.object({ kind: z.literal('me') }),
    z.object({ kind: z.literal('team') }),
    z.object({ kind: z.literal('user'), username: usernameSchema }),
]);
export type PeopleChoice = z.infer<typeof peopleSchema>;

const sameUser = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The owners a choice narrows the widgets to; null = everyone the viewer can see. "My team" is the viewer and everyone
 * below them in Reports to (`reports`). One person must be one of those, unless the viewer may pick anyone (an admin
 * who manages users): 403 otherwise.
 */
export function ownersOf(choice: PeopleChoice, viewer: string, reports: readonly string[], pickAnyone: boolean): string[] | null {
    if (choice.kind === 'everyone') return null;
    if (choice.kind === 'me') return [viewer];
    if (choice.kind === 'team') return [viewer, ...reports];
    if (sameUser(choice.username, viewer)) return [viewer];
    if (!pickAnyone && !reports.some((r) => sameUser(r, choice.username))) throw HttpError.forbidden('You can look at the numbers of the people who report to you only.');
    return [choice.username];
}

/** The people an Assigned To names, in lower case: one as a rule, several on older records (separated by commas). */
export const splitOwners = (owner: string | null | undefined): string[] => [...new Set((owner ?? '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean))];

/** Every Assigned To that is one of `owners`': their usernames, and those of the `shared` ones (as stored) that name them. */
export function assignedToAny(owners: readonly string[], shared: readonly string[]): string[] {
    const theirs = new Set(owners.flatMap(splitOwners));
    return [...owners, ...shared.filter((value) => splitOwners(value).some((name) => theirs.has(name)))];
}

// ── What a widget goes by ────────────────────────────────────────────────────

/** The field a record is a person's by: the form's Assigned To (Contract Manager, Developer…). */
export const OWNER_FIELD = 'assignedTo';
/** The date a widget goes by when its report names none: the day the record was created. */
export const DEFAULT_PERIOD_FIELD = 'createdAt';

export interface PeriodField {
    key: string;
    label: string;
}

const DATE_TYPES = new Set(['date', 'datetime']);

/** The date fields of a module's own records a period can go by (the dates a report can group by). */
export function periodFieldsOf(configs: FormConfigsPayload, module: ReportModule): PeriodField[] {
    return reportCatalog(configs, module)
        .groupBy.filter((option) => DATE_TYPES.has(option.type))
        .map(({ key, label }) => ({ key, label }));
}

/** Tests only a date takes: a report with one keeps dates of its own. */
const DATE_OPERATORS: ReadonlySet<ConditionOperator> = new Set([
    'before',
    'after',
    'today',
    'yesterday',
    'tomorrow',
    'this_week',
    'this_month',
    'last_7_days',
    'last_30_days',
    'next_7_days',
    'within_next_days',
    'within_last_days',
    'older_than_days',
]);
/** Fields counted in days from a record's dates (Age, Unmodified Since). */
const AGE_FIELDS = new Set(['ageDays', 'unmodifiedDays']);

/** What a report groups by: a summary's groupings, or what a table's chart counts by. */
const groupsOf = (definition: ReportDefinition) => (definition.kind === 'summary' ? definition.groups : definition.chartBy ? [definition.chartBy] : []);

function testsDates(group: ConditionGroup, dateKeys: ReadonlySet<string>): boolean {
    return group.conditions.some((node) =>
        isConditionGroup(node) ? testsDates(node, dateKeys) : DATE_OPERATORS.has(node.op) || dateKeys.has(node.field) || AGE_FIELDS.has(node.field),
    );
}

/**
 * The date field a widget goes by when its dashboard names none (`dateKeys`: its module's date fields): the first date
 * the report groups by (a trend keeps its own axis), else the created date. Null when the report keeps dates of its
 * own (a condition on a date, or a grouping against today), so a period would fight it.
 */
export function autoPeriodField(definition: ReportDefinition, dateKeys: ReadonlySet<string>): string | null {
    const groups = groupsOf(definition);
    if (groups.some((g) => g.bucket === 'due')) return null;
    if (definition.conditions && testsDates(definition.conditions, dateKeys)) return null;
    return groups.find((g) => dateKeys.has(g.fieldKey))?.fieldKey ?? (dateKeys.has(DEFAULT_PERIOD_FIELD) ? DEFAULT_PERIOD_FIELD : null);
}

/** The date fields the conditions test, in their order. */
const testedDates = (group: ConditionGroup, dateKeys: ReadonlySet<string>): string[] =>
    group.conditions.flatMap((node) => (isConditionGroup(node) ? testedDates(node, dateKeys) : dateKeys.has(node.field) ? [node.field] : []));

/** The date a report keeps by itself: the one it groups by, else the first its conditions test, else the created date. */
function keptDate(definition: ReportDefinition, dateKeys: ReadonlySet<string>): string {
    const tested = definition.conditions ? testedDates(definition.conditions, dateKeys) : [];
    return [...groupsOf(definition).map((g) => g.fieldKey), ...tested].find((key) => dateKeys.has(key)) ?? DEFAULT_PERIOD_FIELD;
}

/**
 * The date field of a widget: the one its dashboard names while the module still has it, else the automatic one. For a
 * period of its `own` there is always one: where the automatic one leaves the report's own dates alone, the date they are.
 */
export function periodFieldOf(definition: ReportDefinition, fields: readonly PeriodField[], named: string | null | undefined, own = false): PeriodField | null {
    const dateKeys = new Set(fields.map((f) => f.key));
    const key = named && dateKeys.has(named) ? named : (autoPeriodField(definition, dateKeys) ?? (own ? keptDate(definition, dateKeys) : null));
    return fields.find((f) => f.key === key) ?? null;
}

/** The days counted from a record's own dates (`AGE_FIELDS`) by the date they are counted from. */
const AGE_OF: Readonly<Record<string, string>> = { ageDays: 'createdAt', unmodifiedDays: 'updatedAt' };

/** A group without its tests of one date. Only what every record has to meet goes: one of several alternatives stays as it is. */
function withoutTestsOf(date: string, group: ConditionGroup): ConditionGroup {
    if (group.match === 'any' && group.conditions.length > 1) return group;
    const stays = (node: ConditionGroup['conditions'][number]) => isConditionGroup(node) || (AGE_OF[node.field] ?? node.field) !== date || node.op === 'empty' || node.op === 'not_empty';
    return { ...group, conditions: group.conditions.filter(stays).map((node) => (isConditionGroup(node) ? withoutTestsOf(date, node) : node)) };
}

/**
 * What a widget runs under a period of its own that goes by `date`: that takes the place of the days the report keeps for the
 * same date ("ends in the next 90 days"). Both at once would leave the few records of both, or none. The very definition
 * when it tests no such days.
 */
export function withoutDaysOf<D extends ReportDefinition>(definition: D, date: string): D {
    if (!definition.conditions) return definition;
    const conditions = withoutTestsOf(date, definition.conditions);
    return JSON.stringify(conditions) === JSON.stringify(definition.conditions) ? definition : { ...definition, conditions };
}

export const ownerRule = (owners: readonly string[]): ConditionRule => ({ field: OWNER_FIELD, op: 'in', values: [...owners] });
export const periodRule = (field: string, range: PeriodRange): ConditionRule => ({ field, op: 'between', value: range.from, value2: range.to });
