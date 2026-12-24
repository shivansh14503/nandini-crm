import type { QueryKey } from '@tanstack/react-query';
import { screenKey } from '@/hooks/queries/useDashboardScreens';
import { attentionKey, recentKey, widgetRunKey } from '@/hooks/queries/useDashboards';
import { ADMIN_SESSIONS_QUERY_KEY } from '@/hooks/queries/useSessionsAdmin';
import { systemHealthKeys } from '@/hooks/queries/useSystemHealth';
import { MAX_ROW_COLUMNS, runsDefinition, type BuiltInWidgetKey, type DashboardFilters, type RecordsAsk, type ScreenInput, type Widget, type WidgetRunInput } from '@/types/dashboard.types';
import { QUEUE_KINDS, type QueueKind, type ScreenKey } from '@/types/dashboardScreens.types';
import type { ReportModule } from '@/types/report.types';
import { ALL_TIME, EVERYONE } from '../../filters/dashboardFilters';
import { rowsToAsk } from './settings';
import { DASHLET_SPECS } from './specs';
import { nowDateOf, ownTime, RECORD_DATES } from './time';

/**
 * What a dashlet asks the server for: its own people, time and conditions, else the page's. Dashlets of one board that ask
 * the same of a built-in tab share its answer, so they can't disagree. Pure.
 */

type Asking = Pick<Widget, 'source' | 'view' | 'period' | 'followsPeriod' | 'periodField' | 'people' | 'rows' | 'options'>;

/** Whose records and which days a dashlet shows: its own people and time, else the page's. */
export const filtersOf = (widget: Asking, page: DashboardFilters): DashboardFilters => ({ people: widget.people ?? page.people, period: ownTime(widget) ?? page.period });

/** What a widget that runs a definition is run with. Null: it isn't known yet whom the viewer may pick, or it draws itself. */
export function runOf(widget: Asking, page: DashboardFilters | null): WidgetRunInput | null {
    const { source, view, periodField, rows } = widget;
    if (!page || !runsDefinition(source)) return null;
    // It goes by a period either way: one of its own, or the page's.
    return { source, view, ...filtersOf(widget, page), ownPeriod: ownTime(widget) !== null, followsPeriod: true, periodField, ...(rows ? { rows } : {}) };
}

/** What a date field is called as a column of a list: a record's own dates and an admin's fields have longer names there. The one of them there isn't is left out by the server. */
const dateColumns = (field: string): string[] => (RECORD_DATES.has(field) ? [`record.${field}`] : [field, `customFields.${field}`]);

/** What a built-in dashlet narrows the records of each module to, and the fields it adds to them. */
function recordsOf(key: BuiltInWidgetKey, widget: Asking): ScreenInput['records'] {
    const { modules, lists } = DASHLET_SPECS[key];
    const { options } = widget;
    const period = ownTime(widget);
    const dated = period && nowDateOf(widget);
    const asked = [...new Set([...modules, ...lists])].flatMap((module): [ReportModule, RecordsAsk][] => {
        const conditions = modules.includes(module) ? options?.conditions[module] : undefined;
        const field = dated?.module === module ? dated.field : undefined;
        // A ticket says how long its SLA leaves it, so a list picked by another date shows that one too. Contracts and quotations show theirs anyway.
        const shown = lists.includes(module) ? [...(options?.columns[module] ?? []), ...(field && module === 'tickets' ? dateColumns(field) : [])] : [];
        const columns = [...new Set(shown)].slice(0, MAX_ROW_COLUMNS);
        const ask: RecordsAsk = { ...(conditions ? { conditions } : {}), ...(period && field ? { within: { field, period } } : {}), ...(columns.length ? { columns } : {}) };
        return Object.keys(ask).length ? [[module, ask]] : [];
    });
    return asked.length ? Object.fromEntries(asked) : undefined;
}

