import { blockName, sectionName } from './defaults.js';
import { DEFAULT_PDF_FONT, PDF_FONTS } from './fonts.js';
import { TEXT_STYLE_KEYS, TEXT_STYLE_LABELS } from './textStyles.js';
import type { Band, Block, Column, PdfDocument, Section, Theme } from './schema.js';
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
    ['minLines', 'Fewest lines at a page edge'],
    ['logoAssetKey', 'Logo'],
    ['sealAssetKey', 'Seal'],
    ['companyName', 'Company name'],
    ['companyAddress', 'Company address'],
    ['companyPhone', 'Company phone'],
    ['companyEmail', 'Company email'],
    ['companyGstNumber', 'Company GST Number'],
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
    /** The column it sits in: `<id of the section or Columns block that has the column>:<column index>`. */
    container: string;
    /** That column in words: "body section 2, column 1", then "› Columns, column 2" for each Columns block it is inside. */
    place: string;
    block: Block;
}

function sectionsOf(doc: PdfDocument): Map<string, SectionAt> {
    const map = new Map<string, SectionAt>();
    for (const band of BANDS) doc[band].forEach((section, index) => map.set(section.id, { band, index, section }));
    return map;
}

/** Every block of the document by id, those inside Columns blocks included. */
function blocksOf(doc: PdfDocument): Map<string, BlockAt> {
    const map = new Map<string, BlockAt>();
    const add = (band: Band, ownerId: string, ownerPlace: string, columns: readonly Column[]) =>
        columns.forEach((column, c) => {
            const place = `${ownerPlace}${columns.length > 1 ? `, column ${c + 1}` : ''}`;
            for (const block of column.blocks) {
                map.set(block.id, { band, container: `${ownerId}:${c}`, place, block });
                if (block.type === 'columns') add(band, block.id, `${place} › ${blockName(block)}`, block.props.columns);
            }
        });
    for (const band of BANDS) doc[band].forEach((section, s) => add(band, section.id, `${BAND_AREA[band].toLowerCase()} section ${s + 1}`, section.columns));
    return map;
}

const sectionLabel = (at: SectionAt): string => `${sectionName(at.section, at.index)} (${at.section.name ? `section ${at.index + 1}, ` : ''}${at.section.columns.length} column${at.section.columns.length === 1 ? '' : 's'})`;

/** A row of columns (a section's, or a Columns block's) compared by itself: the blocks in them are compared one by one. */
const widthsChanged = (before: readonly Column[], after: readonly Column[]): boolean => !same(before.map((c) => c.widthPct), after.map((c) => c.widthPct));
const columnStylesChanged = (before: readonly Column[], after: readonly Column[]): boolean => !same(before.map((c) => c.style), after.map((c) => c.style));

