import { CARD_PAD } from '../../kit/Card';
import { dash, HOVER, tint, type, type Sx } from '../../kit/dash';

/** Records and people as rows that run to the edges of their card, a hairline between them; on a wide card in two or three columns. */
export const lineListSx: Sx = {
    m: 0,
    p: 0,
    listStyle: 'none',
    // Cuts off the line above the first row of every column.
    overflow: 'hidden',
    columnGap: 0,
    columnRule: `1px solid ${dash.line}`,
    '@container (min-width: 760px)': { columnCount: 2 },
    '@container (min-width: 1180px)': { columnCount: 3 },
};

export const lineRowSx: Sx = {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    minHeight: 56,
    px: CARD_PAD,
    py: '8px',
    breakInside: 'avoid',
    boxShadow: `0 -1px 0 0 ${dash.line}`,
};

/** On a row that opens something: the link or button inside it is as large as the row. */
export const pressRowSx: Sx = { transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) } };
export const wholeRowSx: Sx = {
    ...type.body,
    fontWeight: 500,
    outline: 'none',
    '&::after': { content: '""', position: 'absolute', inset: 0 },
    '&:focus-visible::after': { boxShadow: `inset 0 0 0 2px ${tint(dash.accent, 70)}`, borderRadius: '10px' },
};
