import { runsDefinition, type BuiltInWidgetKey, type DashboardFilters, type Period, type Widget, type WidgetDto } from '@/types/dashboard.types';
import type { ReportDefinition, ReportModule } from '@/types/report.types';
import { periodText, takesPeriod } from '../../filters/dashboardFilters';
import type { TimeChoice, TimeMenuProps } from '../../filters/TimeMenu';
import { keepsDates } from '../widgets/recordsTable';
import { partsOf } from './settings';
import { DASHLET_SPECS, NOW_DATES, type TimeKind } from './specs';
import { countedTime, datedModule, kindFor, liesAhead, tellApart } from './when';

/** The time of a dashlet: the one of its own that counts, what its menu offers, and what a pick changes about it. Pure. */

type Settings = Pick<Widget, 'source' | 'options'>;
type Timed = Settings & Pick<Widget, 'period' | 'followsPeriod'>;

const specOf = ({ source }: Pick<Widget, 'source'>) => (runsDefinition(source) ? null : DASHLET_SPECS[source.widgetKey]);

/** The pieces of a built-in dashlet that show. */
function shownOf(widget: Settings): string[] {
    const all = specOf(widget)?.parts?.choices.map(({ key }) => key);
    return all ? partsOf(widget, all) : [];
}

/** What a time of its own means for a dashlet as it is set up. Null: nothing it shows goes by one, so none is offered. */
export function timeKindOf(widget: Settings): TimeKind | null {
    const spec = specOf(widget);
    return spec ? kindFor(spec, shownOf(widget)) : 'period';
}

/** The time of its own that counts: what it asks for, what its chip says and what its menu marks. Null: the page's, or what it comes with. */
export const ownTime = (widget: Timed): Period | null => countedTime(timeKindOf(widget), widget);

const AS_PAGE = 'page';
const ALL = 'all';
const EVERY_DATE: TimeChoice = { key: ALL, label: 'All time' };
/** What it shows while no time is picked for it, where that is neither today nor how things stand now. */
const AS_IT_COMES: Readonly<Partial<Record<BuiltInWidgetKey, string>>> = {
    'week-ahead': 'The 7 days after today',
    'my-renewals': 'The next 30 days',
    'contract-renewals': 'Within 90 days',
    'deals-to-push': 'Within 7 days',
};
const asItComes = (key: BuiltInWidgetKey, otherwise: TimeChoice): TimeChoice => (AS_IT_COMES[key] ? { key: AS_PAGE, label: AS_IT_COMES[key] } : otherwise);
const TODAY: TimeChoice = { key: AS_PAGE, label: 'Today', like: 'today' };
const AS_THINGS_STAND: TimeChoice = { key: AS_PAGE, label: 'Any time', note: 'as things stand now' };
/** The days "Coming up" draws at most (backend `weekAhead`). */
const MOST_DAYS = 31;

export type DashletTime = Pick<TimeMenuProps, 'value' | 'choices' | 'chosen' | 'ahead' | 'short' | 'most'> & {
    /** The module whose dates it can go by, and the one it goes by until another is picked; null = no date to pick. */
    dated: { module: ReportModule; standard: string | null } | null;
};

/** What the page of a dashlet has: the period "Same as the page" stands for, and whether there is a picker for it. */
export interface TimePage {
    page: DashboardFilters | null;
    timed: boolean;
}

/** What can be picked for a dashlet. Null: nothing it shows goes by a time. `keeps`: the definition it runs keeps dates of its own (`keepsOwnDates`). */
export function timeOf(widget: Timed & Pick<WidgetDto, 'report'>, { page, timed }: TimePage, today: string, keeps = false): DashletTime | null {
    const { source, report } = widget;
    const own = ownTime(widget);
    const value = own?.preset === ALL ? null : own;
    const kind = timeKindOf(widget);
    if (kind === 'period') {
        const asPage: TimeChoice = { key: AS_PAGE, label: 'Same as the page', ...(page ? { note: periodText(page.period, today) } : {}) };
        // A page without a picker shows every date, and so does whatever follows it.
        const choices = keeps ? [{ key: AS_PAGE, label: 'Dates of its own' }] : timed ? [asPage, EVERY_DATE] : [EVERY_DATE];
        const dated = runsDefinition(source) && report ? { module: report.module, standard: null } : null;
        return { value, choices, chosen: !keeps && (own || !timed) ? ALL : AS_PAGE, ahead: runsDefinition(source), dated };
    }
    if (!kind || runsDefinition(source)) return null;
    const { widgetKey } = source;
    if (kind === 'days') {
        // Of contracts few end on any day: theirs can be a quarter too.
        const span = widgetKey === 'week-ahead' ? { short: true, most: MOST_DAYS } : { short: widgetKey !== 'my-renewals' };
        return { value, choices: [asItComes(widgetKey, widgetKey === 'my-tickets' ? AS_THINGS_STAND : TODAY)], chosen: AS_PAGE, ahead: true, ...span, dated: null };
    }
    const dated = datedModule(DASHLET_SPECS[widgetKey]);
    return { value, choices: [asItComes(widgetKey, AS_THINGS_STAND)], chosen: AS_PAGE, ahead: true, dated: dated && { module: dated, standard: NOW_DATES[dated] ?? null } };
}

/** Whether a dashlet can have this period: one it had while it showed something else may be none of its own. */
export function fits(period: Period, widget: Timed & Pick<WidgetDto, 'report'>, today: string): boolean {
    const time = timeOf(widget, { page: null, timed: true }, today);
    return time !== null && (time.ahead || !liesAhead(period, today)) && takesPeriod(time, period);
}

