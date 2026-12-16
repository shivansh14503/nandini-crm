import { escapeHtml } from '../notifications/morningSummary.render.js';
import type { CorporateEmailDto } from '../shared/entityEmails.js';

/**
 * Pure helpers of customer emails (COM-01): the plain-text body as the HTML part, and the addresses a record suggests.
 */

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/** One line, escaped, with its web addresses as links. */
function lineHtml(line: string): string {
    let html = '';
    let last = 0;
    for (const match of line.matchAll(URL_PATTERN)) {
        const at = match.index ?? 0;
        html += escapeHtml(line.slice(last, at));
        const url = escapeHtml(match[0]);
        html += `<a href="${url}">${url}</a>`;
        last = at + match[0].length;
    }
    return html + escapeHtml(line.slice(last));
}

/**
 * The HTML part of a plain-text email: paragraphs at blank lines, line breaks kept, web addresses linked, everything
 * else escaped (the text never carries markup).
 */
export function textToEmailHtml(text: string): string {
    const paragraphs = text
        .replace(/\r\n?/g, '\n')
        .split(/\n[ \t]*\n/)
        .map((p) => p.replace(/^\n+|\n+$/g, ''))
        .filter((p) => p.trim() !== '');
    const body = paragraphs.map((p) => `<p style="margin:0 0 12px 0">${p.split('\n').map(lineHtml).join('<br>')}</p>`).join('\n');
    return `<!DOCTYPE html><html><body><div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2937">${body}</div></body></html>`;
}

export interface SuggestedAddress {
    email: string;
    /** Whose address it is (the lead's or contact's name). */
    name: string;
    primary: boolean;
}

/** The addresses of a lead / contact that may be emailed: not opted out, not checked invalid; the primary one first. */
export function emailableAddresses(addresses: unknown, name: string): SuggestedAddress[] {
    if (!Array.isArray(addresses)) return [];
    return (addresses as Partial<CorporateEmailDto>[])
        .filter((a) => typeof a.email === 'string' && a.email.trim() !== '' && !a.isOptedOut && a.verificationStatus !== 'invalid')
        .map((a) => ({ email: String(a.email).trim().toLowerCase(), name, primary: Boolean(a.isPrimary) }))
        .sort((a, b) => Number(b.primary) - Number(a.primary));
}

/** Addresses of a lead / contact marked opted out (lower-cased). */
export function optedOutAddresses(addresses: unknown): string[] {
    if (!Array.isArray(addresses)) return [];
    return (addresses as Partial<CorporateEmailDto>[]).filter((a) => typeof a.email === 'string' && a.isOptedOut).map((a) => String(a.email).trim().toLowerCase());
}

/** Unique addresses in order (compared lower-cased). */
export function uniqueAddresses(addresses: readonly string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of addresses) {
        const email = raw.trim().toLowerCase();
        if (!email || seen.has(email)) continue;
        seen.add(email);
        out.push(email);
    }
    return out;
}

/** A file name safe for a MIME header: no path, no control characters, at most `max` characters, extension kept. */
export function safeFileName(name: string, max: number): string {
    const base = name.split(/[\\/]/).pop() ?? '';
    const clean = base.replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '').trim() || 'attachment';
    if (clean.length <= max) return clean;
    const dot = clean.lastIndexOf('.');
    const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : '';
    return clean.slice(0, max - ext.length) + ext;
}
