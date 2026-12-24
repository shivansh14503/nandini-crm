'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { DragHandle } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { dash, type Sx } from '../../kit/dash';

const rowSx: Sx = { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, minHeight: 40, pl: '6px', pr: '4px', borderRadius: '8px', border: `1px solid ${dash.line}`, backgroundColor: dash.card };

export interface OrderedListProps {
    /** What it lists, for screen readers. */
    label: string;
    ids: readonly string[];
    /** Null: their order says nothing. */
    onOrder: ((ids: string[]) => void) | null;
    children: (id: string) => ReactNode;
}

/** Rows that are dragged into order by their grip, or moved with Alt and an arrow key from any control in them. */
export function OrderedList({ label, ids, onOrder, children }: OrderedListProps) {
    const items = ids.map((id) => ({ id }));
    const canDrag = Boolean(onOrder) && items.length > 1;
    const { orderedItems, getRowDragProps } = useDragReorder({ items, canDrag, onReorder: (next) => onOrder?.(next) });
    return (
        <Box component="ul" aria-label={label} sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px' }}>
            {orderedItems.map((item) => {
                const { ref, onPointerDown } = getRowDragProps(item);
                return (
                    <Box component="li" key={item.id} ref={ref} sx={{ ...rowSx, ...(onOrder ? {} : { pl: '4px' }) }}>
                        {onOrder && (
                            // The grip alone starts a drag: a swipe over the rest of the row scrolls the panel.
                            <Box onPointerDown={onPointerDown} data-tip={canDrag ? 'Move\nDrag it, or Alt + arrow keys' : undefined} sx={{ display: 'grid', placeItems: 'center', flexShrink: 0, minWidth: 24, minHeight: 32, touchAction: canDrag ? 'none' : undefined, '@media (pointer: coarse)': { minWidth: 40, minHeight: 40 } }}>
                                <DragHandle disabled={!canDrag} />
                            </Box>
                        )}
                        {children(item.id)}
                    </Box>
                );
            })}
        </Box>
    );
}
