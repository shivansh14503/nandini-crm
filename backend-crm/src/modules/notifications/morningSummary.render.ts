import { C, emailPage, escapeHtml, FONT, link, sectionHtml, type RenderedEmail } from './emailPage.js';
import { formatDay, truncate } from './notification.format.js';
import type { MorningSummary, SummaryItem, SummarySection } from './morningSummary.sections.js';

/** The morning summary as an email: HTML (emailPage.ts) and a plain-text alternative. */

const SUBJECT_MAX = 200;

export const FOOTER_LINES = [
    'You get this email because you have an active Nandini CRM account with this address. It goes out on working-day mornings.',
    '"Add to Google Calendar" saves a one-time copy: if the activity moves in the CRM, that copy won\'t follow. Automatic calendar sync is planned.',
] as const;

/** `Your CRM day, Wed 25 Nov: 3 activities today · 2 overdue` (at most 200 characters). */
export function summarySubject(summary: MorningSummary): string {
    return truncate(`Your CRM day, ${formatDay(summary.day, summary.formats)}: ${summary.headline}`, SUBJECT_MAX);
}

function itemRow(item: SummaryItem, first: boolean): string {
    const border = first ? '' : `border-top:1px solid ${C.divider};`;
    const badge = item.badge
        ? ` <span style="display:inline-block;margin-left:4px;padding:1px 6px;border-radius:4px;background-color:${C.divider};color:${C.body};font-size:12px;font-weight:normal;line-height:18px;white-space:nowrap;">${escapeHtml(item.badge)}</span>`
        : '';
    const detail = item.detail ? `<div style="margin-top:2px;font-size:13px;line-height:19px;color:${C.muted};">${escapeHtml(item.detail)}</div>` : '';
    const calendar = item.googleCalendarUrl
        ? `<div style="margin-top:4px;font-size:12px;line-height:18px;">${link(item.googleCalendarUrl, 'Add to Google Calendar', `color:${C.brand};text-decoration:underline;`)}</div>`
        : '';
    return [
        '<tr>',
        `<td valign="top" width="112" style="${border}padding:10px 8px 10px 12px;width:112px;font-family:${FONT};font-size:13px;line-height:19px;color:${C.body};">${escapeHtml(item.when)}</td>`,
        `<td valign="top" style="${border}padding:10px 12px 10px 4px;font-family:${FONT};font-size:14px;line-height:20px;color:${C.heading};">`,
        `${link(item.href, item.title, `color:${C.heading};font-weight:600;text-decoration:none;`)}${badge}${detail}${calendar}`,
        '</td>',
        '</tr>',
    ].join('');
}

function section({ title, total, items, more }: SummarySection): string {
    const after = more.length
        ? `<p style="margin:8px 0 0 0;font-family:${FONT};font-size:13px;line-height:19px;">${more
              .map((entry) => link(entry.href, entry.label, `color:${C.brand};text-decoration:underline;`))
              .join(' &middot; ')}</p>`
        : '';
    return sectionHtml({ title, count: total, rows: items.map((item, index) => itemRow(item, index === 0)).join(''), after });
}

const renderHtml = (summary: MorningSummary, subject: string): string =>
    emailPage({
        subject,
        preview: summary.headline,
        dayLabel: summary.dayLabel,
        heading: `Good morning, ${summary.recipientName}`,
        intro: summary.empty ? 'Nothing is due today: no activities, follow-ups or renewals. Enjoy the clear day!' : summary.headline,
        button: { href: summary.calendarUrl, label: 'Open the CRM' },
        sections: summary.sections.map(section),
        footer: FOOTER_LINES,
    });

function renderText(summary: MorningSummary): string {
    const lines: string[] = [`Good morning, ${summary.recipientName}`, summary.dayLabel, '', summary.empty ? 'Nothing is due today.' : summary.headline, ''];
    for (const section of summary.sections) {
        lines.push(`${section.title.toUpperCase()} (${section.total})`);
        for (const item of section.items) {
            lines.push(`- ${[item.when, item.title].filter(Boolean).join('  ')}${item.badge ? ` [${item.badge}]` : ''}`);
            if (item.detail) lines.push(`  ${item.detail}`);
            lines.push(`  ${item.href}`);
            if (item.googleCalendarUrl) lines.push(`  Add to Google Calendar: ${item.googleCalendarUrl}`);
        }
        for (const entry of section.more) lines.push(`  ${entry.label}: ${entry.href}`);
        lines.push('');
    }
    lines.push(`Open the CRM: ${summary.calendarUrl}`, '', ...FOOTER_LINES);
    return lines.join('\n');
}

/** Subject, HTML and plain text of the summary email. */
export function renderMorningSummary(summary: MorningSummary): RenderedEmail {
    const subject = summarySubject(summary);
    return { subject, html: renderHtml(summary, subject), text: renderText(summary) };
}
