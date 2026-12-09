import { StatusCodes } from 'http-status-codes';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import type { TransactionClient } from '../../config/prisma.js';
import { prisma } from '../../config/prisma.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { addDays, zonedDayOf } from '../../utils/zonedTime.js';
import { insertSystemActivity, type SystemActivityFields } from '../activities/activity.system.js';
import { RELATED_LOADERS } from '../activities/activity.links.js';
import type { ActivityRelatedModule } from '../activities/activity.schedule.js';
import { loadActivityConfig, runActivityPostCommit, type ActivityCommitRow, type ActivityConfig } from '../activities/activity.service.js';
import { ownerVideoProvider, typeOffersVideo } from '../activities/activity.conference.js';
import { activityBusyBlock, busyActivityWhere, busyTimes } from '../calendar-sync/busy.service.js';
import { VIDEO_PROVIDER_LABELS, safeJoinUrl, videoUnavailableMessage, type CalendarVideoProvider } from '../calendar-sync/conference.rules.js';
import type { Interval } from '../calendar-sync/busy.intervals.js';
import { holidayService } from '../holidays/holiday.service.js';
import { loadCalendarSettings } from '../integrations/integration.settings.js';
import { deliverChannels } from '../notifications/notification.channels.js';
import { insertMissingNotifications, invalidateUnreadCounts, type NotificationInput } from '../notifications/notification.producer.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import {
    BOOKING_ACTOR,
    BOOKING_AUDIT_ROUTE,
    BOOKING_ERROR_CODES,
    BOOKING_NOTIFICATION_KIND,
    BOOKING_ORIGIN,
    BOOKING_SLOT_PAGE_DAYS,
    type BookingVideoProvider,
} from './bookingLink.constants.js';
import { buildIcs } from './bookingLink.ics.js';
import { findPublicLink, loadBookingSettings, type LinkConfig, type PublicLink } from './bookingLink.service.js';
import { chargeLink } from './bookingLink.rateLimit.js';
import { bookableDays, busyBlocks, clashes, computeSlots, daysRange, slotRuleProblem } from './bookingLink.slots.js';
import { signSlot, tokenHashOf, verifySlot } from './bookingLink.token.js';
import { bookBodySchema, slotsQuerySchema, type BookBody } from './bookingLink.validator.js';

/**
 * The public booking page (`/api/public/booking/:slug…`, no sign-in; bookingLink.public.routes.ts adds the rate limits).
 *
 * Every "this link can't be used" case answers the same 404 (no link, turned off, company switch off, owner inactive
 * or a shared login), so the API can't be used to find links or people. Only the link's own public fields and free
 * start times leave the server: never busy blocks, subjects, usernames, emails or the owner's calendar status.
 *
 * Slots (`slots`): the owner's busy times are read in fixed, Monday-aligned BOOKING_BUSY_BLOCK_DAYS blocks covering the
 * asked days (never the visitor's own window), so made-up `from` / `days` values hit the same few cache keys and can't
 * use up the link's provider-call budget (`booking:<linkId>`).
 *
 * Booking (`book`): the slot token must be one this server signed for this version of the link. A token that already
 * booked (its hash is on a BookingLinkBooking row of this link) answers that booking's confirmation when the email
 * matches, even after the token expired (a resubmit after a lost response), and 409 otherwise; this is checked before
 * expiry and before the busy check, which would otherwise find the visitor's own meeting. Then the hours, notice,
 * horizon and holidays are checked again; the company calendar is read again (outside the transaction, on its own budget `booking-book:<linkId>`, so slot
 * browsing can't block confirmations); then, inside
 * one transaction under a per-owner lock (D45: pre-read under the lock, never a caught unique error), the CRM
 * activities are read again through `tx`, the daily cap is counted again, the meeting activity is inserted through
 * the system write path, the booking row and the owner's `booking_created` notification are written. A unique
 * violation (the same token submitted twice at once) aborts the transaction; the booking is retried once from the
 * start and the retry finds the first one (same confirmation for the same visitor).
 *
 * Video meeting (the link's `videoMeeting`, P3-1): the page names it from the link and its type only ("Google Meet link:
 * sent by <owner>"), never from the owner's calendar status. A booking copies it onto the activity (`videoMeeting`, so the
 * push asks the owner's calendar for the link with the event) when the type still offers video and the owner's calendar
 * still creates that kind of link (one connection read, outside the transaction); otherwise the meeting is booked without
 * one and the activity's remarks say why. The confirmation shows the join URL only when it is already ready (in practice
 * a resubmit after the push ran), else that the organiser sends it; the page never polls for it.
 */

