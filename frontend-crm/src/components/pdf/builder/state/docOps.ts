import {
    BANDS,
    BLOCK_BANDS,
    BLOCK_LABELS,
    blocksIn,
    cloneBlock,
    cloneSection,
    COLUMNS_LIMITS,
    fitsColumnLevel,
    newId,
    normalizeWidths,
    type Band,
    type Block,
    type BlockOf,
    type Column,
    type PdfDocument,
    type Section,
} from '@/lib/pdf-document';

/**
 * Pure lookups and in-place mutations of a PdfDocument draft (callers run them inside immer's `produce`).
 * Ids are unique across the whole document, so everything is addressed by id. Columns and blocks are found wherever
 * they sit: in a section's columns, or in those of a Columns block (Jira CRM-404).
 */

export type Selection =
    | { kind: 'section'; id: string }
    | { kind: 'column'; id: string }
    | { kind: 'block'; id: string };

export interface SectionLocation {
    band: Band;
    index: number;
    section: Section;
}

export interface ColumnLocation extends SectionLocation {
    /** The columns it sits among: the section's, or those of the Columns block it belongs to. */
    siblings: Column[];
    columnIndex: number;
    column: Column;
    /** The Columns blocks it is inside, outermost first; none for a section's column. */
    ancestors: BlockOf<'columns'>[];
}

export interface BlockLocation extends ColumnLocation {
    blockIndex: number;
    block: Block;
}

/** The Columns block a column belongs to; null for a section's column. */
export const columnParent = (at: ColumnLocation): BlockOf<'columns'> | null => at.ancestors[at.ancestors.length - 1] ?? null;

/** 1 for a section's column, 2 for a column of a Columns block in it, and so on (the schema stops at `COLUMNS_LIMITS.depth`). */
export const columnLevel = (at: ColumnLocation): number => at.ancestors.length + 1;

export function findSection(doc: PdfDocument, id: string): SectionLocation | null {
    for (const band of BANDS) {
        const index = doc[band].findIndex((s) => s.id === id);
        if (index >= 0) return { band, index, section: doc[band][index] };
    }
    return null;
}

/** The first column, in document order, that `match` answers for: a section's columns, then those of the Columns blocks in each. */
function findInColumns<T>(section: SectionLocation, siblings: Column[], ancestors: BlockOf<'columns'>[], match: (at: ColumnLocation) => T | null): T | null {
    for (let columnIndex = 0; columnIndex < siblings.length; columnIndex++) {
        const column = siblings[columnIndex];
        const found = match({ ...section, siblings, columnIndex, column, ancestors });
        if (found) return found;
        for (const block of column.blocks) {
            const deeper = block.type === 'columns' ? findInColumns(section, block.props.columns, [...ancestors, block], match) : null;
            if (deeper) return deeper;
        }
    }
    return null;
}

function findInDocument<T>(doc: PdfDocument, match: (at: ColumnLocation) => T | null): T | null {
    for (const band of BANDS) {
        for (let index = 0; index < doc[band].length; index++) {
            const section = doc[band][index];
            const found = findInColumns({ band, index, section }, section.columns, [], match);
            if (found) return found;
        }
    }
    return null;
}

export function findColumn(doc: PdfDocument, id: string): ColumnLocation | null {
    return findInDocument(doc, (at) => (at.column.id === id ? at : null));
}

export function findBlock(doc: PdfDocument, id: string): BlockLocation | null {
    return findInDocument(doc, (at): BlockLocation | null => {
        const blockIndex = at.column.blocks.findIndex((b) => b.id === id);
        return blockIndex >= 0 ? { ...at, blockIndex, block: at.column.blocks[blockIndex] } : null;
    });
}

/** The columns of a section or of a Columns block, by its id. */
export function columnsOf(doc: PdfDocument, ownerId: string): Column[] | null {
    const section = findSection(doc, ownerId);
    if (section) return section.section.columns;
    const block = findBlock(doc, ownerId)?.block;
    return block?.type === 'columns' ? block.props.columns : null;
}

export const BAND_LABELS: Record<Band, string> = { header: 'Header', body: 'Body', footer: 'Footer' };

