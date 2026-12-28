import { z } from 'zod';
import { ENV } from '../../../config/env.js';
import { prisma } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { isOpenAt, nextOpening } from '../../business-hours/businessTime.js';
import { inTeam, peopleOf, teamsOf, type PulseUser } from '../pulse.people.js';
import { calendarNow } from '../pulse.record.js';
import { loadPulse, recordsLocation } from '../pulse.setting.js';
import { noteView } from '../pulse.views.js';
import { assertLocates, locationSightOf, NOT_LOCATED_MESSAGE } from './location.access.js';
import { isPending, OPEN_MS } from './location.rules.js';
import { LOCATION_SIGNALS, type LocationDay, type LocationPlace, type LocationRow, type LocationScreen } from './location.types.js';

/** Pulse › Location (CRM-728): the last known place of everybody the viewer may locate, and one person's places on a day. */

interface PointRow {
    at: Date;
    latitude: number;
    longitude: number;
    accuracy: number;
    asked: boolean;
}

const toPlace = ({ at, latitude, longitude, accuracy, asked }: PointRow): LocationPlace => ({ at: at.toISOString(), latitude, longitude, accuracy, asked });

/** The newest place of each of `userIds`: one step into the index a person, however many are stored. */
async function lastPlaces(userIds: readonly number[]): Promise<Map<number, PointRow>> {
    const rows = await prisma.$queryRaw<(PointRow & { userId: number })[]>`
        SELECT u.[userId], p.[at], p.[latitude], p.[longitude], p.[accuracy], p.[asked]
        FROM OPENJSON(${JSON.stringify(userIds)}) WITH ([userId] INT '$') u
        CROSS APPLY (SELECT TOP 1 * FROM [dbo].[LocationPoint] x WHERE x.[userId] = u.[userId] ORDER BY x.[at] DESC) p`;
    return new Map(rows.map((row) => [row.userId, row]));
}

/** The rows of `users`, in their order. */
export async function locationRows(users: readonly PulseUser[], now: Date): Promise<LocationRow[]> {
    if (users.length === 0) return [];
    const ids = users.map(({ id }) => id);
    const [places, states] = await Promise.all([lastPlaces(ids), prisma.locationState.findMany({ where: { userId: { in: ids } } })]);
    const stateOf = new Map(states.map((state) => [state.userId, state]));
    return users.map(({ id, person }) => {
        const place = places.get(id);
        const state = stateOf.get(id);
        const open = Boolean(state?.seenAt && now.getTime() - state.seenAt.getTime() <= OPEN_MS);
        const pingedAt = state?.pingedAt ?? null;
        return {
            person,
            place: place ? toPlace(place) : null,
            noticed: Boolean(state?.noticeAt),
            signal: LOCATION_SIGNALS.find((one) => one === state?.signal) ?? null,
            open,
            inFront: open && Boolean(state?.inFront),
            pingedAt: isPending(pingedAt, place?.at ?? null, now) ? pingedAt!.toISOString() : null,
        };
    });
}

export const screenQuerySchema = z.object({ team: z.string().trim().min(1).max(100).optional() });

/** GET /api/pulse/location: who has a place first, each part by name. */
export async function locationScreen(query: unknown, viewer: AuthUser, now = new Date()): Promise<LocationScreen> {
    const { team = null } = screenQuerySchema.parse(query ?? {});
    const sight = locationSightOf(viewer);
    if (sight.kind === 'nobody') throw HttpError.forbidden('Your role can’t see where people are. Ask an admin.');
    const [settings, calendar, everybody] = await Promise.all([loadPulse(), calendarNow(now), peopleOf(sight)]);
    const users = inTeam(everybody, team);
    const on = recordsLocation(settings);
    const openNow = isOpenAt(calendar, now);
    // Nothing is shown while nothing is recorded, as on the other Pulse screens.
    if (on) await noteView(viewer, { screen: 'location', team, people: users.length });
    return {
        asOf: now.toISOString(),
        today: zonedDayOf(now, ENV.BUSINESS_TIMEZONE),
        on,
        everyMinutes: settings.location.everyMinutes,
        openNow,
        opensAt: openNow ? null : (nextOpening(calendar, now)?.toISOString() ?? null),
        teams: teamsOf(everybody),
        people: on ? (await locationRows(users, now)).sort((a, b) => Number(b.place !== null) - Number(a.place !== null)) : [],
    };
}

export const dayQuerySchema = z.object({ date: z.iso.date({ message: 'Pick a day.' }).optional() });

/** GET /api/pulse/location/people/:username. */
export async function locationDay(username: string, query: unknown, viewer: AuthUser, now = new Date()): Promise<LocationDay> {
    const { date } = dayQuerySchema.parse(query ?? {});
    const sight = assertLocates(viewer, username);
    const settings = await loadPulse();
    if (!recordsLocation(settings)) throw HttpError.badRequest(NOT_LOCATED_MESSAGE);
    const [user] = await peopleOf(sight, username);
    if (!user) throw HttpError.notFound('This person is no longer active in the CRM.');
    const timeZone = ENV.BUSINESS_TIMEZONE;
    const today = zonedDayOf(now, timeZone);
    const firstDay = addDays(today, -settings.location.keepDays);
    const day = !date || date > today ? today : date < firstDay ? firstDay : date;
    await noteView(viewer, { screen: 'places', person: user.person, from: day, to: day });
    const points = await prisma.locationPoint.findMany({ where: { userId: user.id, at: { gte: zonedStartOfDay(day, timeZone), lt: zonedStartOfDay(addDays(day, 1), timeZone) } }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    return { person: user.person, day, today, firstDay, places: points.map(toPlace) };
}
