'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type {
    ColumnVisibilityPopover as ColumnVisibilityPopoverImpl,
    ColumnVisibilityPopoverProps,
} from './ColumnVisibilityPopover';

// The column chooser (search, pins, @dnd-kit drag to reorder) is fetched the first time a table's Columns button opens
// it instead of with every list page.
const LoadedColumnVisibilityPopover = dynamic(
    () => import('./ColumnVisibilityPopover').then((m) => m.ColumnVisibilityPopover),
    { ssr: false }
) as typeof ColumnVisibilityPopoverImpl;

/**
 * The column chooser, loaded on demand: nothing is mounted (or downloaded) until it is opened for the first time
 * (`anchorEl` set). From then on the real popover stays mounted, so it opens and closes with its normal transition.
 * Same props and behaviour as `ColumnVisibilityPopover` (exported from the DataTable barrel under that name).
 */
export function LazyColumnVisibilityPopover<T>(props: ColumnVisibilityPopoverProps<T>) {
    const [opened, setOpened] = React.useState(false);
    if (!opened && props.anchorEl) setOpened(true);
    return opened ? <LoadedColumnVisibilityPopover<T> {...props} /> : null;
}