function blockChanges(before: Block, after: Block): string[] {
    const parts: string[] = [];
    if (before.type !== after.type) return ['type'];
    if (before.type === 'columns' && after.type === 'columns') {
        if (widthsChanged(before.props.columns, after.props.columns)) parts.push('columns');
        if (columnStylesChanged(before.props.columns, after.props.columns)) parts.push('column style');
    } else {
        const a = before.props as Record<string, unknown>;
        const b = after.props as Record<string, unknown>;
        for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])]) {
            if (!same(a[key], b[key])) parts.push(key === 'content' ? 'content' : words(key));
        }
    }
    if (!same(before.style, after.style)) parts.push('style');
    if (!same(before.hideIfEmpty, after.hideIfEmpty)) parts.push('hide if empty');
    if (!same(before.showWhen, after.showWhen)) parts.push('show / hide rule');
    if (!same(before.name, after.name)) parts.push('name');
    if (before.locked !== after.locked) parts.push(after.locked ? 'locked' : 'unlocked');
    if (before.synced?.itemId !== after.synced?.itemId) parts.push(after.synced ? 'synced with the library' : 'detached from the library');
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
        if (key === 'logoAssetKey' || key === 'sealAssetKey') {
            const from = before.theme[key];
            const to = after.theme[key];
            if (from !== to) changes.push({ area: 'Theme', kind: !from ? 'added' : !to ? 'removed' : 'changed', label });
            continue;
        }
        setting('Theme', label, before.theme[key], after.theme[key], unit ? ` ${unit}` : '');
    }
    const oldPalette = new Map((before.theme.palette ?? []).map((c) => [c.id, c]));
    const newPalette = new Map((after.theme.palette ?? []).map((c) => [c.id, c]));
    for (const [id, color] of newPalette) {
        const was = oldPalette.get(id);
        if (!was) changes.push({ area: 'Theme', kind: 'added', label: `Brand colour “${color.name}”`, detail: color.color });
        else if (was.name !== color.name || was.color !== color.color) changes.push({ area: 'Theme', kind: 'changed', label: `Brand colour “${was.name}”`, detail: [was.name !== color.name ? `renamed “${color.name}”` : '', was.color !== color.color ? `${was.color} → ${color.color}` : ''].filter(Boolean).join(', ') });
    }
    for (const [id, color] of oldPalette) if (!newPalette.has(id)) changes.push({ area: 'Theme', kind: 'removed', label: `Brand colour “${color.name}”` });
    for (const key of TEXT_STYLE_KEYS) {
        const from = before.theme.textStyles?.[key];
        const to = after.theme.textStyles?.[key];
        if (JSON.stringify(from) === JSON.stringify(to)) continue;
        changes.push({ area: 'Theme', kind: 'changed', label: `Text style “${TEXT_STYLE_LABELS[key]}”`, detail: !to ? 'back to its default' : undefined });
    }
    const brandingOf = (theme: Theme) => (theme.ownBranding ? 'This template’s' : 'The issuing company’s');
    setting('Theme', 'Logo, seal and accent colour', brandingOf(before.theme), brandingOf(after.theme));
    const bodyFont = (theme: Theme) => PDF_FONTS[theme.fonts?.body ?? DEFAULT_PDF_FONT].label;
    const headingFont = (theme: Theme) => (theme.fonts?.heading ? PDF_FONTS[theme.fonts.heading].label : 'Same as body');
    setting('Theme', 'Body font', bodyFont(before.theme), bodyFont(after.theme));
    setting('Theme', 'Heading font', headingFont(before.theme), headingFont(after.theme));
    const letterheadOf = (theme: Theme) => (!theme.letterhead ? undefined : theme.letterhead.pages === 'first' ? 'First page' : 'Every page');
    if (!same(before.theme.letterhead, after.theme.letterhead)) {
        const from = letterheadOf(before.theme);
        const to = letterheadOf(after.theme);
        changes.push({ area: 'Theme', kind: !from ? 'added' : !to ? 'removed' : 'changed', label: 'Letterhead', detail: from && to && from !== to ? `${from} → ${to}` : undefined });
    }
    if (!same(before.theme.watermark, after.theme.watermark)) {
        const from = before.theme.watermark?.text;
        const to = after.theme.watermark?.text;
        changes.push({ area: 'Theme', kind: !from ? 'added' : !to ? 'removed' : 'changed', label: 'Watermark', detail: to && from !== to ? `“${to}”` : undefined });
    }

    const oldSections = sectionsOf(before);
    const newSections = sectionsOf(after);
    const oldBlocks = blocksOf(before);
    const newBlocks = blocksOf(after);

    for (const band of BANDS) {
        const area = BAND_AREA[band];
        /**
         * The blocks of a section's or Columns block's columns, column by column, then those inside each Columns block.
         * The new blocks of a new section or Columns block come with its own "added".
         */
        const compareBlocks = (ownerId: string, columns: readonly Column[], ownerIsNew: boolean) =>
            columns.forEach((column, c) => {
                const container = `${ownerId}:${c}`;
                const oldOrder = [...oldBlocks.values()].filter((b) => b.container === container).map((b) => b.block.id);
                const movedInColumn = movedIds(
                    oldOrder,
                    column.blocks.map((b) => b.id),
                );
                column.blocks.forEach((block) => {
                    const now = newBlocks.get(block.id) as BlockAt;
                    const prior = oldBlocks.get(block.id);
                    if (!prior) {
                        if (!ownerIsNew) changes.push({ area, kind: 'added', label: blockName(block), detail: `in ${now.place}` });
                    } else {
                        if (prior.container !== container) changes.push({ area, kind: 'moved', label: blockName(block), detail: `from ${prior.place} to ${now.place}` });
                        else if (movedInColumn.has(block.id)) changes.push({ area, kind: 'moved', label: blockName(block), detail: 'within its column' });
                        const parts = blockChanges(prior.block, block);
                        if (parts.length) changes.push({ area, kind: 'changed', label: blockName(block), detail: parts.join(', ') });
                    }
                    if (block.type === 'columns') compareBlocks(block.id, block.props.columns, !prior);
                });
            });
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
                if (widthsChanged(was.section.columns, section.columns)) parts.push('columns');
                if (!same(was.section.style, section.style)) parts.push('style');
                if (!same(was.section.showWhen, section.showWhen)) parts.push('show / hide rule');
                if (was.section.pages !== section.pages) parts.push('pages it prints on');
                if (was.section.locked !== section.locked) parts.push(section.locked ? 'locked' : 'unlocked');
                if (was.section.synced?.itemId !== section.synced?.itemId) parts.push(section.synced ? 'synced with the library' : 'detached from the library');
                if (columnStylesChanged(was.section.columns, section.columns)) parts.push('column style');
                if (!same(was.section.name, section.name)) parts.push('name');
                if (parts.length) changes.push({ area, kind: 'changed', label: sectionLabel(at), detail: parts.join(', ') });
            }
            compareBlocks(section.id, section.columns, !was);
        });
        // Blocks deleted from a section or Columns block that is still there (those of a deleted one go with its "removed").
        for (const gone of oldBlocks.values()) {
            const owner = gone.container.slice(0, gone.container.lastIndexOf(':'));
            if (gone.band !== band || newBlocks.has(gone.block.id) || !(newSections.has(owner) || newBlocks.has(owner))) continue;
            changes.push({ area, kind: 'removed', label: blockName(gone.block), detail: `from ${gone.place}` });
        }
    }
    return changes;
}
