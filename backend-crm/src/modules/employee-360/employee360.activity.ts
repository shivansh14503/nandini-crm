import type { AuthUser } from '../../types/user.types.js';
import { sees, sightOf } from '../pulse/pulse.access.js';
import { totalsBetween } from '../pulse/pulse.history.js';
import { calendarBack, workdaysBefore } from '../pulse/pulse.now.js';
import { loadPulse } from '../pulse/pulse.setting.js';
import { noteView } from '../pulse/pulse.views.js';
import type { Clock } from '../dashboards/screens/screen.context.js';
import type { Employee } from './employee360.people.js';
import type { Employee360Dto } from './employee360.types.js';

/**
 * How long somebody was active, for who may see that in Pulse (pulse.access.ts): never on somebody's own page. Whoever is shown
 * it has looked at the person's days, so it is noted as Pulse notes it (View log).
 */

/** Working days in the chart, today included, and those before it that say what is usual. */
const CHART_DAYS = 6;
const USUAL_DAYS = 20;
const USUAL_AT_LEAST = 5;

const average = (seconds: readonly number[]): number => Math.round(seconds.reduce((sum, value) => sum + value, 0) / seconds.length);

/** What the seconds of the working days say (pure): `days` are those of the chart, today last, `earlier` the ones before. A day without any is a day off. */
export function activityOf(days: readonly string[], earlier: readonly string[], secondsOn: (day: string) => number): NonNullable<Employee360Dto['activity']> {
    const worked = (which: readonly string[]) => which.map(secondsOn).filter((seconds) => seconds > 0);
    const [over, before] = [worked(days.slice(0, -1)), worked(earlier)];
    return { average: over.length ? average(over) : null, usual: before.length >= USUAL_AT_LEAST ? average(before) : null, days: days.map((day) => ({ day, activeSeconds: secondsOn(day) })) };
}

export async function loadActivity({ id, username, name }: Employee, viewer: AuthUser, { now, day: today }: Clock): Promise<Employee360Dto['activity']> {
    const { enabled } = await loadPulse();
    if (!enabled || !sees(sightOf(viewer), username)) return null;
    const calendar = await calendarBack(now, (CHART_DAYS + USUAL_DAYS) * 2);
    const before = workdaysBefore(calendar, today, CHART_DAYS - 1 + USUAL_DAYS);
    const days = [...before.slice(-(CHART_DAYS - 1)), today];
    const totals = new Map((await totalsBetween([id], before[0] ?? today, today, now)).map(({ day, activeSeconds }) => [day, activeSeconds]));
    await noteView(viewer, { screen: 'day', person: { username, name }, from: days[0], to: today });
    return activityOf(days, before.slice(0, -(CHART_DAYS - 1)), (day) => totals.get(day) ?? 0);
}
