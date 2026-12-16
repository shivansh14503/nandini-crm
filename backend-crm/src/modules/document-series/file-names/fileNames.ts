/**
 * Document file names (Admin › Document Series › File names, Jira CRM-572): the name a record's PDF is saved under
 * (download, print, email attachment), built from an admin's pattern of fields (`{number}_{customer}`) and fixed text.
 *
 * Pure and dependency-free: the frontend gets an exact copy (frontend-crm/src/lib/file-names, written by
 * `npm run sync:file-names`), so the admin page previews names with exactly the code the server names files with.
 *
 *   pattern  {number}_{customer}          style slug     →  NIPL-Q-26-27-0008_acme-traders-pvt-ltd
 *   pattern  {customer} - Quote {number}  style asTyped  →  Acme Traders Pvt Ltd - Quote NIPL-Q-26-27-0008
 *
 * A field with no value is left out together with the separators that joined it (`_`, `-`, spaces, dots), so an
 * empty `{number}` never leaves `_acme`. Characters files can't hold are replaced, the name is capped at
 * FILE_NAME_MAX_LENGTH and a name with nothing left falls back to the document's word (`quotation`).
 */

// ─── Documents and fields ───────────────────────────────────────────────────────

/** Every kind of record file the CRM makes, in the order the admin page lists them. */
export const FILE_NAME_DOCUMENTS = ['QUOTATION', 'OPPORTUNITY', 'SUB_OPPORTUNITY', 'LEAD', 'ORGANIZATION', 'CONTACT', 'TICKET', 'CONTRACT', 'DEVELOPMENT_PROJECT'] as const;
export type FileNameDocument = (typeof FILE_NAME_DOCUMENTS)[number];

/** Fields a pattern can use (`{key}`); each document offers some of them (FILE_NAME_FIELDS). */
export const FILE_NAME_TOKENS = [
    'number',
    'baseNumber',
    'revision',
    'opportunityNumber',
    'customer',
    'organization',
    'contact',
    'title',
    'company',
    'owner',
    'document',
    'template',
    'date',
    'fy',
] as const;
export type FileNameToken = (typeof FILE_NAME_TOKENS)[number];

/** A field's value per record; a field missing or blank is left out of the name. */
export type FileNameValues = Partial<Record<FileNameToken, string>>;

/** How names (customer, contact, title…) are written: `slug` acme-traders-pvt-ltd, `asTyped` Acme Traders Pvt Ltd. */
export const FILE_NAME_STYLES = ['slug', 'asTyped'] as const;
export type FileNameStyle = (typeof FILE_NAME_STYLES)[number];

export const FILE_NAME_STYLE_LABELS: Readonly<Record<FileNameStyle, string>> = {
    slug: 'lowercase-with-hyphens',
    asTyped: 'As typed',
};

export interface FileNameFormat {
    pattern: string;
    style: FileNameStyle;
}

export type FileNameSettings = Record<FileNameDocument, FileNameFormat>;

export interface FileNameField {
    token: FileNameToken;
    label: string;
    /** What it holds, for the admin page's field list. */
    hint: string;
}

export interface FileNameDocumentInfo {
    label: string;
    /** The name when nothing of the pattern has a value (today's fallback). */
    fallback: string;
    defaultPattern: string;
    fields: readonly FileNameField[];
}

const field = (token: FileNameToken, label: string, hint: string): FileNameField => ({ token, label, hint });

/** Fields every document has. */
const COMMON_FIELDS = (word: string, ownerLabel = 'Assigned to'): FileNameField[] => [
    field('owner', ownerLabel, `Full name of the ${word}'s ${ownerLabel.toLowerCase()} user`),
    field('document', 'Document', `The word "${word.replace(/^./, (c) => c.toUpperCase())}"`),
    field('template', 'PDF template', 'Name of the PDF template it is printed with'),
    field('date', 'Date', 'The day the file is made, in the company date format'),
    field('fy', 'Financial year', 'Financial year of that day, in the Document Series format'),
];

const CUSTOMER = field('customer', 'Customer', 'Organization name, or the contact when there is no organization');
const ORGANIZATION = field('organization', 'Organization', 'Organization name');
const CONTACT = field('contact', 'Contact', 'Contact name');

