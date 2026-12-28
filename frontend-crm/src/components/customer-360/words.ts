import { exactMoney, daysApart, plural } from '@/components/dashboards/kit/numbers';
import { clockOf } from '@/components/pulse/kit/time';
import type { HealthLevel, HealthReasonKind, HealthView, Module360, Ours360, Theirs360, TimelineItem360 } from '@/types/customer360.types';
import { fmtShortDay } from '@/utils/formats';

/** What the 360 tab and the Customer health page say about the things the server found. */

export const LEVEL_WORD: Readonly<Record<HealthLevel, string>> = { risk: 'At risk', watch: 'Watch', good: 'Good', new: 'New' };
export const VIEW_WORD: Readonly<Record<HealthView, string>> = { attention: 'Needs attention', ...LEVEL_WORD };

/** Why customers need attention, as a kind of reason; each customer's own reason comes in words from the server. */
export const REASON_WORD: Readonly<Record<HealthReasonKind, string>> = {
    ended: 'Contract ended',
    ending: 'Contract ending, not quoted',
    tickets: 'Tickets late',
    quiet: 'No talk for 30 days',
    main: 'Main contact not talked with',
    quote: 'Quote unanswered',
};

export const MODULE_WORD: Readonly<Record<Module360, string>> = {
    organizations: 'Organization',
    contacts: 'Contact',
    opportunities: 'Opportunity',
    quotations: 'Quotation',
    contracts: 'Contract',
    tickets: 'Ticket',
    activities: 'Activity',
    'development-projects': 'Development project',
    leads: 'Lead',
};

/** An activity by the icon of its Followup Type; the icon's own words, since the admin names the types. */
const ACTIVITY_WORD: Readonly<Record<string, string>> = { call: 'Call', meeting: 'Meeting', presentation: 'Presentation', email: 'Email', whatsapp: 'WhatsApp', visit: 'Visit', task: 'Task', note: 'Note' };
export const activityWord = (type: string | null) => (type && ACTIVITY_WORD[type]) || 'Activity';

