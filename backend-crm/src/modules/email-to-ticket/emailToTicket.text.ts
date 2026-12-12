import { createHash } from 'node:crypto';
import { isAutomatedHeaders } from '../email-log/emailLog.match.js';
import { bareMimeType } from '../email-log/providers/mailContent.js';
import type { MailAddress, MailContent } from '../email-log/providers/types.js';
import { isPersonalMailDomain } from '../email-verification/localChecks.js';
import {
    BLOCKED_EXTENSIONS,
    FILE_NAME_MAX,
    MAX_ATTACHMENT_BYTES,
    MAX_ATTACHMENTS,
    MAX_EMAIL_ATTACHMENT_BYTES,
    NAME_MAX,
    RECIPIENTS_JSON_MAX,
    RECIPIENTS_KEPT,
    SUBJECT_MAX,
    type AttachmentSkipReason,
} from './emailToTicket.constants.js';

/**
 * What email to ticket reads out of a message (SVC-02): its text, the ticket number in its subject, the messages it
 * answers, whether a machine sent it, who the sender is for a new ticket, and which attachments are kept. Pure.
 */

const ENTITIES: Readonly<Record<string, string>> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    '#39': "'",
};

const decodeEntities = (text: string): string =>
    text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
        const lower = code.toLowerCase();
        if (ENTITIES[lower]) return ENTITIES[lower];
        const n = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : lower.startsWith('#') ? parseInt(lower.slice(1), 10) : NaN;
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    });

/** Lines: CRLF → LF, control characters out, trailing spaces trimmed, at most one blank line in a row. */
function tidyLines(text: string): string {
    return text
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏﻿]/g, '')
        .replace(/ /g, ' ')
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** An HTML body as readable text: block tags become line breaks, scripts / styles / comments dropped, entities decoded. */
export function htmlToText(html: string): string {
    const text = html
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<li\b[^>]*>/gi, '\n• ')
        .replace(/<\/(p|div|tr|ul|ol|table|h[1-6]|blockquote|pre|section|article|header|footer)\s*>/gi, '\n')
        .replace(/<(p|div|tr|table|h[1-6]|blockquote|pre)\b[^>]*>/gi, '\n')
        .replace(/<\/t[dh]\s*>/gi, '\t')
        .replace(/<[^>]*>/g, '')
        .replace(/[ \t]{2,}/g, ' ');
    return tidyLines(decodeEntities(text));
}

/**
 * Where quoted history starts in a reply: "On … wrote:", "-----Original Message-----", Outlook's "From: … Sent: …"
 * block, its underscore rule, and Gmail's forwarded-message line. Checked line by line.
 */
const QUOTE_HEADERS: readonly RegExp[] = [/^on\s.{4,300}\swrote:\s*$/i, /^-{2,}\s*original message\s*-{2,}\s*$/i, /^-{2,}\s*forwarded message\s*-{2,}\s*$/i, /^_{10,}\s*$/, /^from:\s.+$/i];

/**
 * The new part of a message: everything before the first quote header, without trailing "> " lines. The whole text
 * when nothing would be left (a forward with no words of its own). Outlook's "From:" line counts only when a "Sent:" or
 * "Date:" line follows within three lines (a body may well start a line with "From:").
 */
export function latestPart(text: string): string {
    const lines = text.split('\n');
    let cut = lines.length;
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i].trim();
        const header = QUOTE_HEADERS.find((re) => re.test(line));
        if (!header) continue;
        if (header === QUOTE_HEADERS[4] && !lines.slice(i + 1, i + 4).some((l) => /^(sent|date):\s/i.test(l.trim()))) continue;
        cut = i;
        break;
    }
    const kept = lines.slice(0, cut);
    while (kept.length > 0 && (kept[kept.length - 1].trim() === '' || kept[kept.length - 1].trim().startsWith('>'))) kept.pop();
    const result = tidyLines(kept.join('\n'));
    return result || tidyLines(text);
}

/** A message's text for the ticket: its plain text part, else its HTML as text, else the snippet; the new part only. */
export function bodyTextOf(content: Pick<MailContent, 'text' | 'html'>, snippet: string | null): string {
    const full = content.text?.trim() ? tidyLines(content.text) : content.html?.trim() ? htmlToText(content.html) : tidyLines(snippet ?? '');
    return full ? latestPart(full) : '';
}

/** Subject trimmed to the column (control characters out); '(no subject)' when empty. */
export function cleanSubject(text: string | null | undefined): string {
    const subject = (text ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!subject) return '(no subject)';
    return subject.length > SUBJECT_MAX ? `${subject.slice(0, SUBJECT_MAX - 1).trimEnd()}…` : subject;
}

