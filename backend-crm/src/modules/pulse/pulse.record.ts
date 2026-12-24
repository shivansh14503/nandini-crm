import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { fromDateOnly } from '../../utils/mappers.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { isOpenAt, type BusinessCalendar } from '../business-hours/businessTime.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { mayRecord } from './pulse.notice.js';
import { placeOf } from './pulse.places.js';
import { loadPulse, type PulseSettings } from './pulse.setting.js';
import { applyBeat, type Beat, type Span, type SpanState } from './pulse.spans.js';

/**
 * Records what a signed-in person has open (Pulse, CRM-686). The web app (frontend components/pulse/PulseTracker) sends a
 * beat each minute; the server alone says when it is, so a computer with a wrong clock can't bend its own times.
 */

export const beatSchema = z.object({
    /** The screen's path. */
    page: z.string().trim().min(1).max(2000),
    /** The record open in a drawer on top of the page. */
    record: z.object({ module: z.string().trim().min(1).max(40), id: z.string().trim().min(1).max(64) }).nullish(),
    /** Since the last click, typing or scrolling. */
    idleSeconds: z
        .number()
        .min(0)
        .max(7 * 24 * 3600),
});

export interface BeatDto {
    /** False: the web app stops sending beats until GET /api/pulse/me says otherwise. */
    recording: boolean;
}

/** The business calendar changes rarely and every open tab asks for it each minute. */
const CALENDAR_MS = 5 * 60_000;
let calendar: { value: Promise<BusinessCalendar>; until: number; day: string } | null = null;

export function calendarNow(now: Date): Promise<BusinessCalendar> {
    const day = zonedDayOf(now, ENV.BUSINESS_TIMEZONE);
    if (!calendar || calendar.day !== day || calendar.until <= now.getTime()) {
        const value = businessCalendar(now);
        const entry = { value, until: now.getTime() + CALENDAR_MS, day };
        calendar = entry;
        value.catch(() => {
            if (calendar === entry) calendar = null;
        });
    }
    return calendar.value;
}

/** Whether the person's activity is recorded at all now: Pulse is on, and they accepted the notice. */
export const isRecorded = async (userId: number, settings: PulseSettings): Promise<boolean> => settings.enabled && mayRecord(userId, settings.notice);

async function write(tx: TransactionClient, userId: number, beat: Beat, idleAfterMinutes: number): Promise<void> {
    const day = fromDateOnly(zonedDayOf(beat.at, ENV.BUSINESS_TIMEZONE));
    // Two tabs, or a tab and its page change, may send at the same moment.
    await acquireLocks(tx, [`pulse:${userId}`]);
    const row = await tx.pulseSpan.findFirst({ where: { userId, day }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] });
    // The one that waited for the other is a moment older than what is stored by now.
    if (row && row.endedAt > beat.at) return;
    const last: Span | null = row && { ...row, state: row.state as SpanState };
    const result = applyBeat(last, beat, idleAfterMinutes);
    if (row && result.last) await tx.pulseSpan.update({ where: { id: row.id }, data: result.last });
    if (result.next) await tx.pulseSpan.create({ data: { userId, day, ...result.next } });
}

/** POST /api/pulse/beat. */
export async function recordBeat(userId: number, body: z.infer<typeof beatSchema>, now = new Date()): Promise<BeatDto> {
    const settings = await loadPulse();
    if (!(await isRecorded(userId, settings))) return { recording: false };
    if (settings.record.businessHoursOnly && !isOpenAt(await calendarNow(now), now)) return { recording: true };
    const beat: Beat = { ...placeOf(body.page, body.record, settings.record.pages), at: now, idleSeconds: body.idleSeconds };
    await runInTransaction((tx) => write(tx, userId, beat, settings.record.idleAfterMinutes));
    return { recording: true };
}

/** The stretches of `userIds` on `days`, in order. */
export async function spansOf(userIds: readonly number[], from: string, to = from): Promise<(Span & { userId: number; day: string })[]> {
    if (userIds.length === 0) return [];
    const rows = await prisma.pulseSpan.findMany({
        where: { userId: { in: [...userIds] }, day: { gte: fromDateOnly(from), lte: fromDateOnly(to) } },
        orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({ ...row, state: row.state as SpanState, day: row.day.toISOString().slice(0, 10) }));
}
