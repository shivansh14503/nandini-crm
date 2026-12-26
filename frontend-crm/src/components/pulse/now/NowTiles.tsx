'use client';

import { Box } from '@mui/material';
import { dash, surface } from '@/components/dashboards/kit/dash';
import type { PulseDue, PulseNowRow } from '@/types/pulseScreens.types';
import { DueTile } from '../kit/DueTile';
import { FilterTiles } from '../kit/FilterTiles';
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
    const tiles = FILTERS.map((one) => ({ ...one, mark: <StateMark mark={one.key} size={11} />, count: people.filter(isIn(one.key)).length, wide: one.key === 'attention' }));
    return (
        <Box sx={{ ...surface, display: 'flex', flexWrap: 'wrap', overflow: 'hidden' }}>
            <FilterTiles tiles={tiles} value={filter} onChange={onFilter} sx={{ flex: '5 1 560px', borderRight: { lg: `1px solid ${dash.line}` } }} />
            <DueTile due={due} sx={{ borderTop: { xs: `1px solid ${dash.line}`, lg: 0 } }} />
        </Box>
    );
}
