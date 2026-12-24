'use client';

import { Box } from '@mui/material';
import { dash, focusRing, HOVER, plainButton, pressedSx, stillSx, surface, tint, type } from '@/components/dashboards/kit/dash';
import type { PulseDue, PulseNowRow } from '@/types/pulseScreens.types';
import { DueTile } from '../kit/DueTile';
import { StateMark } from '../kit/marks';
import { FILTERS, isIn, type NowFilter } from './nowText';

export interface NowTilesProps {
    people: readonly PulseNowRow[];
    filter: NowFilter | null;
    onFilter: (filter: NowFilter | null) => void;
}

/** How many people are active, idle, offline or away, and who needs attention: each tile narrows the list to them. */
export function NowTiles({ people, filter, onFilter }: NowTilesProps) {
    const due = people.reduce<PulseDue>((sum, row) => ({ total: sum.total + row.due.total, done: sum.done + row.due.done, late: sum.late + row.due.late }), { total: 0, done: 0, late: 0 });
    return (
        <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', overflow: 'hidden' }}>
            <Box sx={{ flex: '5 1 560px', minWidth: 0, display: 'flex', borderRight: { lg: `1px solid ${dash.line}` } }}>
                {FILTERS.map(({ key, label, short, tip }) => {
                    const on = key === filter;
                    return (
                        <Box key={key} sx={{ flex: { xs: key === 'attention' ? 1.35 : 1, sm: 1 }, minWidth: 0, p: { xs: '2px', md: '6px' }, '&:not(:first-of-type)': { borderLeft: `1px solid ${dash.line}` } }}>
                            <Box
                                component="button"
                                type="button"
                                aria-pressed={on}
                                data-tip={tip}
                                onClick={() => onFilter(on ? null : key)}
                                sx={{
                                    ...plainButton,
                                    display: 'block',
                                    width: '100%',
                                    p: { xs: '8px 5px', sm: '8px 10px', md: '8px 12px' },
                                    borderRadius: '10px',
                                    transition: `background-color ${HOVER}, box-shadow ${HOVER}`,
                                    ...(on ? pressedSx() : { '&:hover': { backgroundColor: tint(dash.accent, 6) } }),
                                    ...focusRing,
                                    ...stillSx,
                                }}
                            >
                                <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: { xs: '4px', sm: '7px' }, minHeight: 22, ...type.label, fontSize: { xs: '0.72rem', sm: '0.8125rem' }, whiteSpace: 'nowrap' }}>
                                    <StateMark mark={key} size={11} />
                                    <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
                                        {label}
                                    </Box>
                                    <Box component="span" sx={{ display: { md: 'none' } }}>
                                        {short}
                                    </Box>
                                </Box>
                                <Box component="span" sx={{ display: 'block', mt: '2px', ...type.value, fontSize: { xs: '1.375rem', sm: '1.75rem' } }}>
                                    {people.filter(isIn(key)).length}
                                </Box>
                            </Box>
                        </Box>
                    );
                })}
            </Box>
            <DueTile due={due} sx={{ borderTop: { xs: `1px solid ${dash.line}`, lg: 0 } }} />
        </Box>
    );
}
