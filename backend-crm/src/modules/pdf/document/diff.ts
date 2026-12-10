import { blockName, sectionName } from './defaults.js';
import type { Band, Block, PdfDocument, Section, Theme } from './schema.js';
import { BANDS } from './schema.js';

/**
 * What changed between two versions of a template (CRM-367: version history › Compare), as a list a person can read:
 * page setup, theme and company details, then each band's sections and blocks in document order. Sections and blocks
 * are matched by id, so an edited block reads as "changed", not as removed and added.
 */

export type DocumentChangeArea = 'Page' | 'Theme' | 'Header' | 'Body' | 'Footer';
export type DocumentChangeKind = 'added' | 'removed' | 'changed' | 'moved';

export interface DocumentChange {
    area: DocumentChangeArea;
    kind: DocumentChangeKind;
    /** What changed: a setting ("Top margin") or an element ("Section 2", "Title: Quotation"). */
    label: string;
    /** `from → to` for a setting; the parts of an element that changed ("content, style"); where a moved element went. */
    detail?: string;
}

const BAND_AREA: Record<Band, DocumentChangeArea> = { header: 'Header', body: 'Body', footer: 'Footer' };

const MARGIN_LABELS: [keyof PdfDocument['page']['margins'], string][] = [
    ['top', 'Top margin'],
    ['right', 'Right margin'],
    ['bottom', 'Bottom margin'],
    ['left', 'Left margin'],
    ['header', 'Header offset'],
    ['footer', 'Footer offset'],
];

const THEME_LABELS: [keyof Theme, string, string?][] = [
    ['accentColor', 'Accent colour'],
    ['textColor', 'Text colour'],
    ['fontSize', 'Font size', 'pt'],
    ['lineHeight', 'Line height'],
    ['logoAssetKey', 'Logo'],
    ['companyName', 'Company name'],
    ['companyAddress', 'Company address'],
    ['companyPhone', 'Company phone'],
    ['companyEmail', 'Company email'],
    ['companyGstin', 'Company GSTIN'],
    ['companyWebsite', 'Company website'],
];

const short = (value: unknown): string => {
    if (value === undefined || value === null || value === '') return '(none)';
    const text = String(value).replace(/\s+/g, ' ');
    return text.length > 40 ? `${text.slice(0, 40)}…` : text;
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** `hideIfEmpty` → `hide if empty`. */
const words = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

/** Ids of `common` (in the new order) that left their old relative order: all but a longest increasing run. */
function movedIds(oldOrder: string[], newOrder: string[]): Set<string> {
    const oldIndex = new Map(oldOrder.map((id, i) => [id, i]));
    const seq = newOrder.filter((id) => oldIndex.has(id));
    // Longest increasing subsequence of old positions (O(n²): a band holds at most 100 sections, a column 60 blocks).
    const len = seq.map(() => 1);
    const prev = seq.map(() => -1);
    for (let i = 0; i < seq.length; i++) {
        for (let j = 0; j < i; j++) {
            if ((oldIndex.get(seq[j]) as number) < (oldIndex.get(seq[i]) as number) && len[j] + 1 > len[i]) {
                len[i] = len[j] + 1;
                prev[i] = j;
            }
        }
    }
    const keep = new Set<string>();
    let at = len.indexOf(Math.max(0, ...len));
    while (at >= 0) {
        keep.add(seq[at]);
        at = prev[at];
    }
    return new Set(seq.filter((id) => !keep.has(id)));
}

interface SectionAt {
    band: Band;
    index: number;
    section: Section;
}

interface BlockAt {
    band: Band;
    /** `sectionId:columnIndex` */
    container: string;
    sectionNo: number;
    columnNo: number;
    block: Block;
}

function sectionsOf(doc: PdfDocument): Map<string, SectionAt> {
    const map = new Map<string, SectionAt>();
    for (const band of BANDS) doc[band].forEach((section, index) => map.set(section.id, { band, index, section }));
    return map;
}

function blocksOf(doc: PdfDocument): Map<string, BlockAt> {
    const map = new Map<string, BlockAt>();
    for (const band of BANDS) {
        doc[band].forEach((section, s) =>
            section.columns.forEach((column, c) => column.blocks.forEach((block) => map.set(block.id, { band, container: `${section.id}:${c}`, sectionNo: s + 1, columnNo: c + 1, block }))),
        );
    }
    return map;
}

const sectionLabel = (at: SectionAt): string => `${sectionName(at.section, at.index)} (${at.section.name ? `section ${at.index + 1}, ` : ''}${at.section.columns.length} column${at.section.columns.length === 1 ? '' : 's'})`;
const placeOf = (at: BlockAt, doc: PdfDocument): string => {
    const columns = doc[at.band][at.sectionNo - 1]?.columns.length ?? 1;
    return `${BAND_AREA[at.band].toLowerCase()} section ${at.sectionNo}${columns > 1 ? `, column ${at.columnNo}` : ''}`;
};

function blockChanges(before: Block, after: Block): string[] {
    const parts: string[] = [];
    if (before.type !== after.type) return ['type'];
    const a = before.props as Record<string, unknown>;
    const b = after.props as Record<string, unknown>;
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])]) {
        if (!same(a[key], b[key])) parts.push(key === 'content' ? 'content' : words(key));
    }
    if (!same(before.style, after.style)) parts.push('style');
    if (!same(before.hideIfEmpty, after.hideIfEmpty)) parts.push('hide if empty');
    if (!same(before.name, after.name)) parts.push('name');
    return parts;
}