/** A booking as the confirmation needs it. */
interface StoredBooking {
    id: string;
    startAt: Date;
    endAt: Date;
    visitorEmail: string;
    activityId: string;
}

/** The booked activity's conference columns (what `activityVideo` reads). */
export interface ActivityVideo {
    conferenceProvider: string | null;
    conferenceState: string | null;
    conferenceJoinUrl: string | null;
    status: string;
    isDeleted: boolean;
}

/** What the public module calls, as an object so tests can replace parts (mock.method). */
export const bookingDeps = {
    findPublicLink,
    loadBookingSettings,
    busyTimes,
    loadActivityConfig,
    loadCalendarSettings,
    insertSystemActivity,
    runActivityPostCommit,
    chargeLink,
    /** The provider the owner's live company calendar creates video links for (null = not synced). One read per booking. */
    async ownerVideo(owner: string): Promise<CalendarVideoProvider | null> {
        return (await ownerVideoProvider(prisma as unknown as TransactionClient, owner)).video;
    },
    /** The booked activity's video meeting now (a resubmitted confirmation shows a link that became ready meanwhile). */
    async activityVideo(activityId: string): Promise<ActivityVideo | null> {
        return prisma.activity.findUnique({
            where: { id: activityId },
            select: { conferenceProvider: true, conferenceState: true, conferenceJoinUrl: true, status: true, isDeleted: true },
        });
    },
    /** The booking of this link that used token hash `tokenHash`, if any (a resubmit). */
    async bookingByToken(linkId: string, tokenHash: string): Promise<StoredBooking | null> {
        const row = await prisma.bookingLinkBooking.findUnique({
            where: { tokenHash },
            select: { id: true, startAt: true, endAt: true, visitorEmail: true, bookingLinkId: true, activityId: true },
        });
        return row && row.bookingLinkId === linkId ? { id: row.id, startAt: row.startAt, endAt: row.endAt, visitorEmail: row.visitorEmail, activityId: row.activityId } : null;
    },
    /** Active holidays `[from, to]` (inclusive days), cached 10 minutes. */
    async holidays(from: string, to: string): Promise<Set<string>> {
        const days = await cacheService.getOrSet(`cache:booking-holidays:${from}:${to}`, 600, async () =>
            (await holidayService.calendar(from, to)).map((h) => h.holidayDate),
        );
        return new Set(days);
    },
    /** Bookings of the link per business day in `[from, to)` whose activity is still planned (for maxPerDay). */
    async bookedPerDay(db: TransactionClient | typeof prisma, linkId: string, range: Interval, tz: string): Promise<Map<string, number>> {
        const rows = await db.bookingLinkBooking.findMany({
            where: { bookingLinkId: linkId, startAt: { gte: new Date(range.start), lt: new Date(range.end) } },
            select: { activityId: true, startAt: true },
            take: 2000,
        });
        if (rows.length === 0) return new Map();
        const live = await db.activity.findMany({
            where: { id: { in: rows.map((r) => r.activityId) }, isDeleted: false, status: { not: 'Cancelled' } },
            select: { id: true },
        });
        const liveIds = new Set(live.map((a) => a.id));
        const out = new Map<string, number>();
        for (const row of rows) {
            if (!liveIds.has(row.activityId)) continue;
            const day = zonedDayOf(row.startAt, tz);
            out.set(day, (out.get(day) ?? 0) + 1);
        }
        return out;
    },
    async afterCommit(rows: ActivityCommitRow[], owner: string, notifications: NotificationInput[]): Promise<void> {
        await bookingDeps.runActivityPostCommit(rows, BOOKING_ACTOR, { notify: false });
        await cacheService.invalidateEntityCaches('activities');
        await invalidateUnreadCounts([owner, ...notifications.map((n) => n.username)]);
        await deliverChannels(notifications);
    },
    now: () => new Date(),
};

