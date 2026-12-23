'use client';

import { Component, type ReactNode, type RefObject } from 'react';
import { Box } from '@mui/material';
import type { Sx } from '../../kit/dash';

export interface GlideProps {
    /** The order and the sizes of the cards, as text: when it changes, the cards glide to their new places. */
    on: string;
    /** They change places at once: motion is reduced. */
    still: boolean;
    grid: RefObject<HTMLDivElement | null>;
    sx: Sx;
    children: ReactNode;
}

type Spots = Map<Element, { x: number; y: number }>;

const spotsIn = (grid: Element): Spots => {
    const { left, top } = grid.getBoundingClientRect();
    return new Map(
        Array.from(grid.children, (cell) => {
            const at = cell.getBoundingClientRect();
            return [cell, { x: at.left - left, y: at.top - top }];
        }),
    );
};

/**
 * A grid whose cards glide from where they were to where a new order puts them. A class, because only
 * `getSnapshotBeforeUpdate` sees the page right before React changes it.
 */
export class Glide extends Component<GlideProps> {
    private running: Animation[] = [];

    getSnapshotBeforeUpdate(before: GlideProps): Spots | null {
        const { on, still, grid } = this.props;
        return before.on === on || still || !grid.current ? null : spotsIn(grid.current);
    }

    componentDidUpdate(_before: GlideProps, _state: unknown, was: Spots | null) {
        const grid = this.props.grid.current;
        if (!was || !grid) return;
        // A card still on its way starts from where it is now, to a place measured without its own movement.
        for (const animation of this.running) animation.cancel();
        this.running = [];
        for (const [cell, now] of spotsIn(grid)) {
            const from = was.get(cell);
            // The card in the hand has no way to go: its new place shows at once.
            if (!from || cell.hasAttribute('data-lifted') || Math.abs(from.x - now.x) + Math.abs(from.y - now.y) < 1) continue;
            this.running.push(cell.animate([{ transform: `translate(${from.x - now.x}px, ${from.y - now.y}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' }));
        }
    }

    render() {
        const { grid, sx, children } = this.props;
        return (
            <Box ref={grid} sx={sx}>
                {children}
            </Box>
        );
    }
}