// ── The date it goes by ──────────────────────────────────────────────────────

/** The date a time goes by on a built-in dashlet that shows how things stand now: only the records of `module` whose `field` falls in it count. Null for any other dashlet. */
export function nowDateOf({ source, periodField }: Pick<Widget, 'source' | 'periodField'>): { module: ReportModule; field: string | undefined } | null {
    const spec = specOf({ source });
    const dated = spec && datedModule(spec);
    return dated && { module: dated, field: periodField ?? NOW_DATES[dated] };
}

/** Whether a dashlet goes by the dates its definition keeps (a "next 90 days"): the page's period doesn't reach it until a date is picked. `dates`: those of its module. */
export const keepsOwnDates = ({ periodField }: Pick<Widget, 'periodField'>, definition: ReportDefinition | null, dates: readonly { key: string }[] | undefined): boolean =>
    Boolean(!periodField && definition && dates && keepsDates(definition, dates));

/** The date a period goes by while nobody picked one (backend `autoPeriodField`): the first date it is grouped by, else the day a record was made; null = the definition keeps dates of its own. */
export function usualDate(definition: ReportDefinition, dates: readonly { key: string }[]): string | null {
    if (keepsDates(definition, dates)) return null;
    const groups = definition.kind === 'summary' ? definition.groups : definition.chartBy ? [definition.chartBy] : [];
    const has = (key: string) => dates.some((date) => date.key === key);
    return groups.find(({ fieldKey }) => has(fieldKey))?.fieldKey ?? (has('createdAt') ? 'createdAt' : null);
}

const NAMES = new Intl.ListFormat('en-GB');

/** What a time of its own is about, as the tooltip of its chip says it. `date`: what the date it goes by is called, once that is known; `timed`: the page has a period, too. */
export function aboutTime(widget: Settings, time: Period, { date, timed }: { date: string | undefined; timed: boolean }): string {
    const besides = timed ? '\nWhatever the page shows' : '';
    if (time.preset === ALL) return `Every date${besides}`;
    const spec = specOf(widget);
    const pieces = spec ? tellApart(spec, shownOf(widget)) : { timed: [], now: [] };
    if (!pieces.now.length) return date ? `By ${date}` : `Its own time${besides}`;
    const names = pieces.timed.flatMap((key) => spec?.parts?.choices.find((choice) => choice.key === key)?.label ?? []);
    return `${NAMES.format(names)}${date ? ` by ${date}` : ''}\n${pieces.now.length > 1 ? 'The others are' : 'The other is'} as things stand now`;
}

// ── A pick ───────────────────────────────────────────────────────────────────

/** The date that says when something is planned for a record. */
const PLANNED_DATES: Readonly<Partial<Record<ReportModule, string>>> = { activities: 'startAt', leads: 'nextFollowupDate', opportunities: 'nextFollowupDate', tickets: 'dueDate', contracts: 'endDate', quotations: 'validUntil', 'development-projects': 'expectedCloseDate' };
/** The dates a record keeps by itself, of what has happened: none of them lies ahead. */
export const RECORD_DATES: ReadonlySet<string> = new Set(['createdAt', 'updatedAt', 'closedWonAt']);

/** What a choice of the menu changes about the dashlet. */
export const chosenTime = (key: string): Pick<Widget, 'period' | 'followsPeriod'> => ({ period: key === ALL ? { preset: 'all' } : null, followsPeriod: true });

/** Days that are worked through in order: today, this week and those ahead. */
const isPlan = (period: Period, today: string): boolean => period.preset === 'today' || period.preset === 'this_week' || liesAhead(period, today);

/**
 * What a period picked for it changes. For days ahead, records that go by the day they were made go by the day something is
 * planned; and a list of its own that nobody sorted stands in the order of those days.
 */
export function pickedTime({ source, periodField, report }: Pick<WidgetDto, 'source' | 'periodField' | 'report'>, period: Period, today: string): Pick<Widget, 'period'> & Partial<Pick<Widget, 'periodField' | 'source'>> {
    const spec = specOf({ source });
    const dated = spec ? datedModule(spec) : report?.module;
    const planned = dated && PLANNED_DATES[dated];
    const goesBy = periodField ?? (spec && dated ? NOW_DATES[dated] : null) ?? null;
    const field = planned && liesAhead(period, today) && (!goesBy || RECORD_DATES.has(goesBy)) ? planned : periodField;
    const own = source.kind === 'own' && source.definition.kind === 'table' ? { ...source, definition: source.definition } : null;
    const sorts = own && field && !own.definition.sortBy && isPlan(period, today) && !RECORD_DATES.has(field) && own.definition.columns.includes(field);
    return {
        period,
        ...(field === periodField ? {} : { periodField: field }),
        ...(sorts ? { source: { ...own, definition: { ...own.definition, sortBy: field, sortOrder: 'asc' } } } : {}),
    };
}

/** The period a new dashlet starts with where the page has none to follow: this month, for figures of a period and for records of its own. All of them at once would say little. */
export function startOf(widget: Settings & Pick<Widget, 'period'>, picked: boolean): Pick<Widget, 'period'> {
    const needed = widget.source.kind === 'own' || (widget.source.kind === 'builtin' && timeKindOf(widget) === 'period');
    return { period: widget.period ?? (needed && !picked ? { preset: 'this_month' } : null) };
}
