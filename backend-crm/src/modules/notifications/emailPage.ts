/**
 * The page around a summary email (the morning summary, Pulse's daily summary): HTML with a table layout and inline styles
 * only, 600 px wide at most, on a light background, so it reads the same in Gmail, Outlook and phone mail apps. Email
 * clients don't use the CRM theme, so this is the one place literal colours are right: the brand blue #2563EB for the
 * button and links, neutral slate for everything else. Every interpolated value goes through `escapeHtml`.
 */

export interface RenderedEmail {
    subject: string;
    html: string;
    text: string;
}

/** Escapes text for HTML element content and quoted attribute values. */
export function escapeHtml(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const C = {
    page: '#EEF2F7',
    card: '#FFFFFF',
    band: '#F8FAFC',
    border: '#E2E8F0',
    divider: '#F1F5F9',
    heading: '#0F172A',
    body: '#475569',
    muted: '#64748B',
    brand: '#2563EB',
    onBrand: '#FFFFFF',
} as const;

export const link = (href: string, label: string, style: string) => `<a href="${escapeHtml(href)}" style="${style}" target="_blank" rel="noopener">${escapeHtml(label)}</a>`;

export interface EmailSection {
    title: string;
    /** In brackets after the title. */
    count?: number;
    /** The table's rows, as HTML. */
    rows: string;
    /** Under the table, as HTML. */
    after?: string;
}

export function sectionHtml({ title, count, rows, after = '' }: EmailSection): string {
    return [
        '<tr><td style="padding:20px 24px 0 24px;">',
        `<h2 style="margin:0 0 8px 0;font-family:${FONT};font-size:15px;line-height:22px;color:${C.heading};">${escapeHtml(title)}${count === undefined ? '' : ` <span style="font-weight:normal;color:${C.muted};">(${count})</span>`}</h2>`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border:1px solid ${C.border};border-radius:8px;border-collapse:separate;background-color:${C.card};">${rows}</table>`,
        after,
        '</td></tr>',
    ].join('');
}

export interface EmailPage {
    subject: string;
    /** The inbox's preview text. */
    preview: string;
    /** After "Nandini CRM", above the heading. */
    dayLabel: string;
    heading: string;
    intro: string;
    button: { href: string; label: string };
    /** Of `sectionHtml`. */
    sections: readonly string[];
    footer: readonly string[];
}

export function emailPage({ subject, preview, dayLabel, heading, intro, button, sections, footer }: EmailPage): string {
    const buttonHtml = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:8px;background-color:${C.brand};">${link(
        button.href,
        button.label,
        `display:inline-block;padding:10px 20px;font-family:${FONT};font-size:14px;font-weight:600;line-height:20px;color:${C.onBrand};text-decoration:none;border-radius:8px;`,
    )}</td></tr></table>`;
    return [
        '<!DOCTYPE html>',
        '<html lang="en"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<meta name="color-scheme" content="light">',
        '<meta name="supported-color-schemes" content="light">',
        `<title>${escapeHtml(subject)}</title>`,
        '</head>',
        `<body style="margin:0;padding:0;background-color:${C.page};">`,
        `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page};">${escapeHtml(preview)}</div>`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:${C.page};"><tr><td align="center" style="padding:24px 12px;">`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${C.card};border:1px solid ${C.border};border-radius:12px;">`,
        `<tr><td style="padding:24px 24px 0 24px;background-color:${C.band};border-radius:12px 12px 0 0;border-bottom:1px solid ${C.border};">`,
        `<div style="font-family:${FONT};font-size:13px;line-height:19px;color:${C.muted};">Nandini CRM &middot; ${escapeHtml(dayLabel)}</div>`,
        `<h1 style="margin:6px 0 4px 0;font-family:${FONT};font-size:20px;line-height:28px;color:${C.heading};">${escapeHtml(heading)}</h1>`,
        `<p style="margin:0 0 16px 0;font-family:${FONT};font-size:15px;line-height:22px;color:${C.body};">${escapeHtml(intro)}</p>`,
        `<div style="padding:0 0 20px 0;">${buttonHtml}</div>`,
        '</td></tr>',
        ...sections,
        `<tr><td style="padding:24px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">`,
        footer.map((line) => `<p style="margin:0 0 8px 0;">${escapeHtml(line)}</p>`).join(''),
        '</td></tr>',
        '</table>',
        '</td></tr></table>',
        '</body></html>',
    ].join('\n');
}
