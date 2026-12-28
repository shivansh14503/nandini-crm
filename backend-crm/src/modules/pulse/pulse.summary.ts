import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { isMailConfigured, queueMail } from '../../services/mail.service.js';
import { fromDateOnly } from '../../utils/mappers.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import { isBusinessDay, type BusinessCalendar } from '../business-hours/businessTime.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import type { DisplayFormats } from '../company-formats/core/displayFormats.js';
import { clockAt, type Clock } from '../dashboards/screens/screen.context.js';
import { formatDay, formatDayLong } from '../notifications/notification.format.js';
import { crmUrl } from '../notifications/morningSummary.links.js';
import { isOutOfOfficeToday } from '../preferences/preferences.dto.js';
import { ensureFresh, reportsOf } from '../roles/roleRegistry.js';
import { sees, sightOf } from './pulse.access.js';
import { goalsTogether, noGoals } from './pulse.goals.js';
import { byNeed, calendarBack, nowRows, SLIPPING_DAYS } from './pulse.now.js';
import { peopleOf } from './pulse.people.js';
import { loadPulse, type PulseSettings } from './pulse.setting.js';
import { renderDailySummary } from './pulse.summary.render.js';
import { factsOf, workFigures } from './pulse.team.js';
import type { PulseGoals, PulseNowRow, PulseWork } from './pulse.types.js';

/**
 * The daily summary (Pulse, CRM-691): one email to each manager at the end of a working day about the people who report to
 * them: who needs attention, what is late and what got done. The mail worker asks every minute whether it is time, so a
 * new time counts at once and a worker that was down makes it up the same day. One email per manager and day (EmailLog).
 */

export const DAILY_SUMMARY_KIND = 'pulse_summary';
const dailySummaryKey = (day: string, username: string) => `${DAILY_SUMMARY_KIND}:${day}:${username.trim().toLowerCase()}`;
/** How often a day's summaries are tried when some can't be made. */
const TRIES = 3;
/** Days before today the working days and holidays are read for. */
const CALENDAR_DAYS = 30;

// ── What it says ─────────────────────────────────────────────────────────────

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** `5h 12m`, `40m`; a dash for less than a minute. */
const lengthText = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60);
    return minutes === 0 ? '–' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

const doneText = ({ total, done }: Pick<PulseNowRow['due'], 'total' | 'done'>): string => (total ? `${done} of ${total}` : '–');

/** What was logged, and what of a goal: `6 of 10 calls · 3 emails`. */
const countsText = ({ followUps, calls, meetings, emails }: PulseWork, goals: PulseGoals | null): string =>
    ([['followUps', followUps, 'follow-up'], ['calls', calls ?? 0, 'call'], ['meetings', meetings ?? 0, 'meeting'], [null, emails, 'email']] as const)
        .flatMap(([key, count, one]) => {
            const goal = goals?.goals.find((own) => own.key === key);
            return goal ? [`${goal.done} of ${plural(goal.target, one)}`] : count > 0 ? [plural(count, one)] : [];
        })
        .join(' · ');