export const FILE_NAME_DOCUMENT_INFO: Readonly<Record<FileNameDocument, FileNameDocumentInfo>> = {
    QUOTATION: {
        label: 'Quotation',
        fallback: 'quotation',
        defaultPattern: '{number}_{customer}',
        fields: [
            field('number', 'Quotation No', 'Quotation number, with the revision of a revised quote (…-R1)'),
            field('baseNumber', 'Quotation No without revision', 'The original quote’s number, the same for every revision'),
            field('revision', 'Revision', 'R1, R2… for a revised quote; left out for the original'),
            field('opportunityNumber', 'Opportunity No', 'Number of the opportunity the quote is for'),
            CUSTOMER,
            ORGANIZATION,
            CONTACT,
            field('company', 'Issuing company', 'The company the quote is issued from'),
            ...COMMON_FIELDS('quotation', 'Sales person'),
        ],
    },
    OPPORTUNITY: {
        label: 'Opportunity',
        fallback: 'opportunity',
        defaultPattern: '{number}_{customer}',
        fields: [
            field('number', 'Opportunity No', 'Opportunity number'),
            CUSTOMER,
            ORGANIZATION,
            CONTACT,
            field('title', 'Opportunity name', 'Opportunity name'),
            ...COMMON_FIELDS('opportunity'),
        ],
    },
    SUB_OPPORTUNITY: {
        label: 'Sub-opportunity',
        fallback: 'sub-opportunity',
        defaultPattern: '{number}_{customer}',
        fields: [
            field('number', 'Sub-opportunity No', 'Sub-opportunity number (…-S1)'),
            field('opportunityNumber', 'Opportunity No', 'Number of its opportunity'),
            CUSTOMER,
            ORGANIZATION,
            CONTACT,
            field('title', 'Opportunity name', 'Name of its opportunity'),
            ...COMMON_FIELDS('sub-opportunity'),
        ],
    },
    LEAD: {
        label: 'Lead',
        fallback: 'lead',
        defaultPattern: '{number}_{customer}',
        fields: [
            field('number', 'Lead No', 'Lead number'),
            field('customer', 'Customer', 'Organization name, or the lead’s name when there is no organization'),
            ORGANIZATION,
            field('contact', 'Lead name', 'The lead’s name'),
            ...COMMON_FIELDS('lead'),
        ],
    },
    ORGANIZATION: {
        label: 'Organization',
        fallback: 'organization',
        defaultPattern: '{number}_{organization}',
        fields: [field('number', 'Organization No', 'Organization number'), ORGANIZATION, field('contact', 'Primary contact', 'Name of its primary contact'), ...COMMON_FIELDS('organization')],
    },
    CONTACT: {
        label: 'Contact',
        fallback: 'contact',
        defaultPattern: '{number}_{contact}',
        fields: [field('number', 'Contact No', 'Contact number'), CONTACT, ORGANIZATION, ...COMMON_FIELDS('contact')],
    },
    TICKET: {
        label: 'Ticket',
        fallback: 'ticket',
        defaultPattern: '{number}_{customer}',
        fields: [field('number', 'Ticket No', 'Ticket number'), CUSTOMER, ORGANIZATION, CONTACT, field('title', 'Subject', 'Ticket subject'), ...COMMON_FIELDS('ticket')],
    },
    CONTRACT: {
        label: 'Contract',
        fallback: 'contract',
        defaultPattern: '{number}_{customer}',
        fields: [
            field('number', 'Contract No', 'Contract number'),
            CUSTOMER,
            ORGANIZATION,
            CONTACT,
            field('title', 'Contract title', 'Contract title'),
            ...COMMON_FIELDS('contract', 'Contract manager'),
        ],
    },
    DEVELOPMENT_PROJECT: {
        label: 'Development Project',
        fallback: 'development-project',
        defaultPattern: '{number}_{customer}',
        fields: [field('number', 'Project No', 'Development project number'), CUSTOMER, ORGANIZATION, CONTACT, ...COMMON_FIELDS('development project', 'Developer')],
    },
};

/** Today's names: what every document is saved as until an admin changes it. */
export function defaultFileNameFormat(document: FileNameDocument): FileNameFormat {
    return { pattern: FILE_NAME_DOCUMENT_INFO[document].defaultPattern, style: 'slug' };
}

export function defaultFileNameSettings(): FileNameSettings {
    return Object.fromEntries(FILE_NAME_DOCUMENTS.map((d) => [d, defaultFileNameFormat(d)])) as FileNameSettings;
}

export const isFileNameDocument = (value: string): value is FileNameDocument => (FILE_NAME_DOCUMENTS as readonly string[]).includes(value);

// ─── Patterns ───────────────────────────────────────────────────────────────────

export const FILE_NAME_PATTERN_MAX = 200;
/** Longest name, before `.pdf` (well inside every file system's 255). */
export const FILE_NAME_MAX_LENGTH = 150;
/** Longest a single name field (customer, title…) gets, like the original names. */
const TEXT_FIELD_MAX = 60;

/** Characters Windows or macOS refuse in a file name (and control characters). */
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f\u007f]/;
const ILLEGAL_ALL = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
/** Characters that only join parts: dropped when a field on either side of them has no value. */
const JOINER = /^[\s_.,~+-]+$/;
/** Fields holding codes and dates: kept as letters, digits, `-` and `_` in both styles (`NIPL/Q/26-27/8` → `NIPL-Q-26-27-8`). */
const CODE_TOKENS: ReadonlySet<FileNameToken> = new Set(['number', 'baseNumber', 'revision', 'opportunityNumber', 'date', 'fy']);
/** Device names Windows won't create a file under, whatever the extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

export type PatternPart = { kind: 'text'; text: string } | { kind: 'token'; token: string };

/** `{number}_{customer}` → token, text, token. An unclosed `{` reads as text (the check reports it). */
export function parsePattern(pattern: string): PatternPart[] {
    const parts: PatternPart[] = [];
    const re = /\{([^{}]*)\}/g;
    let last = 0;
    for (let m = re.exec(pattern); m; m = re.exec(pattern)) {
        if (m.index > last) parts.push({ kind: 'text', text: pattern.slice(last, m.index) });
        parts.push({ kind: 'token', token: m[1].trim() });
        last = m.index + m[0].length;
    }
    if (last < pattern.length) parts.push({ kind: 'text', text: pattern.slice(last) });
    return parts;
}

