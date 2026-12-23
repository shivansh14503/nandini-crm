'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { RankRowDto } from '@/types/dashboardScreens.types';
import { MoreButton } from './Card';
import { dash, ellipsis, focusRing, HOVER, hueMark, MORPH, stillSx, tint, tnum, type, type Hue, type Sx } from './dash';
import { Figure } from './Figure';
import { exactFigure, shareText } from './numbers';

export interface RankListProps {
    rows: readonly RankRowDto[];
    /** What the shares are of. Null hides them (a record counted in several rows has no share of the whole). */
    total: number | null;
    money?: boolean;
    hue?: Hue;
    /** Opens the records of a row. */
    onPick?: (row: RankRowDto) => void;
    /** What a row without a value is called. */
    unset?: string;
    /** What will show here once there is something. */
    empty: string;
    /** Rows before "Show all". */
    limit?: number;
}

/** On a card as wide as the page the rows stand in two or three columns: a name and its figure stay close enough to be read together. */
const ACROSS: Sx = { columnGap: '36px', '& > li': { breakInside: 'avoid' }, '@container (min-width: 760px)': { columnCount: 2 }, '@container (min-width: 1180px)': { columnCount: 3 } };

/** The top of a breakdown: a name, its figure, its share, and a slim bar along the bottom edge. */
export function RankList({ rows, total, money = false, hue = 'accent', onPick, unset = 'Not set', empty, limit = 7 }: RankListProps) {
    const [all, setAll] = useState(false);
    if (!rows.length) return <Box sx={{ ...type.label, color: dash.muted, py: 2 }}>{empty}</Box>;
    // One hidden row is worth its place more than a button that says so.
    const shown = all || rows.length <= limit + 1 ? rows : rows.slice(0, limit);
    const max = Math.max(...rows.map((row) => row.value));
    return (
        <Box sx={{ mx: '-10px', display: 'flex', flexDirection: 'column', containerType: 'inline-size' }}>
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', ...ACROSS }}>
                {shown.map((row) => {
                    const share = total === null ? null : shareText(row.value, total);
                    const name = row.key ? row.label : unset;
                    const was = row.previous === null ? '' : `\nwas ${exactFigure(row.previous, money)}`;
                    return (
                        <Box component="li" key={row.key}>
                            <Box
                                component={onPick ? 'button' : 'div'}
                                {...(onPick ? { type: 'button' as const, onClick: () => onPick(row) } : {})}
                                aria-label={`${name}: ${exactFigure(row.value, money)}${share ? `, ${share}` : ''}`}
                                data-tip={`${exactFigure(row.value, money)}\n${name}${was}`}
                                sx={{
                                    appearance: 'none',
                                    position: 'relative',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '10px',
                                    width: '100%',
                                    height: 44,
                                    px: '10px',
                                    pb: '6px',
                                    border: 0,
                                    borderRadius: '10px',
                                    background: 'none',
                                    font: 'inherit',
                                    textAlign: 'left',
                                    ...type.body,
                                    cursor: onPick ? 'pointer' : 'default',
                                    transition: `background-color ${HOVER}`,
                                    ...(onPick ? { '&:hover': { backgroundColor: tint(dash.accent, 6) }, '&:hover .rank-bar': { opacity: 1 } } : {}),
                                    ...focusRing,
                                }}
                            >
                                <Box aria-hidden data-ink sx={{ position: 'absolute', left: 10, right: 10, bottom: 5, height: 3, borderRadius: '2px', backgroundColor: dash.track, overflow: 'hidden' }}>
                                    <Box
                                        className="rank-bar"
                                        sx={{ height: '100%', borderRadius: '2px', backgroundColor: hueMark(hue), opacity: 0.8, transition: `width ${MORPH}, opacity ${HOVER}`, ...stillSx }}
                                        style={{ width: max > 0 && row.value > 0 ? `${Math.max(1.5, (100 * row.value) / max)}%` : 0 }}
                                    />
                                </Box>
                                {row.person && <UserAvatar name={row.person.name} photoUrl={row.person.photoUrl} size={22} />}
                                <Box component="span" sx={{ flex: 1, ...ellipsis, ...(row.key ? {} : { color: dash.muted }) }}>
                                    {name}
                                </Box>
                                <Figure value={row.value} money={money} sx={{ fontWeight: 500 }} />
                                {share && (
                                    <Box component="span" sx={{ width: 42, textAlign: 'right', fontSize: '0.8125rem', color: dash.muted, ...tnum }}>
                                        {share}
                                    </Box>
                                )}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
            {rows.length > shown.length && <MoreButton onClick={() => setAll(true)}>Show all {rows.length}</MoreButton>}
        </Box>
    );
}
