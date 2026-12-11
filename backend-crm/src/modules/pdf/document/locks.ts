import { blockName, sectionName } from './defaults.js';
import { BANDS, type Block, type Column, type PdfDocument, type Section } from './schema.js';

/**
 * Locked parts (CRM-430). A section or block with `locked: true` can't be changed, moved by drag, resized or deleted
 * in the builder until someone unlocks it; everything inside it is locked with it. It is a guard against accidents,
 * not a permission: anyone who can edit the template can unlock it. Printing ignores it.
 *
 * The builder applies every edit, then refuses it when `lockViolation` finds a locked part it changed or removed, so
 * no tool on the page or in the panel can get round a lock. Moving other parts around a locked one is fine.
 */

interface LockedPart {
    id: string;
    name: string;
    value: Section | Block;
}

function lockedBlocksIn(columns: readonly Column[], into: LockedPart[]): void {
    for (const column of columns) {
        for (const block of column.blocks) {
            // A locked block covers what is inside it: no need to look further in.
            if (block.locked) into.push({ id: block.id, name: blockName(block), value: block });
            else if (block.type === 'columns') lockedBlocksIn(block.props.columns, into);
        }
    }
}

/** The outermost locked sections and blocks of the document. */
export function lockedParts(doc: PdfDocument): LockedPart[] {
    const parts: LockedPart[] = [];
    for (const band of BANDS) {
        doc[band].forEach((section, index) => {
            if (section.locked) parts.push({ id: section.id, name: sectionName(section, index), value: section });
            else lockedBlocksIn(section.columns, parts);
        });
    }
    return parts;
}

function partById(doc: PdfDocument, id: string): Section | Block | undefined {
    const inColumns = (columns: readonly Column[]): Block | undefined => {
        for (const column of columns) {
            for (const block of column.blocks) {
                if (block.id === id) return block;
                const inner = block.type === 'columns' ? inColumns(block.props.columns) : undefined;
                if (inner) return inner;
            }
        }
        return undefined;
    };
    for (const band of BANDS) {
        for (const section of doc[band]) {
            if (section.id === id) return section;
            const block = inColumns(section.columns);
            if (block) return block;
        }
    }
    return undefined;
}

/** Same content: the same object (edits copy only what they change), else the same JSON. */
const unchanged = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * The name of a locked part of `before` that `after` changed or removed, or null. Unlocking is the one change a locked
 * part takes (the part is no longer locked in `after`).
 */
export function lockViolation(before: PdfDocument, after: PdfDocument): string | null {
    if (before === after) return null;
    for (const part of lockedParts(before)) {
        const now = partById(after, part.id);
        if (!now) return part.name;
        if (now.locked && !unchanged(part.value, now)) return part.name;
    }
    return null;
}

/** The section or block is locked, or sits in a locked section or Columns block. */
export function isLocked(doc: PdfDocument, id: string): boolean {
    const inColumns = (columns: readonly Column[], lockedAbove: boolean): boolean | undefined => {
        for (const column of columns) {
            for (const block of column.blocks) {
                const locked = lockedAbove || Boolean(block.locked);
                if (block.id === id) return locked;
                const inner = block.type === 'columns' ? inColumns(block.props.columns, locked) : undefined;
                if (inner !== undefined) return inner;
            }
        }
        return undefined;
    };
    for (const band of BANDS) {
        for (const section of doc[band]) {
            if (section.id === id) return Boolean(section.locked);
            const found = inColumns(section.columns, Boolean(section.locked));
            if (found !== undefined) return found;
        }
    }
    return false;
}

/** The column sits in a locked section or Columns block (nothing can be added to it, moved in or out of it). */
export function isColumnLocked(doc: PdfDocument, columnId: string): boolean {
    const inColumns = (columns: readonly Column[], lockedAbove: boolean): boolean | undefined => {
        for (const column of columns) {
            if (column.id === columnId) return lockedAbove;
            for (const block of column.blocks) {
                const inner = block.type === 'columns' ? inColumns(block.props.columns, lockedAbove || Boolean(block.locked)) : undefined;
                if (inner !== undefined) return inner;
            }
        }
        return undefined;
    };
    for (const band of BANDS) {
        for (const section of doc[band]) {
            const found = inColumns(section.columns, Boolean(section.locked));
            if (found !== undefined) return found;
        }
    }
    return false;
}