/** Whether a block of this type may live in the band. */
export const blockAllowedIn = (type: Block['type'], band: Band): boolean => {
    const allowed = BLOCK_BANDS[type];
    return !allowed || allowed.includes(band);
};

/** The first of these blocks, or of the blocks inside them, that may not live in the band. */
export function blockedIn(blocks: readonly Block[], band: Band): Block | undefined {
    return blocks.flatMap((block) => (block.type === 'columns' ? [block, ...blocksIn(block.props.columns)] : [block])).find((block) => !blockAllowedIn(block.type, band));
}

/** The message for a block that may not live in a band (`blockedIn`). */
export const bandProblem = (blocked: Block, band: Band): string => `A ${BLOCK_LABELS[blocked.type]} block can't be placed in the ${BAND_LABELS[band].toLowerCase()}.`;

export const TOO_DEEP_MESSAGE = `Columns can sit inside columns ${COLUMNS_LIMITS.depth} levels deep at most.`;

/** Why a block can't go into this column, in words for the admin; null when it can. */
export function placeProblem(block: Block, to: ColumnLocation): string | null {
    const blocked = blockedIn([block], to.band);
    if (blocked) return bandProblem(blocked, to.band);
    return fitsColumnLevel(block, columnLevel(to)) ? null : TOO_DEEP_MESSAGE;
}

/** Whether the column is inside this block: a Columns block can't be moved into itself. */
export const columnInside = (at: ColumnLocation, blockId: string): boolean => at.ancestors.some((a) => a.id === blockId);

// ─── Sections ───────────────────────────────────────────────────────────────────

export function insertSection(doc: PdfDocument, band: Band, index: number, section: Section): void {
    doc[band].splice(Math.max(0, Math.min(index, doc[band].length)), 0, section);
}

/** Moves a section to `index` of `band` (index counted in the list without the moved section). */
export function moveSection(doc: PdfDocument, id: string, band: Band, index: number): void {
    const from = findSection(doc, id);
    if (!from) return;
    const [section] = doc[from.band].splice(from.index, 1);
    insertSection(doc, band, index, section);
}

export function removeSection(doc: PdfDocument, id: string): void {
    const at = findSection(doc, id);
    if (at) doc[at.band].splice(at.index, 1);
}

export function duplicateSection(doc: PdfDocument, id: string): string | null {
    const at = findSection(doc, id);
    if (!at) return null;
    const copy = cloneSection(at.section);
    doc[at.band].splice(at.index + 1, 0, copy);
    return copy.id;
}

/**
 * Sets the column count of a section or Columns block (`ownerId`), keeping existing columns' blocks (blocks of removed
 * columns move to the last kept one).
 */
export function setColumnWidths(doc: PdfDocument, ownerId: string, widths: number[]): void {
    const columns = columnsOf(doc, ownerId);
    if (!columns) return;
    const normalized = normalizeWidths(widths);
    while (columns.length > normalized.length) {
        const removed = columns.pop() as Column;
        columns[columns.length - 1].blocks.push(...removed.blocks);
    }
    while (columns.length < normalized.length) {
        columns.push({ id: newId('c'), widthPct: 0, style: {}, blocks: [] });
    }
    columns.forEach((c, i) => {
        c.widthPct = normalized[i];
    });
}

/**
 * Deletes a column together with its blocks. Its width goes to the neighbouring column (the one on the left,
 * else the one on the right) so the other columns keep their size. Deleting the only column deletes the section,
 * or the Columns block, it belongs to.
 */
export function removeColumn(doc: PdfDocument, id: string): void {
    const at = findColumn(doc, id);
    if (!at) return;
    const columns = at.siblings;
    if (columns.length <= 1) {
        const parent = columnParent(at);
        if (parent) removeBlock(doc, parent.id);
        else doc[at.band].splice(at.index, 1);
        return;
    }
    const [removed] = columns.splice(at.columnIndex, 1);
    const neighbour = columns[Math.max(0, at.columnIndex - 1)];
    neighbour.widthPct = Math.round((neighbour.widthPct + removed.widthPct) * 100) / 100;
}

