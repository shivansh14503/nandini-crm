'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { PersonDto } from '@/types/dashboardScreens.types';
import { dash, ellipsis, MORPH, stillSx } from '../kit/dash';
import { OwnerMark } from '../records/RecordRows';
import { Enlarged } from './Enlarged';
import { wallText } from './wallLook';

export interface WallRow {
    key: string;
    /** Whose it is, as a face in front of it; null = nobody's. Left out for a row that isn't about people. */
    person?: PersonDto | null;
    title: string;
    /** Under the title. */
    detail?: string;
    figure: ReactNode;
    /** Under the title and the figure, as wide as the row. */
    bar?: ReactNode;
}

export interface WallRowsProps {
    label: string;
    /** The first ones are shown: as many as can still be read in the height there is. */
    rows: readonly WallRow[];
    height: number;
    /** Filled one after the other, top to bottom. */
    columns?: 1 | 2;
    /** Say each row's place in front of it. */
    ranked?: boolean;
}

/** A row's height at its tightest: with a bar, and with a line of its own under the title. */
export const ROW = 60;
export const TALL_ROW = 72;
/** From this height on a row grows with the room it has, up to so much. */
const EASE = 92;
const GROWTH = 1.4;
const FACE = 52;

/** A short list that is read from across the room: a name, its number, a bar. */
export function WallRows({ label, rows, height, columns = 1, ranked = false }: WallRowsProps) {
    const fit = Math.max(1, Math.floor(height / (rows.some(({ detail }) => detail) ? TALL_ROW : ROW)));
    const shown = rows.slice(0, fit * columns);
    const lines = Math.ceil(shown.length / columns);
    const scale = Math.min(GROWTH, Math.max(1, height / lines / EASE));
    return (
        <Box
            component={ranked ? 'ol' : 'ul'}
            aria-label={label}
            sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', columnGap: '72px', gridAutoFlow: 'column' }}
            style={{ zoom: scale, height: Math.min(height / scale, lines * EASE * 1.2), gridTemplateRows: `repeat(${lines}, minmax(0, 1fr))`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
            {shown.map(({ key, person, title, detail, figure, bar }, i) => (
                <Box component="li" key={key} sx={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '18px' }}>
                    {ranked && (
                        <Box component="span" aria-hidden sx={{ ...wallText.small, width: 32, flexShrink: 0, textAlign: 'right', mr: '-2px' }}>
                            {i + 1}
                        </Box>
                    )}
                    {person !== undefined && <OwnerMark person={person} size={FACE} />}
                    <Box sx={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', columnGap: '20px', rowGap: bar ? '6px' : 0, alignItems: 'baseline' }}>
                        <Box component="span" sx={{ ...wallText.label, color: dash.ink, lineHeight: 1.25, ...ellipsis }}>
                            {title}
                        </Box>
                        <Box component="span" sx={{ ...wallText.figure, textAlign: 'right', whiteSpace: 'nowrap', ...(detail ? { gridRow: 'span 2', alignSelf: 'center' } : {}) }}>
                            {figure}
                        </Box>
                        {detail && (
                            <Box component="span" sx={{ ...wallText.small, lineHeight: 1.25, ...ellipsis }}>
                                {detail}
                            </Box>
                        )}
                        {bar && <Enlarged sx={{ gridColumn: '1 / -1' }}>{bar}</Enlarged>}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

export interface BarPart {
    /** A colour, or stripes of one for a problem. */
    fill: string;
    value: number;
}

/** A slim bar on the scale of its list, made of one part or of a few. */
export const RowBar = ({ parts, max }: { parts: readonly BarPart[]; max: number }) => (
    <Box sx={{ height: 6, borderRadius: '3px', backgroundColor: dash.track, overflow: 'hidden', display: 'flex', gap: '2px' }}>
        {parts.map(
            ({ fill, value }, i) =>
                value > 0 && <Box key={i} sx={{ borderRadius: '3px', transition: `width ${MORPH}`, ...stillSx }} style={{ width: `max(${((100 * value) / max).toFixed(2)}%, 3px)`, background: fill }} />,
        )}
    </Box>
);
