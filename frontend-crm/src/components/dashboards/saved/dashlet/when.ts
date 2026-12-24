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

/** The time of its own that counts for a dashlet of a kind. Null: it has none, and goes by the page or shows what it comes with. */
export function countedTime(kind: TimeKind | null, { period, followsPeriod }: Pick<Widget, 'period' | 'followsPeriod'>): Period | null {
    // Neither a period nor the page's is every date as well.
    if (kind === 'period') return period ?? (followsPeriod ? null : { preset: 'all' });
    // Days that are listed, and records that are there now, have no "every date" to pick.
    return kind && period?.preset !== 'all' ? period : null;
}

/** Whether it reaches days to come: what is planned on them counts then, not what was made. Today alone doesn't. */
export const liesAhead = ({ preset, from, to }: Period, today: string): boolean => preset === 'tomorrow' || preset.startsWith('next_') || (preset === 'custom' && Boolean(from && to && from >= today && to > today));
