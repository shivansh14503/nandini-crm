import { runsDefinition, type BuiltInWidgetKey, type DashboardFilters, type Period, type Widget, type WidgetDto } from '@/types/dashboard.types';
import type { ReportModule } from '@/types/report.types';
import { periodText } from '../../filters/dashboardFilters';
import type { TimeChoice, TimeMenuProps } from '../../filters/TimeMenu';
import { DASHLET_SPECS, NOW_DATES } from './specs';

/** The time of a dashlet as its menu offers it, and what a pick changes about the dashlet. Pure. */

const AS_PAGE = 'page';
const ALL = 'all';
const EVERY_DATE: TimeChoice = { key: ALL, label: 'All time' };
const AS_THINGS_STAND: TimeChoice = { key: AS_PAGE, label: 'Any time', note: 'as things stand now' };
/** What a list of days shows while no time is picked for it, where that isn't today. */
const AS_IT_COMES: Readonly<Partial<Record<BuiltInWidgetKey, TimeChoice>>> = { 'week-ahead': { key: AS_PAGE, label: 'The 7 days after today' }, 'my-tickets': AS_THINGS_STAND, 'my-renewals': { key: AS_PAGE, label: 'The next 30 days' } };

export type DashletTime = Pick<TimeMenuProps, 'value' | 'choices' | 'chosen' | 'ahead' | 'short'> & {
    /** The module whose dates it can go by, and the one it goes by until another is picked; null = no date to pick. */
    dated: { module: ReportModule; standard: string | null } | null;
};

/** What can be picked for a dashlet; null for one that is always about today or this month. */
export function timeOf(widget: Pick<Widget, 'source' | 'period' | 'followsPeriod'>, page: DashboardFilters | null, today: string): DashletTime | null {
    const { source, period, followsPeriod } = widget;
    const all = period?.preset === ALL;
    const asPage: TimeChoice = { key: AS_PAGE, label: 'Same as the page', ...(page ? { note: periodText(page.period, today) } : {}) };
    const own = { value: all ? null : period, chosen: all || (!period && !followsPeriod) ? ALL : AS_PAGE };
    if (runsDefinition(source)) return { ...own, choices: [asPage, EVERY_DATE], ahead: true, dated: null };
    const { time, modules } = DASHLET_SPECS[source.widgetKey];
    const only = { value: period, chosen: AS_PAGE };
    switch (time) {
        case 'period':
            return { ...own, chosen: all ? ALL : AS_PAGE, choices: [asPage, EVERY_DATE], ahead: false, dated: null };
        case 'days':
            // Of contracts few end on any day: theirs can be a quarter too.
            return { ...only, choices: [AS_IT_COMES[source.widgetKey] ?? { key: AS_PAGE, label: 'Today', like: 'today' }], ahead: true, short: source.widgetKey !== 'my-renewals', dated: null };
        case 'date':
            return { ...only, choices: [AS_THINGS_STAND], ahead: true, dated: { module: modules[0], standard: NOW_DATES[modules[0]] ?? null } };
        case null:
            return null;
    }
}

/** The date that says when something is planned for a record. */
const PLANNED_DATES: Readonly<Partial<Record<ReportModule, string>>> = { activities: 'startAt', leads: 'nextFollowupDate', opportunities: 'nextFollowupDate', tickets: 'dueDate', contracts: 'endDate', quotations: 'validUntil', 'development-projects': 'expectedCloseDate' };
/** Dates of what has happened: none of them lies ahead. */
const PAST_DATES: ReadonlySet<string> = new Set(['createdAt', 'updatedAt', 'closedWonAt']);

export const liesAhead = ({ preset, from }: Period, today: string): boolean => preset === 'tomorrow' || preset.startsWith('next_') || (preset === 'custom' && Boolean(from && from > today));

/** What a choice of the menu changes about the dashlet. */
export const chosenTime = (key: string): Pick<Widget, 'period' | 'followsPeriod'> => ({ period: key === ALL ? { preset: 'all' } : null, followsPeriod: true });

/** Days that are worked through in order: today, this week and those ahead. */
const isPlan = (period: Period, today: string): boolean => period.preset === 'today' || period.preset === 'this_week' || liesAhead(period, today);

/**
 * What a period picked for it changes. For days ahead, records that go by the day they were made go by the day something is
 * planned; and a list of its own that nobody sorted stands in the order of those days.
 */
export function pickedTime({ source, periodField, report }: Pick<WidgetDto, 'source' | 'periodField' | 'report'>, period: Period, today: string): Pick<Widget, 'period'> & Partial<Pick<Widget, 'periodField' | 'source'>> {
    const spec = runsDefinition(source) ? null : DASHLET_SPECS[source.widgetKey];
    const dated = spec ? (spec.time === 'date' ? spec.modules[0] : undefined) : report?.module;
    const planned = dated && PLANNED_DATES[dated];
    const goesBy = periodField ?? (spec && dated ? NOW_DATES[dated] : null) ?? null;
    const field = planned && liesAhead(period, today) && (!goesBy || PAST_DATES.has(goesBy)) ? planned : periodField;
    const own = source.kind === 'own' && source.definition.kind === 'table' ? { ...source, definition: source.definition } : null;
    const sorts = own && field && !own.definition.sortBy && isPlan(period, today) && !PAST_DATES.has(field) && own.definition.columns.includes(field);
    return {
        period,
        ...(field === periodField ? {} : { periodField: field }),
        ...(sorts ? { source: { ...own, definition: { ...own.definition, sortBy: field, sortOrder: 'asc' } } } : {}),
    };
}

/** The period a new dashlet starts with where the page has none to follow: this month, for figures of a period and for records of its own. All of them at once would say little. */
export function startOf({ source, period }: Pick<Widget, 'source' | 'period'>, picked: boolean): Pick<Widget, 'period'> {
    const needed = source.kind === 'own' || (source.kind === 'builtin' && DASHLET_SPECS[source.widgetKey].time === 'period');
    return { period: period ?? (needed && !picked ? { preset: 'this_month' } : null) };
}
