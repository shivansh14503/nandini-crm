import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { GoalMeter } from './GoalMeter';

/** Around `FigureTile`s: two by two on a phone, the last of an odd number across. The lines between them are the ground showing through. */
export const figureTilesSx: Sx = { display: 'flex', flexWrap: 'wrap', '& > *': { flex: { xs: '1 1 calc(50% - 1px)', sm: '1 1 120px' } }, gap: '1px', backgroundColor: dash.line, borderRight: { lg: `1px solid ${dash.line}` } };

export interface FigureTileProps {
    label: string;
    value: ReactNode;
    /** What it is compared with. */
    note: ReactNode;
    /** At the right end of the label: a chip. */
    aside?: ReactNode;
    /** What it counts, exactly: the tooltip. */
    tip: string;
    /** How much of its goal is reached, 0 to 1: a bar under it. Left out without a goal. */
    reached?: number;
    /** Another bar in its place: what the figure is made of, say. */
    bar?: ReactNode;
    sx?: Sx;
}

/** One figure, with what it is compared with. */
export const FigureTile = ({ label, value, note, aside, tip, reached, bar, sx }: FigureTileProps) => (
    <Box data-tip={tip} sx={{ minWidth: 0, p: { xs: '10px 14px', md: '14px 18px' }, backgroundColor: dash.card, ...sx }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minHeight: 22, ...type.label, whiteSpace: 'nowrap' }}>
            {label}
            {aside}
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: '8px', mt: '2px' }}>
            <Box component="span" sx={{ ...type.value, fontSize: { xs: '1.375rem', md: '1.75rem' }, whiteSpace: 'nowrap' }}>
                {value}
            </Box>
            <Box component="span" sx={{ fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
                {note}
            </Box>
        </Box>
        {reached !== undefined && <GoalMeter share={reached} sx={{ mt: '6px' }} />}
        {bar}
    </Box>
);
