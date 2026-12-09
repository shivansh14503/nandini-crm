'use client';

import { useCallback } from 'react';
import { editTable, type TableEdit } from '@/lib/pdf-document';
import { useBuilder, useBuilderEnv } from './builderState';
import { findBlock } from './docOps';

/**
 * Applies an edit to a Table block's grid (CRM-372): worked out on a copy first, so an edit that would leave the table
 * unsound only says why, then the copy replaces the block's props in one undo step and its cell is selected.
 */
export function useTableEdit(): (blockId: string, change: TableEdit, options?: { coalesceKey?: string }) => boolean {
    const { doc, edit, focusItem, focusedItem } = useBuilder();
    const { notify } = useBuilderEnv();
    return useCallback(
        (blockId, change, options = {}) => {
            const at = findBlock(doc, blockId);
            if (at?.block.type !== 'table') return false;
            const props = structuredClone(at.block.props);
            const result = editTable(props, change);
            if (!result.changed) {
                if (result.message) notify(result.message, 'info');
                return false;
            }
            edit((d) => {
                const target = findBlock(d, blockId);
                if (target?.block.type === 'table') target.block.props = props;
            }, options);
            const focus = result.focusCellId ?? (focusedItem?.blockId === blockId ? focusedItem.key : null);
            if (focus) focusItem(blockId, focus);
            return true;
        },
        [doc, edit, focusItem, focusedItem, notify],
    );
}
