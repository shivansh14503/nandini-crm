/**
 * Formatted long text (Jira CRM-383): the quotation's Payment Terms / Terms & Condition descriptions and the dropdown
 * templates that fill them keep bold, italic, underline, strikethrough and bullet / numbered lists. They are stored as
 * a small HTML subset (`<p>`, `<br>`, `<strong>`, `<em>`, `<u>`, `<s>`, `<ul>`, `<ol>`, `<li>`, no attributes), the
 * editor's own output. Plain text (values saved before, imports, the built-in templates) stays plain and keeps its
 * line breaks. Pure and dependency-free: shared by the API (saving, PDFs, exports) and, through
 * `npm run sync:pdf-document`, the frontend (editor, record views).
 */

const ALLOWED_TAGS: ReadonlySet<string> = new Set(['p', 'br', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li']);
const TAG_ALIASES: Readonly<Record<string, string>> = { b: 'strong', i: 'em', strike: 's', del: 's' };
/** Tags dropped with everything inside them. */
const DROPPED_WITH_CONTENT = /<(script|style|template|iframe|object|textarea|title|head)\b[\s\S]*?<\/\1\s*>/gi;
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;

/** Whether a stored value is formatted text (the HTML subset) rather than plain text. */
export function isFormattedText(value: unknown): boolean {
    return typeof value === 'string' && /^\s*<(p|ul|ol)[\s>]/i.test(value);
}

/** Text between tags, made safe: a stray `<` / `>` and an `&` that starts no entity are escaped. */
function safeText(text: string): string {
    return text.replace(/&(?!(#\d{1,7}|#x[0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Keeps only the allowed tags, without attributes (b / i / strike / del read as strong / em / s); any other tag is
 * dropped and its text kept, scripts and styles with their content. Safe to put in a page as HTML.
 */
export function sanitizeFormattedText(html: string): string {
    const source = html.replace(DROPPED_WITH_CONTENT, '');
    let out = '';
    let last = 0;
    for (const match of source.matchAll(TAG)) {
        out += safeText(source.slice(last, match.index));
        last = (match.index ?? 0) + match[0].length;
        if (!match[2]) continue;
        const raw = match[2].toLowerCase();
        const tag = TAG_ALIASES[raw] ?? raw;
        if (!ALLOWED_TAGS.has(tag)) continue;
        if (tag === 'br') out += match[1] ? '' : '<br>';
        else out += match[1] ? `</${tag}>` : `<${tag}>`;
    }
    return out + safeText(source.slice(last));
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
    return text.replace(/&(#\d{1,7}|#x[0-9a-fA-F]{1,6}|[a-zA-Z]+);/g, (whole, body: string) => {
        if (body[0] === '#') {
            const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
        }
        return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
    });
}

/**
 * The value as plain text: formatted text loses its styling, list items read "• item" / "1. item" (indented two
 * spaces per level) and paragraphs become lines. Plain text is returned as it is. For lists, exports, emails and
 * PDF fields that print text.
 */
export function formattedTextToPlain(value: string): string {
    if (!isFormattedText(value)) return value;
    const html = sanitizeFormattedText(value);
    const lists: { ordered: boolean; next: number }[] = [];
    let out = '';
    let last = 0;
    const newline = () => {
        if (out !== '' && !out.endsWith('\n')) out += '\n';
    };
    for (const match of html.matchAll(/<(\/?)(p|br|strong|em|u|s|ul|ol|li)>/g)) {
        out += decodeEntities(html.slice(last, match.index));
        last = (match.index ?? 0) + match[0].length;
        const [, closing, tag] = match;
        if (tag === 'br') out += '\n';
        else if (tag === 'p') {
            // A paragraph inside a list item continues the item's line.
            if (closing) newline();
            else if (!/(• |\d+\. )$/.test(out)) newline();
        } else if (tag === 'ul' || tag === 'ol') {
            if (closing) lists.pop();
            else {
                newline();
                lists.push({ ordered: tag === 'ol', next: 1 });
            }
        } else if (tag === 'li') {
            if (closing) newline();
            else {
                newline();
                const list = lists[lists.length - 1];
                const indent = '  '.repeat(Math.max(0, lists.length - 1));
                out += indent + (list?.ordered ? `${list.next++}. ` : '• ');
            }
        }
    }
    out += decodeEntities(html.slice(last));
    return out.replace(/\n{3,}/g, '\n\n').trim();
}

/** Plain text as formatted text (each line a paragraph), so an editor opening an older value keeps its lines. */
export function plainToFormattedText(text: string): string {
    if (isFormattedText(text)) return sanitizeFormattedText(text);
    if (!text) return '';
    const escape = (line: string) => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => `<p>${escape(line)}</p>`)
        .join('');
}

/**
 * What to store for a formatted text field: formatted text sanitized (and '' when it holds no text, e.g. the
 * editor's empty `<p></p>`), plain text as sent.
 */
export function normalizeFormattedText(value: string): string {
    if (!isFormattedText(value)) return value;
    const clean = sanitizeFormattedText(value);
    return formattedTextToPlain(clean).trim() === '' ? '' : clean;
}

/** Formatted text as HTML styled for print (PDF terms): paragraphs without margins, lists indented. */
export function formattedTextHtml(value: string): string {
    return sanitizeFormattedText(value)
        .replace(/<p>/g, '<p style="margin:0">')
        .replace(/<(ul|ol)>/g, '<$1 style="margin:0;padding-left:5mm">');
}