/** Moves a column to `index` among the columns it sits with (index counted in the row without the moved column). */
export function moveColumn(doc: PdfDocument, id: string, index: number): boolean {
    const at = findColumn(doc, id);
    if (!at) return false;
    const to = Math.max(0, Math.min(index, at.siblings.length - 1));
    if (to === at.columnIndex) return false;
    const [column] = at.siblings.splice(at.columnIndex, 1);
    at.siblings.splice(to, 0, column);
    return true;
}

/** Resizes the boundary between column `i` and `i + 1` of a section or Columns block; `leftPct` is column i's new width. */
export function resizeColumnPair(doc: PdfDocument, ownerId: string, i: number, leftPct: number): void {
    const columns = columnsOf(doc, ownerId);
    if (!columns) return;
    const [a, b] = [columns[i], columns[i + 1]];
    if (!a || !b) return;
    const pair = a.widthPct + b.widthPct;
    const left = Math.round(Math.min(Math.max(leftPct, 5), pair - 5) * 100) / 100;
    a.widthPct = left;
    b.widthPct = Math.round((pair - left) * 100) / 100;
}

// ─── Blocks ─────────────────────────────────────────────────────────────────────

export function insertBlock(doc: PdfDocument, columnId: string, index: number, block: Block): boolean {
    const at = findColumn(doc, columnId);
    if (!at || placeProblem(block, at)) return false;
    at.column.blocks.splice(Math.max(0, Math.min(index, at.column.blocks.length)), 0, block);
    return true;
}

/** Moves a block to `index` of a column (index counted in the list without the moved block). */
export function moveBlock(doc: PdfDocument, id: string, columnId: string, index: number): boolean {
    const from = findBlock(doc, id);
    const to = findColumn(doc, columnId);
    if (!from || !to || columnInside(to, id) || placeProblem(from.block, to)) return false;
    const [block] = from.column.blocks.splice(from.blockIndex, 1);
    to.column.blocks.splice(Math.max(0, Math.min(index, to.column.blocks.length)), 0, block);
    return true;
}

export function removeBlock(doc: PdfDocument, id: string): void {
    const at = findBlock(doc, id);
    if (at) at.column.blocks.splice(at.blockIndex, 1);
}

export function duplicateBlock(doc: PdfDocument, id: string): string | null {
    const at = findBlock(doc, id);
    if (!at) return null;
    const copy = cloneBlock(at.block);
    at.column.blocks.splice(at.blockIndex + 1, 0, copy);
    return copy.id;
}

/** Longest name of a section or block (the schema's limit). */
export const LAYER_NAME_MAX = 60;

/** Names a section or block (Layers panel); an empty name goes back to the default one. Columns have no name. */
export function renameSelected(doc: PdfDocument, selection: Selection, name: string): void {
    const target = selection.kind === 'section' ? findSection(doc, selection.id)?.section : selection.kind === 'block' ? findBlock(doc, selection.id)?.block : null;
    if (!target) return;
    const text = name.replace(/\s+/g, ' ').trim().slice(0, LAYER_NAME_MAX);
    if (text) target.name = text;
    else delete target.name;
}

export function removeSelected(doc: PdfDocument, selection: Selection): void {
    if (selection.kind === 'section') removeSection(doc, selection.id);
    else if (selection.kind === 'block') removeBlock(doc, selection.id);
    else removeColumn(doc, selection.id);
}

// ─── Keyboard moves (Alt + arrow keys) ──────────────────────────────────────────

export type MoveKey = 'up' | 'down' | 'left' | 'right';

/** What a keyboard move did: `moved` is false at the end of the way; `note` tells the admin where it went, or why not. */
export interface KeyMove {
    moved: boolean;
    note?: string;
}

const STAYED: KeyMove = { moved: false };
const MOVED: KeyMove = { moved: true };