/** The work a list of one kind is made of: asked for alone, which is read faster, once the list has a time, conditions or columns of its own. Until then it shares the tab's answer. */
const ONE_KIND: Readonly<Partial<Record<BuiltInWidgetKey, QueueKind[]>>> = { 'today-schedule': ['activities', 'followups'], 'overdue-work': ['activities', 'followups'], 'my-tickets': ['tickets'], 'my-renewals': ['renewals'] };

/** The kinds of work a list of the viewer's day is asked for; undefined = all of them. `own`: it asks for something else than the tab anyway. */
function kindsOf(key: BuiltInWidgetKey, { options }: Asking, own: boolean): QueueKind[] | undefined {
    if (key !== 'today-queue') return own ? ONE_KIND[key] : undefined;
    // In the order they come in, whichever order somebody put them in: the same kinds are the same question.
    const kinds = QUEUE_KINDS.filter((kind) => options?.parts?.includes(kind));
    return kinds.length && kinds.length < QUEUE_KINDS.length ? kinds : undefined;
}

/** What a built-in tab as it comes is asked for: every dashlet on it with no people, time or conditions of its own shares the answer. */
export const tabInput = (tab: ScreenKey, { people, period }: DashboardFilters): ScreenInput => (tab === 'today' ? {} : tab === 'renewals' ? { people } : { people, period });

/** What a built-in dashlet asks of the tab it is a part of; null = not yet, or it isn't part of one. */
export function screenOf(widget: Asking, page: DashboardFilters | null): { screen: ScreenKey; input: ScreenInput } | null {
    if (!page || widget.source.kind !== 'builtin') return null;
    const key = widget.source.widgetKey;
    const { screen, time } = DASHLET_SPECS[key];
    if (!screen) return null;
    const records = recordsOf(key, widget);
    const { people, period } = filtersOf(widget, page);
    const days = time === 'days' ? ownTime(widget) : null;
    const kinds = kindsOf(key, widget, Boolean(days || records));
    const rows = rowsToAsk(widget);
    return {
        screen,
        input: {
            // A time of its own narrows the records of what shows how things stand now; the period of its figures stays the page's.
            ...tabInput(screen, { people, period: time === 'date' ? page.period : period }),
            ...(days ? { period: days } : {}),
            ...(kinds ? { kinds } : {}),
            ...(records ? { records } : {}),
            ...(rows ? { rows } : {}),
        },
    };
}

/** The people, days and conditions the records behind a dashlet's numbers are listed for: the ones it was counted for. */
export function deskOf(widget: Asking, page: DashboardFilters): ScreenInput {
    const part = screenOf(widget, page);
    if (!part) return filtersOf(widget, page);
    // Today is always the viewer's own, and says its days itself.
    return part.screen === 'today' ? { people: { kind: 'me' }, period: ALL_TIME, records: part.input.records } : part.input;
}

/** A month's goals are the month's, whatever period the page shows. */
export const goalsInput = (people: DashboardFilters['people']): DashboardFilters => ({ people, period: { preset: 'this_month' } });

/** The reads a dashlet is drawn from: what its Refresh reads again. `team`: the viewer has the Team tab. */
export function readsOf(widget: Asking, page: DashboardFilters | null, team: boolean): QueryKey[] {
    if (!page) return [];
    if (widget.source.kind !== 'builtin') return [widgetRunKey(runOf(widget, page))];
    const part = screenOf(widget, page);
    if (part) return [screenKey(part.screen, part.input)];
    const people = widget.people ?? page.people ?? EVERYONE;
    switch (widget.source.widgetKey) {
        case 'needs-attention':
            return [attentionKey(people, rowsToAsk(widget))];
        case 'recently-opened':
            return [recentKey(rowsToAsk(widget))];
        case 'monthly-goals':
            return [team ? screenKey('team', goalsInput(people)) : screenKey('today', {})];
        case 'system-health':
            return [systemHealthKeys.diagnostics()];
        case 'signed-in-now':
            return [ADMIN_SESSIONS_QUERY_KEY];
        default:
            return [];
    }
}