export function diffDocuments(before: PdfDocument, after: PdfDocument): DocumentChange[] {
    const changes: DocumentChange[] = [];
    const setting = (area: DocumentChangeArea, label: string, from: unknown, to: unknown, unit = '') => {
        if (same(from, to)) return;
        const fmt = (v: unknown) => (v === undefined || v === null || v === '' ? '(none)' : `${short(v)}${unit}`);
        changes.push({ area, kind: 'changed', label, detail: `${fmt(from)} → ${fmt(to)}` });
    };

    // Page setup
    setting('Page', 'Page size', before.page.size, after.page.size);
    setting('Page', 'Orientation', before.page.orientation, after.page.orientation);
    for (const [key, label] of MARGIN_LABELS) setting('Page', label, before.page.margins[key], after.page.margins[key], ' mm');
    setting('Page', 'Show header on', before.page.headerOn === 'firstPage' ? 'First page' : 'Every page', after.page.headerOn === 'firstPage' ? 'First page' : 'Every page');

    // Theme and company details (a logo key means little to a person: only that it changed)
    for (const [key, label, unit] of THEME_LABELS) {
        if (key === 'logoAssetKey') {
            const from = before.theme.logoAssetKey;
            const to = after.theme.logoAssetKey;
            if (from !== to) changes.push({ area: 'Theme', kind: !from ? 'added' : !to ? 'removed' : 'changed', label });
            continue;
        }
        setting('Theme', label, before.theme[key], after.theme[key], unit ? ` ${unit}` : '');
    }

    const oldSections = sectionsOf(before);
    const newSections = sectionsOf(after);
    const oldBlocks = blocksOf(before);
    const newBlocks = blocksOf(after);

    for (const band of BANDS) {
        const area = BAND_AREA[band];
        const moved = movedIds(
            before[band].map((s) => s.id),
            after[band].map((s) => s.id),
        );
        // Sections that left this band (or were deleted), in their old order.
        for (const old of before[band]) {
            const now = newSections.get(old.id);
            if (!now) changes.push({ area, kind: 'removed', label: sectionLabel(oldSections.get(old.id) as SectionAt) });
        }
        after[band].forEach((section, index) => {
            const at: SectionAt = { band, index, section };
            const was = oldSections.get(section.id);
            if (!was) {
                changes.push({ area, kind: 'added', label: sectionLabel(at) });
            } else {
                if (was.band !== band) changes.push({ area, kind: 'moved', label: sectionLabel(at), detail: `from the ${BAND_AREA[was.band].toLowerCase()}` });
                else if (moved.has(section.id)) changes.push({ area, kind: 'moved', label: sectionLabel(at), detail: `was section ${was.index + 1}` });
                const parts: string[] = [];
                if (!same(was.section.columns.map((c) => c.widthPct), section.columns.map((c) => c.widthPct))) parts.push('columns');
                if (!same(was.section.style, section.style)) parts.push('style');
                if (!same(was.section.columns.map((c) => c.style), section.columns.map((c) => c.style))) parts.push('column style');
                if (!same(was.section.name, section.name)) parts.push('name');
                if (parts.length) changes.push({ area, kind: 'changed', label: sectionLabel(at), detail: parts.join(', ') });
            }
            // Blocks of this section, column by column.
            section.columns.forEach((column, c) => {
                const container = `${section.id}:${c}`;
                const oldOrder = [...oldBlocks.values()].filter((b) => b.container === container).map((b) => b.block.id);
                const movedInColumn = movedIds(
                    oldOrder,
                    column.blocks.map((b) => b.id),
                );
                column.blocks.forEach((block) => {
                    const now = newBlocks.get(block.id) as BlockAt;
                    const prior = oldBlocks.get(block.id);
                    if (!prior) {
                        changes.push({ area, kind: 'added', label: blockName(block), detail: `in ${placeOf(now, after)}` });
                        return;
                    }
                    if (prior.container !== container) changes.push({ area, kind: 'moved', label: blockName(block), detail: `from ${placeOf(prior, before)} to ${placeOf(now, after)}` });
                    else if (movedInColumn.has(block.id)) changes.push({ area, kind: 'moved', label: blockName(block), detail: 'within its column' });
                    const parts = blockChanges(prior.block, block);
                    if (parts.length) changes.push({ area, kind: 'changed', label: blockName(block), detail: parts.join(', ') });
                });
            });
        });
        // Blocks deleted from sections that are still there (those of a deleted section go with its "removed").
        for (const gone of oldBlocks.values()) {
            if (gone.band !== band || newBlocks.has(gone.block.id) || !newSections.has(gone.container.split(':')[0])) continue;
            changes.push({ area, kind: 'removed', label: blockName(gone.block), detail: `from ${placeOf(gone, before)}` });
        }
    }
    return changes;
}