/** A section one place up or down its band, then into the band above / below when its blocks may print there. */
function stepSection(doc: PdfDocument, id: string, step: -1 | 1): KeyMove {
    const at = findSection(doc, id);
    if (!at) return STAYED;
    const next = at.index + step;
    if (next >= 0 && next < doc[at.band].length) {
        moveSection(doc, id, at.band, next);
        return MOVED;
    }
    const band = BANDS[BANDS.indexOf(at.band) + step] as Band | undefined;
    if (!band) return STAYED;
    const blocked = blockedIn(at.section.columns.flatMap((c) => c.blocks), band);
    if (blocked) return { moved: false, note: `This section has a ${BLOCK_LABELS[blocked.type]} block, which can't be placed in the ${BAND_LABELS[band].toLowerCase()}.` };
    moveSection(doc, id, band, step < 0 ? doc[band].length : 0);
    return { moved: true, note: `Moved to the ${BAND_LABELS[band].toLowerCase()}.` };
}

/**
 * A block one place up or down in document order: past the block next to it, or into a Columns block next to it (its
 * first column going down, its last going up); from the end of its column out of the Columns block it is in, or into
 * the next section of the band.
 */
function stepBlock(doc: PdfDocument, id: string, step: -1 | 1): KeyMove {
    const at = findBlock(doc, id);
    if (!at) return STAYED;
    const neighbour = at.column.blocks[at.blockIndex + step];
    if (neighbour) {
        const columns = neighbour.type === 'columns' ? neighbour.props.columns : [];
        const into = step > 0 ? columns[0] : columns[columns.length - 1];
        const to = into ? findColumn(doc, into.id) : null;
        if (to && !placeProblem(at.block, to)) return { moved: moveBlock(doc, id, to.column.id, step > 0 ? 0 : to.column.blocks.length) };
        return { moved: moveBlock(doc, id, at.column.id, at.blockIndex + step) };
    }
    const parent = columnParent(at);
    if (parent) {
        const outer = findBlock(doc, parent.id);
        return outer ? { moved: moveBlock(doc, id, outer.column.id, outer.blockIndex + (step > 0 ? 1 : 0)) } : STAYED;
    }
    const section = doc[at.band][at.index + step] as Section | undefined;
    if (!section) return STAYED;
    const into = step > 0 ? section.columns[0] : section.columns[section.columns.length - 1];
    return { moved: moveBlock(doc, id, into.id, step > 0 ? 0 : into.blocks.length) };
}

/** A block into the column to the left or right of its own, at the same place from the top. */
function shiftBlock(doc: PdfDocument, id: string, step: -1 | 1): KeyMove {
    const at = findBlock(doc, id);
    const to = at?.siblings[at.columnIndex + step];
    if (!at || !to) return STAYED;
    return { moved: moveBlock(doc, id, to.id, Math.min(at.blockIndex, to.blocks.length)) };
}

/**
 * Alt + arrow keys, the keyboard way of dragging: ↑ / ↓ move a section or block one place in document order, ← / →
 * move a block to the neighbouring column, and any of them moves a column one place along its row.
 */
export function moveSelectedByKey(doc: PdfDocument, selection: Selection, key: MoveKey): KeyMove {
    const step = key === 'up' || key === 'left' ? -1 : 1;
    if (selection.kind === 'column') {
        const at = findColumn(doc, selection.id);
        return at ? { moved: moveColumn(doc, selection.id, at.columnIndex + step) } : STAYED;
    }
    const vertical = key === 'up' || key === 'down';
    if (selection.kind === 'section') return vertical ? stepSection(doc, selection.id, step) : STAYED;
    return vertical ? stepBlock(doc, selection.id, step) : shiftBlock(doc, selection.id, step);
}

/** Whether the selected column or block is in these columns, at any depth. */
export function holdsSelection(columns: readonly Column[], selection: Selection | null): boolean {
    if (!selection || selection.kind === 'section') return false;
    return columns.some((c) => c.id === selection.id || c.blocks.some((b) => b.id === selection.id || (b.type === 'columns' && holdsSelection(b.props.columns, selection))));
}

/** The selection still points at something in the document. */
export function selectionExists(doc: PdfDocument, selection: Selection | null): boolean {
    if (!selection) return false;
    if (selection.kind === 'section') return findSection(doc, selection.id) !== null;
    if (selection.kind === 'column') return findColumn(doc, selection.id) !== null;
    return findBlock(doc, selection.id) !== null;
}