const notFound = () => HttpError.notFound('This booking page doesn’t exist or is no longer available.');

const slotUnavailable = (message = 'That time is no longer available. Please pick another time.') =>
    new HttpError(message, StatusCodes.CONFLICT, { code: BOOKING_ERROR_CODES.slotUnavailable });

const calendarUnavailable = () =>
    new HttpError("Times can't be shown right now. Please try again in a few minutes.", StatusCodes.SERVICE_UNAVAILABLE, {
        code: BOOKING_ERROR_CODES.calendarUnavailable,
    });

/** The live link of `slug` with the company switch on, else the one 404. */
async function liveLink(slug: string): Promise<PublicLink> {
    const settings = await bookingDeps.loadBookingSettings();
    if (!settings.enabled) throw notFound();
    const found = await bookingDeps.findPublicLink(slug);
    if (!found) throw notFound();
    return found;
}

const ownerAsRequester = (link: LinkConfig): AuthUser => ({ id: 0, username: link.ownerUsername, role: '' });

/**
 * The owner's busy blocks in `[from, to)` (CRM activities + company calendar, any kind). Throws 503
 * CALENDAR_UNAVAILABLE when the company calendar part couldn't be read (`error` / `unavailable`): offering or booking
 * a time the CRM can't check against Google / Outlook would double-book. `not_connected` = CRM only. An owner that
 * busy times no longer knows (inactive since the link was cached) is the 404.
 */
async function ownerBusy(link: LinkConfig, range: Interval, now: Date, budget: 'slots' | 'book'): Promise<Interval[]> {
    const answer = await bookingDeps.busyTimes(
        { users: [link.ownerUsername], from: new Date(range.start).toISOString(), to: new Date(range.end).toISOString(), exclude: undefined },
        ownerAsRequester(link),
        now,
        { budgetKey: budget === 'slots' ? `booking:${link.id}` : `booking-book:${link.id}` },
    );
    const person = answer.people[0];
    if (!person || person.status === 'unknown') throw notFound();
    if (person.status === 'error' || person.status === 'unavailable') {
        logger.info({ linkId: link.id, status: person.status }, 'Booking page: owner calendar unreadable; no times offered');
        throw calendarUnavailable();
    }
    return person.busy.map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
}

// ── View ─────────────────────────────────────────────────────────────────────

export interface PublicLinkDto {
    slug: string;
    title: string;
    ownerName: string;
    /** The activity type (e.g. Meeting, Call, Demo / Presentation). */
    typeLabel: string;
    durations: number[];
    defaultDuration: number;
    location: string;
    /**
     * The video meeting booked meetings get (from the link and its type's settings only: never the owner's calendar
     * status). The page says the link is sent by the owner; null = none.
     */
    videoMeeting: { provider: BookingVideoProvider; label: string } | null;
    note: string;
    askPhone: boolean;
    askCompany: boolean;
    timeZone: string;
    /** First and last business day a visitor may book (YYYY-MM-DD). */
    firstDay: string;
    lastDay: string;
}

// ── Slots ────────────────────────────────────────────────────────────────────

export interface PublicSlotsDto {
    timeZone: string;
    duration: number;
    days: { date: string; slots: { start: string; token: string }[] }[];
    firstDay: string;
    lastDay: string;
    /** The `from` of the previous / next page, null at the ends. */
    prevFrom: string | null;
    nextFrom: string | null;
}

// ── Book ─────────────────────────────────────────────────────────────────────

