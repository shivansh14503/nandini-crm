import { useMemo } from 'react';
import { cloneBlock, cloneSection, createSection, withPaletteColors } from '@/lib/pdf-document';
import { PDF_MODULE_LABELS } from '@/types/pdfTemplate.types';
import { useBuilder, useBuilderEnv } from './builderState';
import { readClip, writeClip } from './clipboard';
import {
    bandProblem,
    blockedIn,
    blockPastePlace,
    findBlock,
    findColumn,
    findSection,
    insertBlock,
    insertBlockAfter,
    insertSection,
    insertSectionAfter,
    placeProblemOf,
    removeAll,
    sectionPastePlace,
    selectedItems,
    type Selection,
} from './docOps';

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * What can be done to everything selected at once (CRM-411): delete, duplicate, copy, cut, and paste what was copied
 * (also from another template). One selected item is the simple case of the same actions.
 */
export function useSelectionActions() {
    const { doc, selection, also, edit } = useBuilder();
    const { module, readOnly, notify } = useBuilderEnv();
    const items = useMemo(() => selectedItems(doc, selection, also), [doc, selection, also]);
    const kind = selection?.kind;

    const selectAll = (ids: string[], of: 'section' | 'block'): { select: Selection; also: Selection[] } => ({
        select: { kind: of, id: ids[0] },
        also: ids.slice(1).map((id) => ({ kind: of, id })),
    });

    const remove = (): void => {
        if (items.length > 0 && !readOnly) edit((d) => removeAll(d, items), { select: null });
    };

    /** A copy of each selected section or block right after it; the copies become the selection. */
    const duplicate = (): void => {
        if (readOnly) return;
        if (kind === 'block') {
            const copies = items.flatMap((item) => {
                const at = findBlock(doc, item.id);
                return at ? [{ after: item.id, block: cloneBlock(at.block) }] : [];
            });
            if (copies.length > 0) edit((d) => copies.forEach((copy) => insertBlockAfter(d, copy.after, copy.block)), selectAll(copies.map((copy) => copy.block.id), 'block'));
        } else if (kind === 'section') {
            const copies = items.flatMap((item) => {
                const at = findSection(doc, item.id);
                return at ? [{ after: item.id, section: cloneSection(at.section) }] : [];
            });
            if (copies.length > 0) edit((d) => copies.forEach((copy) => insertSectionAfter(d, copy.after, copy.section)), selectAll(copies.map((copy) => copy.section.id), 'section'));
        }
    };

    /** False when there is nothing to copy (a column, or nothing selected) or the browser refused. */
    const copy = (): boolean => {
        const blocks = kind === 'block' ? items.flatMap((item) => findBlock(doc, item.id)?.block ?? []) : [];
        const sections = kind === 'section' ? items.flatMap((item) => findSection(doc, item.id)?.section ?? []) : [];
        if (blocks.length + sections.length === 0) return false;
        const palette = doc.theme.palette;
        const stored = blocks.length > 0 ? writeClip({ kind: 'blocks', module, palette, items: blocks }) : writeClip({ kind: 'sections', module, palette, items: sections });
        if (stored) notify(`Copied ${blocks.length > 0 ? counted(blocks.length, 'block') : counted(sections.length, 'section')}. Paste with Ctrl + V, here or in another template.`, 'info');
        else notify('Your browser did not allow copying.', 'error');
        return stored;
    };

    const cut = (): void => {
        if (!readOnly && copy()) remove();
    };

    /** False when nothing was copied, so the key press is left alone. */
    const paste = (): boolean => {
        const clip = readClip();
        if (!clip) return false;
        if (readOnly) return true;
        if (clip.module !== module) {
            notify(`What you copied comes from a ${PDF_MODULE_LABELS[clip.module] ?? 'different'} template, so it can't be pasted here.`, 'warning');
            return true;
        }
        const last = items[items.length - 1] ?? null;
        // Brand colours this template doesn't have arrive as the plain colours they were.
        const own = new Set((doc.theme.palette ?? []).map((c) => c.id));
        const arriving = <T,>(copied: T): T => withPaletteColors(copied, clip.palette, (id) => own.has(id));
        if (clip.kind === 'sections') {
            const sections = arriving(clip.items).map(cloneSection);
            const place = sectionPastePlace(doc, last);
            const blocked = blockedIn(sections.flatMap((section) => section.columns.flatMap((c) => c.blocks)), place.band);
            if (blocked) notify(bandProblem(blocked, place.band), 'warning');
            else edit((d) => sections.forEach((section, i) => insertSection(d, place.band, place.index + i, section)), selectAll(sections.map((s) => s.id), 'section'));
            return true;
        }
        const blocks = arriving(clip.items).map(cloneBlock);
        const chosen = selectAll(blocks.map((b) => b.id), 'block');
        const place = blockPastePlace(doc, last);
        const to = place ? findColumn(doc, place.columnId) : null;
        if (place && to) {
            const problem = placeProblemOf(blocks, to);
            if (problem) notify(problem, 'warning');
            else edit((d) => blocks.forEach((block, i) => void insertBlock(d, place.columnId, place.index + i, block)), chosen);
            return true;
        }
        // An empty body: the blocks get a section of their own.
        const blocked = blockedIn(blocks, 'body');
        if (blocked) notify(bandProblem(blocked, 'body'), 'warning');
        else edit((d) => insertSection(d, 'body', 0, createSection([100], [blocks])), chosen);
        return true;
    };

    return { items, count: items.length, label: kind && kind !== 'column' ? counted(items.length, kind) : '', remove, duplicate, copy, cut, paste };
}