/** `one · two`, without what is missing. */
export const joined = (...parts: readonly (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
/** `name, ₹1,92,000`. */
const priced = (name: string, amount: number | null) => (amount ? `${name}, ${exactMoney(amount)}` : name);

// ── Days ─────────────────────────────────────────────────────────────────────

/** `14 Jan`, `14 Jan 2027` when the year isn't `today`'s. */
export const dayText = (day: string, today: string, weekday = false) => `${fmtShortDay(day, { weekday })}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`}`;

/** How long ago a day is: `Today`, `1 day`, `12 days`. */
export const sinceText = (day: string, today: string) => {
    const days = daysApart(day, today);
    return days > 0 ? plural(days, 'day') : 'Today';
};

/** The company's year that begins on a day: `26-27` (`2026-27` in full), or `2026` when it is a calendar year. */
export function yearText(from: string, full = false): string {
    const year = Number(from.slice(0, 4));
    if (from.slice(5, 7) === '01') return String(year);
    return `${full ? year : from.slice(2, 4)}-${String(year + 1).slice(2)}`;
}

const HOUR_MS = 3_600_000;

/** `11 days late`, `3 hours late`; a time that passed within the hour is just `Late`. */
export function lateText({ day, at }: Pick<Ours360, 'day' | 'at'>, today: string, now: string): string {
    const days = day ? daysApart(day, today) : 0;
    if (days > 0) return `${plural(days, 'day')} late`;
    const hours = at ? Math.floor((Date.parse(now) - Date.parse(at)) / HOUR_MS) : 0;
    return hours > 0 ? `${plural(hours, 'hour')} late` : 'Late';
}

/** When something that isn't late is due. */
export function dueText({ kind, day, at }: Pick<Ours360, 'kind' | 'day' | 'at'>, today: string): string {
    if (!day) return 'No date';
    if (day === today) return at ? `Today, ${clockOf(at)}` : 'Today';
    return kind === 'visits' || kind === 'renewal' ? `By ${dayText(day, today)}` : dayText(day, today, true);
}

// ── What is pending ──────────────────────────────────────────────────────────

const FOLLOW_UP: Readonly<Record<string, string>> = { call: 'Follow-up call', meeting: 'Follow-up meeting', visit: 'Follow-up visit', email: 'Follow-up email' };

/** What we have to do, and on what. */
export function oursText({ kind, module, title, count, amount, type, contact }: Pick<Ours360, 'kind' | 'module' | 'title' | 'count' | 'amount' | 'type' | 'contact'>): { title: string; about: string } {
    const about = MODULE_WORD[module];
    switch (kind) {
        case 'renewal':
            return { title: `Renewal quote for ${title}`, about };
        case 'visits':
            return { title: `${plural(count ?? 0, 'visit')} left on ${title}`, about };
        case 'quote':
            return { title: priced(title ? `Send the quotation for ${title}` : 'Send the quotation', amount), about };
        case 'followup':
            return { title: [(type && FOLLOW_UP[type]) || 'Follow-up', contact && `with ${contact}`].filter(Boolean).join(' '), about: title ?? about };
        case 'activity':
            return { title: title ?? activityWord(type), about: activityWord(type) };
        case 'testing':
            return { title: title ? `Test: ${title}` : 'Test a development project', about };
        default:
            return { title: title ?? about, about };
    }
}

/** What the customer has to do. */
export function theirsText({ kind, module, title, count, amount }: Pick<Theirs360, 'kind' | 'module' | 'title' | 'count' | 'amount'>): string {
    if (kind === 'quote') return priced(title ? `Reply to the quotation for ${title}` : 'Reply to the quotation', amount);
    if (kind === 'answers') return `${plural(count ?? 0, 'answer')} for ${title ?? 'a development project'}`;
    return title ?? MODULE_WORD[module];
}

// ── What happened ────────────────────────────────────────────────────────────

/** The two lines of an event: what it is about, and what happened. */
export function eventText(item: TimelineItem360, today: string): { title: string; line: string } {
    const { event, title, type, missed, contact, text, amount, inbound, version, to } = item;
    const person = item.person?.name;
    const by = (what: string) => (person ? `${what} by ${person}` : what);
    const about = title ?? MODULE_WORD[item.module];
    switch (event) {
        case 'activity':
            return {
                title: title ?? activityWord(type),
                line: [missed ? `${person ?? 'We'} couldn’t reach ${contact ?? 'anybody'}` : [person, contact && `${person ? 'with' : 'With'} ${contact}`].filter(Boolean).join(' '), text].filter(Boolean).join(': '),
            };
        case 'email':
            return { title: title ?? 'Email without a subject', line: inbound ? `${contact ?? 'The customer'} to ${person ?? 'us'}` : `${person ?? 'The CRM'} to ${contact ?? 'the customer'}` };
        case 'ticket_opened':
            return { title: about, line: contact ? `Ticket from ${contact}` : 'Ticket opened' };
        case 'ticket_late':
            return { title: about, line: 'Ticket passed its due time' };
        case 'ticket_closed':
            return { title: about, line: joined('Ticket closed', person) };
        case 'deal_opened':
            return { title: about, line: by('Opportunity opened') };
        case 'deal_won':
            return { title: priced(`${about} won`, amount), line: joined('Opportunity', person) };
        case 'quoted':
            return { title: priced(title ? `${title} quoted` : 'Quotation', amount), line: joined(contact ? `Quotation for ${contact}` : 'Quotation', person) };
        case 'contract':
            return { title: to ? `${about} until ${dayText(to, today)}` : about, line: joined('Contract added', person) };
        case 'project_opened':
            return { title: about, line: by('Development project opened') };
        case 'project_version':
            return { title: `${about}, version ${version}`, line: [person ? `${person} sent it` : 'Sent for testing', text].filter(Boolean).join(': ') };
        case 'project_deployed':
            return { title: about, line: joined('Development project deployed', person) };
        case 'project_closed':
            return { title: about, line: joined('Development project closed', person) };
        case 'added':
            return { title: 'Added to the CRM', line: by('Organization created') };
    }
}

/** A gap this long between two events says so. */
const QUIET_DAYS = 21;

/** `3 weeks quiet` between an event and the one before it; null for a shorter gap. */
export function quietText(from: string, to: string): string | null {
    const days = daysApart(from, to);
    if (days < QUIET_DAYS) return null;
    const [count, unit] = days < 60 ? [Math.floor(days / 7), 'week'] : days < 730 ? [Math.floor(days / 30.44), 'month'] : [Math.floor(days / 365.25), 'year'];
    return `${plural(count, unit)} quiet`;
}

// ── The email about all of it ────────────────────────────────────────────────

const SINCE: Readonly<Record<Theirs360['kind'], string>> = { quote: 'sent on', answers: 'asked on', ticket: 'waiting since' };

/** An email that asks one person for everything they owe us. */
export function listEmail(name: string, rows: readonly Theirs360[], today: string): { subject: string; body: string } {
    const lines = rows.map((row, i) => `${rows.length > 1 ? `${i + 1}. ` : ''}${theirsText(row)} (${SINCE[row.kind]} ${dayText(row.since, today)})`);
    return {
        subject: rows.length === 1 ? 'Waiting for your reply' : `Waiting for your reply on ${rows.length} things`,
        body: [`Dear ${name},`, '', `To go on, we need ${rows.length === 1 ? 'this' : 'these'} from you:`, '', ...lines, '', 'Please reply to this email. If something is not clear, tell us and we will call you.'].join('\n'),
    };
}
/** An email about one of them. */
export const rowEmail = (row: Theirs360, today: string) => listEmail(row.contact?.name ?? 'Sir or Madam', [row], today);