export interface BookingConfirmationDto {
    booking: {
        id: string;
        title: string;
        typeLabel: string;
        ownerName: string;
        start: string;
        end: string;
        durationMinutes: number;
        timeZone: string;
        location: string;
    };
    /**
     * The meeting's video link: `joinUrl` only when the owner's calendar had already made it when this confirmation
     * was built (in practice a resubmit after the push ran); otherwise null and the page says the organiser sends it.
     * The public page never polls for it. Null = the meeting has no video meeting.
     */
    video: { provider: BookingVideoProvider; label: string; joinUrl: string | null } | null;
    /** The meeting as an iCalendar file (text), for "Add to my calendar". */
    ics: string;
}

/** Who asked (for the audit origin and logs). */
export interface RequestMeta {
    requestId?: string;
    ipAddress?: string;
    userAgent?: string;
}

const MINUTE = 60_000;

type ConfirmationVideo = BookingConfirmationDto['video'];

/** "Google Meet link: sent by Asha Rao" (page, .ics) or the link itself once it is ready. */
export function videoLine(video: NonNullable<ConfirmationVideo>, ownerName: string): string {
    return video.joinUrl ? `${video.label}: ${video.joinUrl}` : `${video.label} link: sent by ${ownerName}`;
}

/**
 * The confirmation's video part from the booked activity's conference columns: none when the activity has no Meet /
 * Teams meeting (or is deleted / cancelled), the join URL only when the link is ready and passes the allow-list again.
 */
export function confirmationVideo(row: ActivityVideo | null): ConfirmationVideo {
    if (!row || row.isDeleted || row.status === 'Cancelled') return null;
    const provider = row.conferenceProvider;
    if (provider !== 'meet' && provider !== 'teams') return null;
    const joinUrl = row.conferenceState === 'ready' ? safeJoinUrl(row.conferenceJoinUrl, provider) : null;
    return { provider, label: VIDEO_PROVIDER_LABELS[provider], joinUrl };
}

function confirmation(
    link: LinkConfig,
    ownerName: string,
    booking: { id: string; startAt: Date; endAt: Date },
    now: Date,
    typeLabel: string,
    video: ConfirmationVideo,
): BookingConfirmationDto {
    const minutes = Math.round((booking.endAt.getTime() - booking.startAt.getTime()) / MINUTE);
    const description = [link.note, video ? videoLine(video, ownerName) : null].filter(Boolean).join('\n\n');
    return {
        booking: {
            id: booking.id,
            title: link.title,
            typeLabel,
            ownerName,
            start: booking.startAt.toISOString(),
            end: booking.endAt.toISOString(),
            durationMinutes: minutes,
            timeZone: ENV.BUSINESS_TIMEZONE,
            location: link.location ?? '',
        },
        video,
        ics: buildIcs({
            uid: `booking-${booking.id}@nandini-crm`,
            start: booking.startAt,
            end: booking.endAt,
            summary: `${link.title} with ${ownerName}`,
            location: link.location,
            description: description || null,
            url: video?.joinUrl ?? null,
            stamp: now,
        }),
    };
}

/** The activity's remarks: where it came from and what the visitor told us (never sent to calendars, D15). */
export function bookingRemarks(link: Pick<LinkConfig, 'title' | 'slug'>, body: Pick<BookBody, 'phone' | 'company' | 'message'>, videoNote: string | null = null): string {
    const lines = [`Booked online through "${link.title}" (/book/${link.slug}).`];
    if (videoNote) lines.push(videoNote);
    if (body.phone) lines.push(`Phone: ${body.phone}`);
    if (body.company) lines.push(`Company: ${body.company}`);
    if (body.message) lines.push(`Message: ${body.message}`);
    const text = lines.join('\n');
    return text.length > 2000 ? `${text.slice(0, 1999)}…` : text;
}