/** Why somebody needs attention at the end of the day. Being idle just now is no reason any more. */
function reasonsOf({ flags, due, onTime }: PulseNowRow): string[] {
    return [
        ...(flags.includes('missing') ? ['not signed in today'] : []),
        ...(flags.includes('late') ? [`${due.late} late`] : []),
        ...(flags.includes('slipping') ? [`${onTime}% on time in the last ${SLIPPING_DAYS} working days`] : []),
    ];
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface DailySummaryLine {
    name: string;
    /** Their day in Pulse; null for everybody together. */
    href: string | null;
    detail: string;
    done: string;
    active: string;
}

export interface DailySummary {
    subject: string;
    dayLabel: string;
    headline: string;
    pulseUrl: string;
    attention: Pick<DailySummaryLine, 'name' | 'href' | 'detail'>[];
    people: DailySummaryLine[];
    /** Null for one person. */
    together: DailySummaryLine | null;
}

export interface DailySummaryInput {
    day: string;
    /** By name. */
    people: readonly { row: PulseNowRow; work: PulseWork }[];
    together: PulseWork;
    appUrl: string;
    formats: DisplayFormats;
}

/** What the email says. Pure. */
export function dailySummary({ day, people, together, appUrl, formats }: DailySummaryInput): DailySummary {
    const hrefOf = ({ person }: PulseNowRow) => crmUrl(appUrl, `/pulse?person=${encodeURIComponent(person.username)}&date=${day}`);
    const attention = people
        .map(({ row }) => row)
        .sort(byNeed)
        .flatMap((row) => {
            const reasons = reasonsOf(row);
            return reasons.length ? [{ name: row.person.name, href: hrefOf(row), detail: sentence(reasons.join(', ')) }] : [];
        });
    const due = people.reduce((sum, { row }) => ({ total: sum.total + row.due.total, done: sum.done + row.due.done, late: sum.late + row.due.late }), { total: 0, done: 0, late: 0 });
    const headline = [
        ...(attention.length ? [`${attention.length} ${attention.length === 1 ? 'needs' : 'need'} attention`] : []),
        due.total ? `${doneText(due)} done` : 'nothing was due',
        ...(due.late ? [`${due.late} late`] : []),
    ].join(' · ');
    const nothing = (row: PulseNowRow) => (row.state === 'leave' ? 'On leave' : row.activeSeconds > 0 ? 'Nothing logged' : 'No activity');
    return {
        subject: `Your team’s day, ${formatDay(day, formats)}: ${headline}`,
        dayLabel: formatDayLong(day, formats),
        headline: sentence(headline),
        pulseUrl: crmUrl(appUrl, '/pulse'),
        attention,
        people: people.map(({ row, work }) => ({ name: row.person.name, href: hrefOf(row), detail: countsText(work, row.goals) || nothing(row), done: doneText(row.due), active: lengthText(work.activeSeconds) })),
        together: people.length > 1 ? { name: 'Together', href: null, detail: countsText(together, goalsTogether(people.map(({ row }) => row.goals))) || 'Nothing logged', done: doneText(due), active: together.activeSeconds ? `${lengthText(together.activeSeconds)} each` : '–' } : null,
    };
}

// ── When it goes out ─────────────────────────────────────────────────────────

/** Whether a day's summaries are to go out by now (`HH:mm`). Pure. */
export const summaryDue = ({ enabled, summary }: Pick<PulseSettings, 'enabled' | 'summary'>, time: string): boolean => enabled && summary.enabled && time >= summary.time;

/** The managers who get a summary on `day` and haven't got it yet: those who may see their people, aren't away and have an email address. */
async function managersWaiting(day: string) {
    await ensureFresh();
    const [users, sent] = await Promise.all([
        prisma.user.findMany({
            where: { isActive: true, isGroupUser: false, onLeave: false, email: { not: null } },
            select: { id: true, username: true, role: true, email: true, preference: { select: { outOfOfficeFrom: true, outOfOfficeTo: true } } },
            orderBy: { username: 'asc' },
        }),
        prisma.emailLog.findMany({ where: { dedupeKey: { startsWith: dailySummaryKey(day, '') } }, select: { dedupeKey: true } }),
    ]);
    const have = new Set(sent.map((row) => row.dedupeKey));
    return users.filter(
        (user) =>
            Boolean(user.email?.trim()) &&
            reportsOf(user.username).length > 0 &&
            sightOf(user).kind !== 'nobody' &&
            !isOutOfOfficeToday(user.preference, day) &&
            !have.has(dailySummaryKey(day, user.username)),
    );
}

/** The summary of the people below `manager` they may see; null when nobody there is active any more. */
export async function dailySummaryFor(manager: { id: number; username: string; role: string }, settings: PulseSettings, clock: Clock, calendar: BusinessCalendar): Promise<DailySummary | null> {
    const sight = sightOf(manager);
    const users = await peopleOf({ kind: 'people', usernames: reportsOf(manager.username).filter((name) => sees(sight, name)) });
    if (!users.length) return null;
    const { day } = clock;
    const [rows, counts, formats] = await Promise.all([
        nowRows(users, manager, settings, clock, calendar),
        factsOf(users, { from: day, to: day }, clock, settings.record.meetings),
        companyFormatsService.load(),
    ]);
    // The goals of the day are in its rows: these figures hold only what is over against them.
    const facts = { ...counts, goals: noGoals };
    return dailySummary({
        day,
        people: users.map((user, index) => ({ row: rows[index], work: workFigures([user], [day], facts, day) })),
        together: workFigures(users, [day], facts, day),
        appUrl: ENV.MAIL.APP_PUBLIC_URL,
        formats,
    });
}

/** The day this process last made summaries for. */
let last = { day: '', tries: 0, done: false };

/** Puts the day's summaries in the email queue once their time has come. Cheap when there is nothing to do. */
export async function queueDailySummaries(now = new Date()): Promise<void> {
    const clock = clockAt(now);
    const { day } = clock;
    if ((last.day === day && last.done) || !isMailConfigured()) return;
    const settings = await loadPulse();
    if (!summaryDue(settings, instantToZonedWallClock(now, clock.timeZone).slice(11, 16))) return;

    const calendar = await calendarBack(now, CALENDAR_DAYS);
    // Without anything recorded the day was a holiday nobody entered, or Pulse was only just switched on.
    const worked = isBusinessDay(calendar, day) && (await prisma.pulseSpan.findFirst({ where: { day: fromDateOnly(day) }, select: { id: true } })) !== null;
    let queued = 0;
    let failed = 0;
    for (const manager of worked ? await managersWaiting(day) : []) {
        try {
            const summary = await dailySummaryFor(manager, settings, clock, calendar);
            if (!summary) continue;
            await queueMail({ to: manager.email!.trim(), toUsername: manager.username, ...renderDailySummary(summary), kind: DAILY_SUMMARY_KIND, dedupeKey: dailySummaryKey(day, manager.username) });
            queued += 1;
        } catch (err) {
            failed += 1;
            logger.warn({ err: (err as Error).message, username: manager.username }, 'Pulse daily summary could not be made for a manager');
        }
    }
    if (queued || failed) logger.info({ day, queued, failed }, 'Pulse daily summaries queued');
    // The next minute tries those that failed again.
    const tries = (last.day === day ? last.tries : 0) + 1;
    last = { day, tries, done: !failed || tries >= TRIES };
}
