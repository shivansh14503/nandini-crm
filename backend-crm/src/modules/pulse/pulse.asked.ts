import { z } from 'zod';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays, daysBetween, zonedStartOfDay } from '../../utils/zonedTime.js';
import { daySchema, resolvePeriod, type PeriodRange } from '../dashboards/dashboard.filters.js';
import { clockAt, type Clock } from '../dashboards/screens/screen.context.js';
import { assertSeesPeople, sightOf, type Sight } from './pulse.access.js';
import { assertDaysKept, firstDayKept } from './pulse.days.js';
import { inTeam, peopleOf, type PulseUser } from './pulse.people.js';
import { loadPulse, type PulseSettings } from './pulse.setting.js';
import type { PulseDays } from './pulse.types.js';

/** What the screens about several people over some days are asked for (Overview, Team, CRM usage, Exports and prints, Signed in as). */

const PRESETS = ['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'last_7_days', 'last_30_days', 'custom'] as const;

/** Whose days, and which: a screen's query. `usual` are the days without any asked for. */
export const daysQuerySchema = (usual: (typeof PRESETS)[number]) =>
    z
        .object({ team: z.string().trim().min(1).max(100).optional(), period: z.enum(PRESETS).default(usual), from: daySchema.optional(), to: daySchema.optional() })
        .refine((query) => query.period !== 'custom' || Boolean(query.from && query.to), { message: 'Pick both dates of the period.', path: ['from'] });
export type DaysQuery = z.infer<ReturnType<typeof daysQuerySchema>>;

/** The days asked for, as far as they are over, and those they are compared with as far as something is kept of them. Pure. */
export function periodAsked({ period, from, to }: Pick<DaysQuery, 'period' | 'from' | 'to'>, today: string, firstDay: string): { period: PeriodRange; previous: PeriodRange | null } {
    // None of the periods goes by the financial year.
    const { range, previous } = resolvePeriod({ preset: period, from, to }, today, 1)!;
    const days = { from: range.from, to: range.to < today ? range.to : today };
    assertDaysKept(days, firstDay, today);
    if (!previous) return { period: days, previous: null };
    // The viewer's own dates may reach past today: as many days before as there have been.
    const before = period === 'custom' ? { from: addDays(days.from, -(daysBetween(days.from, days.to) + 1)), to: addDays(days.from, -1) } : previous;
    return { period: days, previous: before.from < firstDay ? null : before };
}

/** When some days begin and end. */
export const momentsOf = ({ from, to }: PulseDays, { timeZone }: Clock): [Date, Date] => [zonedStartOfDay(from, timeZone), zonedStartOfDay(addDays(to, 1), timeZone)];

export interface Asked {
    settings: PulseSettings;
    sight: Sight;
    clock: Clock;
    period: PeriodRange;
    previous: PeriodRange | null;
    /** The manager it is narrowed to. */
    team: string | null;
    /** Everybody the viewer sees, and those of them who were asked for. */
    everyone: PulseUser[];
    users: PulseUser[];
}

/** Whom and which days `query` asks for. 403 for somebody who sees nobody's activity. */
export async function asked(query: DaysQuery, viewer: AuthUser, now: Date): Promise<Asked> {
    const settings = await loadPulse();
    const sight = sightOf(viewer);
    assertSeesPeople(sight);
    if (!settings.enabled) throw HttpError.badRequest('Pulse is off.');
    const clock = clockAt(now);
    const days = periodAsked(query, clock.day, firstDayKept(settings, clock.day));
    const team = query.team ?? null;
    const everyone = await peopleOf(sight);
    return { settings, sight, clock, ...days, team, everyone, users: inTeam(everyone, team) };
}
