import { Box } from '@mui/material';
import { dash, MORPH, stillSx, tint, type Sx } from '@/components/dashboards/kit/dash';

/** How much of a goal is reached (0 to 1) as a thin bar, green once it is. Decorative: say the numbers beside it. */
export const GoalMeter = ({ share, sx }: { share: number; sx?: Sx }) => (
    <Box component="span" aria-hidden sx={{ display: 'block', height: 4, borderRadius: '2px', overflow: 'hidden', backgroundColor: tint(dash.accent, 14), ...sx }}>
        <Box component="span" sx={{ display: 'block', height: '100%', borderRadius: '2px', backgroundColor: share >= 1 ? 'var(--mui-palette-success-main)' : dash.accent, transition: `width ${MORPH}`, ...stillSx }} style={{ width: `${Math.min(1, share) * 100}%` }} />
    </Box>
);