/** "Mon, 30 Nov 2026, 10:30 am" in the business time zone (notification text). */
function whenText(start: Date): string {
    return new Intl.DateTimeFormat('en-IN', { timeZone: ENV.BUSINESS_TIMEZONE, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(start);
}

/** The Followup Type's display label (admins can rename a label; the stored value stays). */
export const typeLabelOf = (config: ActivityConfig | null, value: string): string =>
    config?.followupTypes?.options.find((o) => o.value === value)?.label?.trim() || value;

const awayTypesOf = (config: ActivityConfig) => new Set((config.followupTypes?.options ?? []).filter((o) => o.meta?.icon === 'visit').map((o) => o.value));

/**
 * The video meeting a booking gives its activity: the link's choice when its type still offers video and the owner's
 * company calendar still creates that kind of link; otherwise none, with a line for the activity's remarks saying why
 * (the owner sees it; the visitor's confirmation simply has no video part). Pure.
 */
export function bookingVideo(
    link: Pick<LinkConfig, 'videoMeeting' | 'followupType'>,
    config: ActivityConfig | null,
    ownerVideo: CalendarVideoProvider | null,
): { videoMeeting: BookingVideoProvider | null; note: string | null } {
    const wanted = link.videoMeeting;
    if (!wanted) return { videoMeeting: null, note: null };
    const label = VIDEO_PROVIDER_LABELS[wanted];
    if (!typeOffersVideo(link.followupType, config)) {
        return { videoMeeting: null, note: `No ${label} link was requested: ${typeLabelOf(config, link.followupType)} doesn't offer video meetings any more.` };
    }
    if (ownerVideo !== wanted) return { videoMeeting: null, note: `No ${label} link was requested: ${videoUnavailableMessage(wanted, ownerVideo)}` };
    return { videoMeeting: wanted, note: null };
}

interface Attempt {
    link: LinkConfig;
    ownerName: string;
    body: BookBody;
    start: Date;
    end: Date;
    tokenHash: string;
    config: ActivityConfig;
    followUpActivities: boolean;
    video: { videoMeeting: BookingVideoProvider | null; note: string | null };
    now: Date;
}

type BookingRef = { id: string; startAt: Date; endAt: Date; activityId: string };
type AttemptResult = { kind: 'created'; booking: BookingRef; rows: ActivityCommitRow[]; notifications: NotificationInput[] } | { kind: 'existing'; booking: BookingRef };

/** One try of the booking transaction (see the module comment). */
async function bookOnce(a: Attempt): Promise<AttemptResult> {
    const { link, body, start, end, now } = a;
    const tz = ENV.BUSINESS_TIMEZONE;
    return runInTransaction(async (tx) => {
        await acquireLocks(tx, [`booking:owner:${link.ownerUsername.trim().toLowerCase()}`]);

        // The same token again, racing the first (two requests in flight at once): one booking.
        const used = await tx.bookingLinkBooking.findUnique({
            where: { tokenHash: a.tokenHash },
            select: { id: true, startAt: true, endAt: true, visitorEmail: true, activityId: true },
        });
        if (used) {
            if (used.visitorEmail.toLowerCase() === body.email.toLowerCase()) return { kind: 'existing', booking: used };
            throw slotUnavailable();
        }

        // CRM activities again, through the transaction (the same rules as busy times).
        const from = new Date(start.getTime() - link.rules.bufferBeforeMinutes * MINUTE);
        const to = new Date(end.getTime() + link.rules.bufferAfterMinutes * MINUTE);
        const rows = await tx.activity.findMany({
            where: busyActivityWhere([link.ownerUsername], from, to, a.followUpActivities),
            select: { id: true, followupType: true, startAt: true, endAt: true, allDay: true },
            take: 50,
        });
        const awayTypes = awayTypesOf(a.config);
        const crmBusy = rows.map((row) => activityBusyBlock(row, awayTypes)).filter((b): b is NonNullable<typeof b> => b !== null);
        if (clashes(start.getTime(), end.getTime(), link.rules, crmBusy)) throw slotUnavailable('That time was just taken. Please pick another time.');

        if (link.rules.maxPerDay !== null) {
            const day = zonedDayOf(start, tz);
            const perDay = await bookingDeps.bookedPerDay(tx, link.id, daysRange(day, day, tz), tz);
            if ((perDay.get(day) ?? 0) >= link.rules.maxPerDay) {
                throw new HttpError('That day is fully booked. Please pick another day.', StatusCodes.CONFLICT, { code: BOOKING_ERROR_CODES.dayFull });
            }
        }

        // The link's related record, unless it was deleted since (the booking still goes through, unlinked).
        let related: { module: ActivityRelatedModule; id: string } | null = null;
        if (link.relatedModule && link.relatedId) {
            const found = await RELATED_LOADERS[link.relatedModule].find(tx, link.relatedId);
            if (found && !found.isDeleted) related = { module: link.relatedModule, id: link.relatedId };
        }

        // A Contact with exactly this email (one live contact only) is linked; nothing is created.
        let contactId: string | null = null;
        let contactName: string | null = null;
        if (!related) {
            const emails = await tx.entityEmail.findMany({
                where: { email: body.email, contactId: { not: null }, contact: { isDeleted: false } },
                select: { contactId: true, contact: { select: { name: true } } },
                take: 5,
            });
            const ids = [...new Set(emails.map((e) => e.contactId).filter((id): id is string => Boolean(id)))];
            if (ids.length === 1) {
                contactId = ids[0];
                contactName = emails.find((e) => e.contactId === contactId)?.contact?.name ?? null;
            }
        }

        const fields: SystemActivityFields = {
            followupType: link.followupType,
            subject: `${link.title} with ${body.name}`.slice(0, 200),
            assignedTo: link.ownerUsername,
            startAt: start.toISOString(),
            endAt: end.toISOString(),
            allDay: false,
            location: link.location,
            // Video meeting (P3-1): requested with the event the push creates in the owner's calendar.
            videoMeeting: a.video.videoMeeting,
            reminder: link.reminder,
            remarks: bookingRemarks(link, body, a.video.note),
            relatedModule: related?.module ?? null,
            relatedId: related?.id ?? null,
            contactId,
            contact: contactName,
            attendees: [{ kind: 'email', email: body.email, name: body.name }],
        };
        const row = await bookingDeps.insertSystemActivity(tx, fields, BOOKING_ACTOR, now, {
            activityConfig: a.config,
            createdBy: link.ownerUsername,
            rowData: { origin: BOOKING_ORIGIN },
            notify: false,
        });

        const booking = await tx.bookingLinkBooking.create({
            data: {
                bookingLinkId: link.id,
                activityId: row.after.id,
                ownerUsername: link.ownerUsername,
                startAt: start,
                endAt: end,
                visitorName: body.name,
                visitorEmail: body.email,
                visitorPhone: body.phone ?? null,
                visitorCompany: body.company ?? null,
                contactId,
                tokenHash: a.tokenHash,
            },
            select: { id: true, startAt: true, endAt: true, activityId: true },
        });

        const notifications = await insertMissingNotifications(
            tx,
            [
                {
                    username: link.ownerUsername,
                    kind: BOOKING_NOTIFICATION_KIND,
                    title: `New booking: ${body.name}`,
                    body: `${link.title} · ${whenText(start)}${body.company ? ` · ${body.company}` : ''}`,
                    entityModule: 'activities',
                    entityId: row.after.id,
                    dueAt: start,
                    actor: BOOKING_ACTOR,
                    dedupeKey: `${BOOKING_NOTIFICATION_KIND}:${booking.id}`,
                },
            ],
            now,
        );
        return { kind: 'created', booking, rows: [row], notifications };
    });
}

/** The confirmation's video part of a stored booking's activity (a read failure shows none rather than failing). */
async function videoOfActivity(activityId: string): Promise<ConfirmationVideo> {
    return confirmationVideo(await bookingDeps.activityVideo(activityId).catch(() => null));
}

export const bookingPublicService = {
    async view(slug: string): Promise<PublicLinkDto> {
        const { link, ownerName } = await liveLink(slug);
        const days = bookableDays(link.rules, bookingDeps.now(), ENV.BUSINESS_TIMEZONE);
        // From the cached form configuration; a failure just shows the stored value.
        const config = await bookingDeps.loadActivityConfig().catch(() => null);
        return {
            slug: link.slug,
            title: link.title,
            ownerName,
            typeLabel: typeLabelOf(config, link.followupType),
            durations: link.durations,
            defaultDuration: link.durations[0],
            location: link.location ?? '',
            videoMeeting:
                link.videoMeeting && (config === null || typeOffersVideo(link.followupType, config))
                    ? { provider: link.videoMeeting, label: VIDEO_PROVIDER_LABELS[link.videoMeeting] }
                    : null,
            note: link.note ?? '',
            askPhone: link.askPhone,
            askCompany: link.askCompany,
            timeZone: ENV.BUSINESS_TIMEZONE,
            firstDay: days.first,
            lastDay: days.last,
        };
    },

    async slots(slug: string, rawQuery: unknown): Promise<PublicSlotsDto> {
        const query = slotsQuerySchema.parse(rawQuery ?? {});
        const { link } = await liveLink(slug);
        const now = bookingDeps.now();
        const tz = ENV.BUSINESS_TIMEZONE;
        const duration = query.duration ?? link.durations[0];
        if (!link.durations.includes(duration)) {
            throw new HttpError('Pick one of the offered durations.', StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors: [{ message: 'Pick one of the offered durations.', path: ['duration'] }] });
        }
        const bounds = bookableDays(link.rules, now, tz);
        const fromDay = !query.from || query.from < bounds.first ? bounds.first : query.from > bounds.last ? bounds.last : query.from;
        const lastAsked = addDays(fromDay, query.days - 1);
        const lastDay = lastAsked > bounds.last ? bounds.last : lastAsked;
        const range = daysRange(fromDay, lastDay, tz);
        // Counted per link only now: a live link and a valid query (junk only uses up its own IP's quota).
        await bookingDeps.chargeLink('slots', link.id);
        // Busy times in fixed blocks (BOOKING_BUSY_BLOCK_DAYS), never the asked window itself.
        const blockReads = busyBlocks(fromDay, lastDay).map((b) => ownerBusy(link, daysRange(b.first, b.last, tz), now, 'slots'));
        const [busyParts, holidays, bookedPerDay] = await Promise.all([
            Promise.all(blockReads),
            bookingDeps.holidays(fromDay, lastDay),
            link.rules.maxPerDay !== null ? bookingDeps.bookedPerDay(prisma, link.id, range, tz) : Promise.resolve(new Map<string, number>()),
        ]);
        const busy = busyParts.flat();
        const days = computeSlots({ rules: link.rules, durationMinutes: duration, fromDay, days: query.days, now, tz, busy, holidays, bookedPerDay });
        const version = { id: link.id, updatedAt: link.updatedAt };
        const prev = addDays(fromDay, -query.days);
        return {
            timeZone: tz,
            duration,
            days: days.map((d) => ({ date: d.day, slots: d.starts.map((start) => ({ start: start.toISOString(), token: signSlot(version, { start, durationMinutes: duration }, now) })) })),
            firstDay: bounds.first,
            lastDay: bounds.last,
            prevFrom: fromDay > bounds.first ? (prev < bounds.first ? bounds.first : prev) : null,
            nextFrom: lastDay < bounds.last ? addDays(lastDay, 1) : null,
        };
    },

    async book(slug: string, rawBody: unknown, meta: RequestMeta = {}): Promise<BookingConfirmationDto> {
        const body = bookBodySchema.parse(rawBody ?? {});
        const { link, ownerName } = await liveLink(slug);
        // Honeypot: a field people never see. Refused without detail (after the 404 check, so it says nothing more).
        if (body.website && body.website.trim()) {
            logger.info({ linkId: link.id }, 'Booking page: honeypot filled; refused');
            throw new HttpError('Your booking could not be completed. Please try again.', StatusCodes.BAD_REQUEST, { code: BOOKING_ERROR_CODES.rejected });
        }
        const now = bookingDeps.now();
        const tz = ENV.BUSINESS_TIMEZONE;
        const verified = verifySlot({ id: link.id, updatedAt: link.updatedAt }, body.token, now);
        if (!verified.ok && verified.problem !== 'expired') throw slotUnavailable();
        const tokenHash = tokenHashOf(body.token);

        // A token that already booked (a resubmit after a lost response, a second click): the same confirmation for the
        // same visitor, before expiry and the busy check (which would find the visitor's own new meeting).
        const used = await bookingDeps.bookingByToken(link.id, tokenHash);
        if (used) {
            if (used.visitorEmail.toLowerCase() !== body.email.toLowerCase()) throw slotUnavailable();
            const [config, video] = await Promise.all([bookingDeps.loadActivityConfig().catch(() => null), videoOfActivity(used.activityId)]);
            return confirmation(link, ownerName, used, now, typeLabelOf(config, link.followupType), video);
        }
        if (!verified.ok) throw slotUnavailable('Those times were shown a while ago. Please pick a time again.');
        // Counted per link only now: a valid, unused token this server signed (junk only uses up its own IP's quota).
        await bookingDeps.chargeLink('book', link.id);
        const { start, durationMinutes } = verified.claim;
        if (!link.durations.includes(durationMinutes)) throw slotUnavailable();
        const day = zonedDayOf(start, tz);
        if (slotRuleProblem(link.rules, start, durationMinutes, now, tz, await bookingDeps.holidays(day, day))) throw slotUnavailable();
        const end = new Date(start.getTime() + durationMinutes * MINUTE);

        // The company calendar again (network: outside the transaction). The CRM part is re-read inside it.
        const busy = await ownerBusy(link, { start: start.getTime() - link.rules.bufferBeforeMinutes * MINUTE, end: end.getTime() + link.rules.bufferAfterMinutes * MINUTE }, now, 'book');
        if (clashes(start.getTime(), end.getTime(), link.rules, busy)) throw slotUnavailable('That time was just taken. Please pick another time.');

        const [config, calendarSettings, ownerVideo] = await Promise.all([
            bookingDeps.loadActivityConfig(),
            bookingDeps.loadCalendarSettings(),
            link.videoMeeting ? bookingDeps.ownerVideo(link.ownerUsername) : Promise.resolve(null),
        ]);
        const video = bookingVideo(link, config, ownerVideo);
        const attempt: Attempt = { link, ownerName, body, start, end, tokenHash, config, followUpActivities: calendarSettings.followUpActivities, video, now };

        // Audit entries carry where this came from: the public page, the visitor's IP and browser.
        const result = await runWithAuditOrigin(
            { source: 'API', requestId: meta.requestId, route: BOOKING_AUDIT_ROUTE, httpMethod: 'POST', ipAddress: meta.ipAddress, userAgent: meta.userAgent },
            async () => {
                try {
                    return await bookOnce(attempt);
                } catch (err) {
                    // D45: a unique violation aborted the transaction; one retry from the start finds the winner's row.
                    if (!isUniqueViolation(err)) throw err;
                    logger.info({ linkId: link.id }, 'Booking: the same slot token raced; retrying once');
                    return bookOnce(attempt);
                }
            },
        );
        if (result.kind === 'created') {
            await bookingDeps.afterCommit(result.rows, link.ownerUsername, result.notifications).catch((err: Error) => logger.warn({ err: err.message, linkId: link.id }, 'Booking: post-commit steps failed'));
        }
        // A new booking's link is only requested now (the push makes it after this answer): the page says the
        // organiser sends it. A raced resubmit reads what the first request's activity has.
        const confirmationVideoPart: ConfirmationVideo =
            result.kind === 'created'
                ? video.videoMeeting
                    ? { provider: video.videoMeeting, label: VIDEO_PROVIDER_LABELS[video.videoMeeting], joinUrl: null }
                    : null
                : await videoOfActivity(result.booking.activityId);
        return confirmation(link, ownerName, result.booking, now, typeLabelOf(config, link.followupType), confirmationVideoPart);
    },
};