/** Bracketed words of a subject that could be a ticket number: "Re: [TKT-0012] Printer" → ['TKT-0012']. At most 5. */
export function subjectTokens(subject: string): string[] {
    const tokens: string[] = [];
    for (const match of subject.matchAll(/\[\s*#?([A-Za-z0-9][A-Za-z0-9/_.-]{0,48})\s*\]/g)) {
        if (!tokens.includes(match[1])) tokens.push(match[1]);
        if (tokens.length >= 5) break;
    }
    return tokens;
}

/** The subject with the ticket number in brackets in front (kept as is when it already carries it). */
export function withTicketNumber(subject: string, ticketNumber: string): string {
    const clean = subject.replace(/\s+/g, ' ').trim();
    if (subjectTokens(clean).some((t) => t.toLowerCase() === ticketNumber.toLowerCase())) return clean;
    return clean ? `[${ticketNumber}] ${clean}` : `[${ticketNumber}]`;
}

/** sha256 of a Message-ID as sent (angle brackets kept); null when there is none. */
export function internetIdHash(messageId: string | null | undefined): string | null {
    const id = (messageId ?? '').trim();
    if (!id || id.length > 2000) return null;
    return createHash('sha256').update(id).digest('hex');
}

/** The Message-IDs an email answers (In-Reply-To first, then References newest first), at most 20. */
export function referencedIds(headers: Readonly<Record<string, string>>): string[] {
    const ids = (value: string | undefined) => [...(value ?? '').matchAll(/<[^<>\s]{1,500}>/g)].map((m) => m[0]);
    const out: string[] = [];
    for (const id of [...ids(headers['in-reply-to']), ...ids(headers.references).reverse()]) {
        if (!out.includes(id)) out.push(id);
        if (out.length >= 20) break;
    }
    return out;
}

/** Sent by a machine: an auto-reply, a bounce or a mailing list (by its headers or its sender). */
export function isMachineMail(headers: Readonly<Record<string, string>>, from: string): boolean {
    if (isAutomatedHeaders(headers)) return true;
    if (headers['x-autoreply'] !== undefined || headers['x-autorespond'] !== undefined) return true;
    if (bareMimeType(headers['content-type']) === 'multipart/report') return true;
    return /^(mailer-daemon|postmaster|mail-daemon)@/i.test(from);
}

/** A sender's name for a new ticket's Contact: the display name, else the address's local part in words. */
export function senderName(from: MailAddress): string {
    // A display name that is itself an address ("ravi.k@customer.in") says no more than the address.
    const display = (from.name ?? '').includes('@')
        ? ''
        : (from.name ?? '')
              .replace(/[<>()[\]";:,\\]/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
    if (/[A-Za-zÀ-￿]/.test(display)) return display.slice(0, 100);
    const local = from.email
        .slice(0, from.email.indexOf('@'))
        .replace(/\+.*$/, '')
        .replace(/[._-]+/g, ' ')
        .replace(/[^A-Za-z0-9 ]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return (local || 'Customer').slice(0, 100);
}

/** A new ticket's Organization Name when no contact holds the address: the company's domain, else the person's name. */
export function organizationNameFor(from: MailAddress, name: string): string {
    const domain = from.email.slice(from.email.lastIndexOf('@') + 1);
    return (isPersonalMailDomain(domain) ? name : domain).toUpperCase().slice(0, 200);
}

/** At most 25 recipients whose JSON fits the column. */
export function recipientsJson(list: readonly MailAddress[]): string {
    const kept = list.slice(0, RECIPIENTS_KEPT).map((a) => (a.name ? { email: a.email, name: a.name.slice(0, NAME_MAX) } : { email: a.email }));
    let json = JSON.stringify(kept);
    while (json.length > RECIPIENTS_JSON_MAX && kept.length > 0) {
        kept.pop();
        json = JSON.stringify(kept);
    }
    return json;
}

/** A file name safe to keep and serve: no path, no control characters, ≤ 200. */
export function safeAttachmentName(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? '';
    const clean =
        base
            .replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '_')
            .replace(/\s+/g, ' ')
            .trim() || 'attachment';
    if (clean.length <= FILE_NAME_MAX) return clean;
    const dot = clean.lastIndexOf('.');
    const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : '';
    return clean.slice(0, FILE_NAME_MAX - ext.length) + ext;
}

export const extensionOf = (name: string): string => (name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '');

export interface AttachmentCandidate {
    fileName: string;
    size: number;
    inline: boolean;
    file: boolean;
}

export type AttachmentDecision<T> = { item: T; keep: true } | { item: T; keep: false; reason: AttachmentSkipReason };

/**
 * Which attachments of an email are kept: files only (not Outlook items), not inline pictures, not programs, at most
 * 10, each ≤ 10 MB and ≤ 25 MB together (sizes as the provider reports them; checked again on the bytes). Inline
 * pictures are left out of the list altogether; the others not kept carry their reason.
 */
export function attachmentPlan<T extends AttachmentCandidate>(items: readonly T[]): AttachmentDecision<T>[] {
    const plan: AttachmentDecision<T>[] = [];
    let kept = 0;
    let bytes = 0;
    for (const item of items) {
        if (item.inline) continue;
        const reason: AttachmentSkipReason | null = !item.file
            ? 'unreadable'
            : BLOCKED_EXTENSIONS.has(extensionOf(item.fileName))
              ? 'blocked_type'
              : item.size > MAX_ATTACHMENT_BYTES || bytes + item.size > MAX_EMAIL_ATTACHMENT_BYTES
                ? 'too_large'
                : kept >= MAX_ATTACHMENTS
                  ? 'too_many'
                  : null;
        if (reason) {
            plan.push({ item, keep: false, reason });
            continue;
        }
        kept += 1;
        bytes += item.size;
        plan.push({ item, keep: true });
    }
    return plan;
}
