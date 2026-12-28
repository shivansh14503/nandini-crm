import { z } from 'zod';
import { prisma } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { isUniqueViolation } from '../../../utils/prismaErrors.js';
import { isOpenAt } from '../../business-hours/businessTime.js';
import { sameName } from '../pulse.access.js';
import { peopleOf } from '../pulse.people.js';
import { calendarNow } from '../pulse.record.js';
import { loadPulse, recordsLocation } from '../pulse.setting.js';
import { notePing } from '../pulse.views.js';
import { assertLocates, NOT_LOCATED_MESSAGE } from './location.access.js';
import { isPending, isWanted, replaces } from './location.rules.js';
import { LOCATION_SIGNALS, type LocationCheck, type LocationRow } from './location.types.js';
import { locationRows } from './location.screens.js';

/**
 * Records where the device of a signed-in person is (CRM-728). The web app (frontend components/pulse/location/tracker)
 * asks every few seconds whether its place is wanted: because it is time again, or because somebody pinged. Nothing is
 * stored outside business hours, nor before the person went on from the message that says their location is recorded;
 * the browser's own question comes after that. The server alone says when it is.
 */

export const checkSchema = z.object({
    signal: z.enum(LOCATION_SIGNALS),
    /** The CRM's tab is in front. */
    inFront: z.boolean(),
});

export const placeSchema = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    /** Metres. */
    accuracy: z.number().min(0).max(50_000_000),
});

const lastPointAt = async (userId: number): Promise<Date | null> => (await prisma.locationPoint.findFirst({ where: { userId }, orderBy: { at: 'desc' }, select: { at: true } }))?.at ?? null;

type StateChange = Partial<{ noticeAt: Date; signal: string; seenAt: Date; inFront: boolean; pingedAt: Date }>;

async function writeState(userId: number, data: StateChange): Promise<void> {
    const update = () => prisma.locationState.updateMany({ where: { userId }, data });
    if ((await update()).count > 0) return;
    try {
        await prisma.locationState.create({ data: { userId, ...data } });
    } catch (err) {
        // Another tab wrote the first row at the same moment.
        if (!isUniqueViolation(err)) throw err;
        await update();
    }
}

/** What a browser hears while nothing is recorded. */
export const NOT_RECORDED: LocationCheck = { on: false, noticed: false, wanted: false, everyMinutes: 0, keepDays: 0 };

/** POST /api/pulse/location/check. */
export async function checkLocation(userId: number, { signal, inFront }: z.infer<typeof checkSchema>, now = new Date()): Promise<LocationCheck> {
    const settings = await loadPulse();
    if (!recordsLocation(settings)) return NOT_RECORDED;
    const { everyMinutes, keepDays } = settings.location;
    const [calendar, state] = await Promise.all([calendarNow(now), prisma.locationState.findUnique({ where: { userId } })]);
    const openNow = isOpenAt(calendar, now);
    const noticed = Boolean(state?.noticeAt);
    if (openNow && replaces(state && { ...state, signal: LOCATION_SIGNALS.find((one) => one === state.signal) ?? null }, { signal, inFront }, now)) await writeState(userId, { signal, inFront, seenAt: now });
    const wanted = openNow && noticed && inFront && isWanted({ signal, inFront, noticed, openNow, lastAt: await lastPointAt(userId), pingedAt: state?.pingedAt ?? null, everyMinutes, now });
    return { on: true, noticed, wanted, everyMinutes, keepDays };
}

/** POST /api/pulse/location/noticed: the person read that their location is recorded, and went on. */
export async function acceptNotice(userId: number, now = new Date()): Promise<{ noticed: boolean }> {
    if (!recordsLocation(await loadPulse())) return { noticed: false };
    await writeState(userId, { noticeAt: now });
    return { noticed: true };
}

/** POST /api/pulse/location/place. */
export async function recordPlace(userId: number, { latitude, longitude, accuracy }: z.infer<typeof placeSchema>, now = new Date()): Promise<{ recorded: boolean }> {
    if (!recordsLocation(await loadPulse()) || !isOpenAt(await calendarNow(now), now)) return { recorded: false };
    const state = await prisma.locationState.findUnique({ where: { userId } });
    if (!state?.noticeAt) return { recorded: false };
    const asked = isPending(state.pingedAt, await lastPointAt(userId), now);
    await prisma.locationPoint.create({ data: { userId, at: now, latitude, longitude, accuracy: Math.ceil(accuracy), asked } });
    return { recorded: true };
}

/**
 * POST /api/pulse/location/people/:username/ping: asks for somebody's place now. Their open CRM hears of it at its next
 * check and answers; the screen reads the answer. While the CRM is closed the last known place is all there is.
 */
export async function ping(username: string, viewer: AuthUser, now = new Date()): Promise<LocationRow> {
    const settings = await loadPulse();
    const sight = assertLocates(viewer, username);
    if (sameName(username, viewer.username)) throw HttpError.badRequest('You can’t ping yourself.');
    if (!recordsLocation(settings)) throw HttpError.badRequest(NOT_LOCATED_MESSAGE);
    if (!isOpenAt(await calendarNow(now), now)) throw HttpError.badRequest('Locations are recorded in business hours only.');
    const [user] = await peopleOf(sight, username);
    if (!user) throw HttpError.notFound('This person is no longer active in the CRM.');
    // Written down first: nobody is asked without a trace of who asked.
    await notePing(viewer, user.person);
    await writeState(user.id, { pingedAt: now });
    return (await locationRows([user], now))[0];
}

const PURGE_BATCH = 2_000;

/** The nightly step: places past their time, whether they are still recorded or not. */
export async function deletePlacesBefore(at: Date): Promise<number> {
    let deleted = 0;
    for (;;) {
        const count = await prisma.$executeRaw`DELETE TOP (${PURGE_BATCH}) FROM [dbo].[LocationPoint] WHERE [at] < ${at}`;
        deleted += count;
        if (count < PURGE_BATCH) return deleted;
    }
}
