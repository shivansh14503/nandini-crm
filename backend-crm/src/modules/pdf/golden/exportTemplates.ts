import { LEGACY_THEME_GST_KEY } from '../document/upgrades.js';

/**
 * Pure part of `npm run pdf:export-templates` (scripts/exportPdfTemplates.ts, CRM-365): turns stored template / saved
 * item rows into golden corpus files. The stored JSON is kept as it is (not upgraded), so the corpus walks the same
 * upgrade path the server does. Company details and typed text are blanked out unless asked not to, so the files can
 * live in the repository: the renderer is tested on the structure and styles, not on the words.
 */

/** Theme company details → neutral values (only the ones that are filled in, so "hide when empty" paths stay the same). */
const THEME_PLACEHOLDERS: Record<string, string> = {
    companyName: 'Example Company Pvt. Ltd.',
    companyAddress: 'Plot 1, Example Industrial Estate\nExample City - 000000',
    companyPhone: '+91 00000 00000',
    companyEmail: 'info@example.com',
    companyGstNumber: '00AAAAA0000A0Z0',
    // A row saved before CRM-573 still names it the old way (stored JSON is exported as it is).
    [LEGACY_THEME_GST_KEY]: '00AAAAA0000A0Z0',
    companyWebsite: 'www.example.com',
};

/** Props an admin types words into: rich text runs and every short label / title / caption. */
const FREE_TEXT_KEYS = new Set(['text', 'label', 'title', 'emptyText', 'caption', 'alt']);

/** Same length and shape (case, digits, spaces, punctuation), no words: `Rs. 5,000 only` → `Xx. 0,000 xxxx`. */
export const scrambleText = (value: string): string => value.replace(/[a-z]/g, 'x').replace(/[A-Z]/g, 'X').replace(/[0-9]/g, '0');

function scrub(node: unknown, key: string | null): unknown {
    if (typeof node === 'string') return key !== null && FREE_TEXT_KEYS.has(key) ? scrambleText(node) : node;
    if (Array.isArray(node)) return node.map((item) => scrub(item, key));
    if (!node || typeof node !== 'object') return node;
    return Object.fromEntries(
        Object.entries(node).map(([k, v]) => {
            if (k === 'theme' && v && typeof v === 'object') {
                const theme = { ...(v as Record<string, unknown>) };
                for (const [field, placeholder] of Object.entries(THEME_PLACEHOLDERS)) if (typeof theme[field] === 'string' && theme[field]) theme[field] = placeholder;
                return [k, theme];
            }
            return [k, scrub(v, k)];
        }),
    );
}

export interface StoredTemplateRow {
    name: string;
    documentJson: string;
}

export interface StoredSavedItemRow {
    name: string;
    contentJson: string;
}

export interface CorpusFile {
    fileName: string;
    json: string;
}

const slug = (name: string): string =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'untitled';

/** Rows → corpus files (`user-template-…json`, `user-saved-…json`); `keepText` keeps company details and typed words. */
export function toCorpusFiles(templates: StoredTemplateRow[], savedItems: StoredSavedItemRow[], options: { keepText?: boolean } = {}): CorpusFile[] {
    const used = new Set<string>();
    const fileNameFor = (prefix: string, name: string): string => {
        const base = `${prefix}-${slug(name)}`;
        let fileName = `${base}.json`;
        for (let n = 2; used.has(fileName); n++) fileName = `${base}-${n}.json`;
        used.add(fileName);
        return fileName;
    };
    const clean = (value: unknown) => (options.keepText ? value : scrub(value, null));
    const files: CorpusFile[] = [];
    templates.forEach((row, i) => {
        const name = options.keepText ? row.name : `Template ${i + 1}`;
        files.push({ fileName: fileNameFor('user-template', name), json: `${JSON.stringify({ name, kind: 'template', document: clean(JSON.parse(row.documentJson)) }, null, 2)}\n` });
    });
    savedItems.forEach((row, i) => {
        const name = options.keepText ? row.name : `Saved item ${i + 1}`;
        files.push({ fileName: fileNameFor('user-saved', name), json: `${JSON.stringify({ name, kind: 'savedItem', content: clean(JSON.parse(row.contentJson)) }, null, 2)}\n` });
    });
    return files;
}
