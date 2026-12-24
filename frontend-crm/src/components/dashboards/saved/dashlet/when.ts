import type { Period, Widget } from '@/types/dashboard.types';
import type { ReportModule } from '@/types/report.types';
import type { DashletSpec, TimeKind } from './specs';

/**
 * The rules about a time of a dashlet's own: whether it counts, and what it is about. `time.ts` puts them to a widget, and
 * everything that asks for a time, says it or offers one goes through there. Pure. It imports types only, so that
 * backend-crm/src/validators/dashboardStarts.test.ts can run them.
 */

type Timed = Pick<DashletSpec, 'time' | 'timedParts'>;

/** What a time means for a dashlet that shows `shown` of its pieces. Null: it is about none of them. */
export const kindFor = ({ time, timedParts }: Timed, shown: readonly string[]): TimeKind | null => (!timedParts || timedParts.some((key) => shown.includes(key)) ? time : null);

/** The pieces shown, told apart: `timed` go by the time; `now` show how things stand, whatever time it has. */
export const tellApart = ({ timedParts }: Timed, shown: readonly string[]): Record<'timed' | 'now', string[]> => ({
    timed: shown.filter((key) => !timedParts || timedParts.includes(key)),
    now: shown.filter((key) => timedParts && !timedParts.includes(key)),
});

/** The module whose dates a time goes by, for what shows how things stand now: that of the pieces it is about, else the first one counted. */
export const datedModule = ({ time, timedParts, parts, modules }: Pick<DashletSpec, 'time' | 'timedParts' | 'parts' | 'modules'>): ReportModule | null =>
    time === 'date' ? (parts?.choices.find(({ key }) => timedParts?.includes(key))?.of?.[0] ?? modules[0]) : null;

/** The dates a record keeps by itself, of what has happened: none of them lies ahead. */
export const RECORD_DATES: ReadonlySet<string> = new Set(['createdAt', 'updatedAt', 'closedWonAt']);
/** The date that says when something is planned for a record. */
export const PLANNED_DATES: Readonly<Partial<Record<ReportModule, string>>> = { activities: 'startAt', leads: 'nextFollowupDate', opportunities: 'nextFollowupDate', tickets: 'dueDate', contracts: 'endDate', quotations: 'validUntil', 'development-projects': 'expectedCloseDate' };

/**
 * The date that was picked for a dashlet of how things stand now. A time ahead used to bring along the one something is planned
 * for in the first module it counts: where its time is about another module, whose records have no such date, none was picked.
 */
export function pickedDate(spec: Parameters<typeof datedModule>[0], periodField: string | null): string | null {
    const dated = datedModule(spec);
    const [first] = spec.modules;
    return dated && dated !== first && periodField === PLANNED_DATES[first] ? null : periodField;
}

/** The dates on the built-in form of a ticket: any other is a field an admin added. */
const TICKET_DATES: ReadonlySet<string> = new Set(['dueDate']);
/** What a date of tickets is called as a column of their list: a record's own dates and an admin's fields have longer names there. */
export const ticketColumn = (date: string): string => (RECORD_DATES.has(date) ? `record.${date}` : TICKET_DATES.has(date) ? date : `customFields.${date}`);

/** The time of its own that counts for a dashlet of a kind. Null: it has none, and goes by the page or shows what it comes with. */
export function countedTime(kind: TimeKind | null, { period, followsPeriod }: Pick<Widget, 'period' | 'followsPeriod'>): Period | null {
    // Neither a period nor the page's is every date as well.
    if (kind === 'period') return period ?? (followsPeriod ? null : { preset: 'all' });
    // Days that are listed, and records that are there now, have no "every date" to pick.
    return kind && period?.preset !== 'all' ? period : null;
}

/** Whether it reaches days to come: what is planned on them counts then, not what was made. Today alone doesn't. */
export const liesAhead = ({ preset, from, to }: Period, today: string): boolean => preset === 'tomorrow' || preset.startsWith('next_') || (preset === 'custom' && Boolean(from && to && from >= today && to > today));