/** Problems with a pattern for `document`, each a sentence for the admin; empty when it can be saved. */
export function fileNamePatternIssues(document: FileNameDocument, pattern: string): string[] {
    const issues: string[] = [];
    const trimmed = pattern.trim();
    if (!trimmed) return ['Enter a file name pattern.'];
    if (pattern.length > FILE_NAME_PATTERN_MAX) issues.push(`A pattern can be at most ${FILE_NAME_PATTERN_MAX} characters.`);
    const allowed = new Set(FILE_NAME_DOCUMENT_INFO[document].fields.map((f) => f.token as string));
    const parts = parsePattern(pattern);
    const unknown = [...new Set(parts.filter((p) => p.kind === 'token' && !allowed.has(p.token)).map((p) => (p.kind === 'token' ? p.token : '')))];
    if (unknown.length) issues.push(`${unknown.map((t) => `{${t}}`).join(', ')} ${unknown.length > 1 ? 'are not fields' : 'is not a field'} of ${FILE_NAME_DOCUMENT_INFO[document].label.toLowerCase()} files.`);
    const text = parts.filter((p) => p.kind === 'text').map((p) => (p.kind === 'text' ? p.text : '')).join('');
    if (/[{}]/.test(text)) issues.push('Every { needs a matching } around a field name.');
    const illegal = [...new Set([...text.replace(/[{}]/g, '')].filter((c) => ILLEGAL.test(c)))];
    if (illegal.length) issues.push(`File names can't contain ${illegal.map((c) => (c.trim() ? c : 'control characters')).join(' ')}.`);
    if (!parts.some((p) => p.kind === 'token')) issues.push('Add at least one field, such as {number}, so each record gets its own name.');
    return issues;
}

// ─── Building a name ────────────────────────────────────────────────────────────

/** `Acme Traders (P) Ltd.` → `acme-traders-p-ltd`, accents dropped, at most `max` characters. */
export function slugifyFileText(value: string, max = TEXT_FIELD_MAX): string {
    return value
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, max)
        .replace(/-+$/g, '');
}

/** Cuts to `max` characters without splitting an emoji or other surrogate pair. */
const cut = (value: string, max: number): string => Array.from(value).slice(0, max).join('');

/** A text field as typed: characters files can't hold become `-`, runs of spaces one space. */
function asTypedText(value: string): string {
    return cut(value.replace(ILLEGAL_ALL, '-').replace(/\s+/g, ' ').trim(), TEXT_FIELD_MAX).trim();
}

/** One field's value as it goes into the name ('' = left out). */
export function fileNameFieldValue(token: FileNameToken, value: string | undefined, style: FileNameStyle): string {
    const raw = (value ?? '').trim();
    if (!raw) return '';
    if (CODE_TOKENS.has(token)) return raw.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    return style === 'slug' ? slugifyFileText(raw) : asTypedText(raw);
}

/** Ends a name may not start or finish with (Windows drops trailing dots and spaces; a leading dot hides the file). */
const trimEnds = (value: string): string => value.replace(/^[\s._-]+|[\s._-]+$/g, '');

/**
 * The name (without `.pdf`) `format` gives a record of `document` with `values`. Never empty, never a path: falls
 * back to the document's word when nothing is left.
 */
export function buildFileName(document: FileNameDocument, format: FileNameFormat, values: FileNameValues): string {
    let out = '';
    let pendingJoiner: string | null = null;
    for (const part of parsePattern(format.pattern)) {
        let piece: string;
        if (part.kind === 'text') {
            if (JOINER.test(part.text)) {
                // Kept only between two parts that have something to show.
                if (out && pendingJoiner === null) pendingJoiner = part.text;
                continue;
            }
            piece = part.text.replace(/[{}]/g, '').replace(ILLEGAL_ALL, '-');
        } else {
            piece = (FILE_NAME_TOKENS as readonly string[]).includes(part.token) ? fileNameFieldValue(part.token as FileNameToken, values[part.token as FileNameToken], format.style) : '';
        }
        if (!piece) continue;
        if (out && pendingJoiner !== null) out += pendingJoiner;
        pendingJoiner = null;
        out += piece;
    }
    let name = trimEnds(out.replace(/\s+/g, ' '));
    name = trimEnds(cut(name, FILE_NAME_MAX_LENGTH));
    if (RESERVED.test(name)) name = `${name}_`;
    return name || FILE_NAME_DOCUMENT_INFO[document].fallback;
}
