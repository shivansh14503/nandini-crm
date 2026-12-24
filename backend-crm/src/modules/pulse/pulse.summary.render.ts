import { C, emailPage, escapeHtml, FONT, link, sectionHtml, type RenderedEmail } from '../notifications/emailPage.js';
import type { DailySummary, DailySummaryLine } from './pulse.summary.js';

/** Pulse's daily summary as an email: HTML and a plain-text alternative. */

const FOOTER_LINES = ['You get this email because these people report to you in Nandini CRM.', 'An admin can change its time or turn it off in Pulse, Settings.'] as const;

const cell = (html: string, { first, style = '', attributes = '' }: { first: boolean; style?: string; attributes?: string }) =>
    `<td valign="top" ${attributes} style="${first ? '' : `border-top:1px solid ${C.divider};`}padding:10px 12px;font-family:${FONT};font-size:14px;line-height:20px;color:${C.heading};${style}">${html}</td>`;

function nameHtml({ name, href, detail }: Pick<DailySummaryLine, 'name' | 'href' | 'detail'>): string {
    const style = `color:${C.heading};font-weight:600;text-decoration:none;`;
    const shown = href ? link(href, name, style) : `<span style="${style}">${escapeHtml(name)}</span>`;
    return `${shown}<div style="margin-top:2px;font-weight:normal;font-size:13px;line-height:19px;color:${C.muted};">${escapeHtml(detail)}</div>`;
}

const NUMBER = { attributes: 'align="right"', style: 'white-space:nowrap;' } as const;
const headRow = `<tr>${['', 'Done', 'Active'].map((label) => cell(label, { first: true, attributes: label ? NUMBER.attributes : '', style: `padding-top:8px;padding-bottom:8px;font-size:12px;line-height:18px;color:${C.muted};` })).join('')}</tr>`;

const personRow = (line: DailySummaryLine): string => {
    const strong = line.href ? '' : `font-weight:600;background-color:${C.band};`;
    return `<tr>${cell(nameHtml(line), { first: false, style: strong })}${[line.done, line.active].map((text) => cell(escapeHtml(text), { ...NUMBER, first: false, style: NUMBER.style + strong })).join('')}</tr>`;
};

const renderHtml = ({ subject, dayLabel, headline, pulseUrl, attention, people, together }: DailySummary): string =>
    emailPage({
        subject,
        preview: headline,
        dayLabel,
        heading: 'Your team’s day',
        intro: headline,
        button: { href: pulseUrl, label: 'Open Pulse' },
        sections: [
            ...(attention.length ? [sectionHtml({ title: 'Needs attention', count: attention.length, rows: attention.map((line, index) => `<tr>${cell(nameHtml(line), { first: index === 0 })}</tr>`).join('') })] : []),
            sectionHtml({ title: 'What got done', rows: headRow + [...people, ...(together ? [together] : [])].map(personRow).join('') }),
        ],
        footer: FOOTER_LINES,
    });

const renderText = ({ dayLabel, headline, pulseUrl, attention, people, together }: DailySummary): string =>
    [
        'Your team’s day',
        dayLabel,
        '',
        headline,
        '',
        ...(attention.length ? [`NEEDS ATTENTION (${attention.length})`, ...attention.flatMap(({ name, detail, href }) => [`- ${name}: ${detail}`, `  ${href}`]), ''] : []),
        'WHAT GOT DONE',
        ...[...people, ...(together ? [together] : [])].map(({ name, detail, done, active }) => `- ${name}: ${detail}; done ${done}; active ${active}`),
        '',
        `Open Pulse: ${pulseUrl}`,
        '',
        ...FOOTER_LINES,
    ].join('\n');

export const renderDailySummary = (summary: DailySummary): RenderedEmail => ({ subject: summary.subject, html: renderHtml(summary), text: renderText(summary) });
