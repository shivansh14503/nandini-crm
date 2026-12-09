'use client';

import { useCallback } from 'react';
import { dropOnLineItems, type LineItemsDragItem, type LineItemsDrop } from '@/lib/pdf-document';
import { useBuilder, useBuilderEnv } from './builderState';
import { findBlock } from './docOps';

/**
 * Applies a drag onto a Line items table (or the same move from the panel's menus) and selects the column it changed
 * (CRM-370). It is tried on a copy first, because the edit itself runs later inside the reducer: a drop that changes
 * nothing only shows why.
 */
export function useLineItemsDrop(): (blockId: string, item: LineItemsDragItem, drop: LineItemsDrop) => void {
    const { doc, edit, focusColumn } = useBuilder();
    const { registry, notify } = useBuilderEnv();
    return useCallback(
        (blockId, item, drop) => {
            const at = findBlock(doc, blockId);
            if (at?.block.type !== 'lineItems') return;
            const result = dropOnLineItems(structuredClone(at.block.props.columns), item, drop, registry.lineItemColumns);
            if (!result.changed) {
                if (result.message) notify(result.message, 'info');
                return;
            }
            edit((d) => {
                const target = findBlock(d, blockId);
                if (target?.block.type === 'lineItems') dropOnLineItems(target.block.props.columns, item, drop, registry.lineItemColumns);
            });
            focusColumn(blockId, result.focusKey ?? null);
        },
        [doc, edit, focusColumn, registry, notify],
    );
}
