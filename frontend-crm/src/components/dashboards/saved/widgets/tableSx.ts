import type { KeyboardEvent } from 'react';
import { CARD_PAD } from '../../kit/Card';
import { dash, HOVER, tnum, type, wash, type Sx } from '../../kit/dash';

/** The look of the tables on a card: hairlines between the rows, and nothing else. */

/** Runs to the card's edges, and scrolls sideways inside it when the columns need more room. */
export const scrollSx: Sx = { overflowX: 'auto', overscrollBehaviorX: 'contain', minWidth: 0 };

export const tableSx: Sx = {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    ...type.label,
    color: dash.ink,
    '& th, & td': {
        px: '8px',
        textAlign: 'left',
        whiteSpace: 'nowrap',
        backgroundColor: dash.card,
        transition: `background-color ${HOVER}`,
        // The first cell, what the row is about, stays in sight while the rest is scrolled sideways.
        '&.lead': { pl: CARD_PAD, position: 'sticky', left: 0, zIndex: 1 },
        '&:last-child': { pr: CARD_PAD },
    },
    '& thead th': { height: 30, ...type.small, fontWeight: 500, borderBottom: `1px solid ${dash.line}` },
    '& tbody th, & tbody td': { height: 40, fontWeight: 400 },
    '& tbody tr + tr > *': { borderTop: `1px solid ${dash.line}` },
    '& tbody tr:hover > *': { backgroundColor: wash(dash.accent, 5) },
    '& tfoot th, & tfoot td': { height: 40, fontWeight: 600, borderTop: `1px solid ${dash.lineStrong}` },
    '& .number': { textAlign: 'right', ...tnum },
};

/** From button to button inside a row, which is one stop for the Tab key. */
export function stepInRow(event: KeyboardEvent<HTMLElement>) {
    const stops = Array.from(event.currentTarget.querySelectorAll('button'));
    const at = stops.findIndex((stop) => stop === document.activeElement);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1 }[event.key];
    if (at < 0 || to === undefined || !stops[to]) return;
    event.preventDefault();
    stops[to].focus();
}
