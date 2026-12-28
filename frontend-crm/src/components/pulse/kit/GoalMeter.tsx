import { Box } from '@mui/material';
import { dash, MORPH, stillSx, tint, type Sx } from '@/components/dashboards/kit/dash';

interface MeterProps {
    /** 0 to 1. */
    share: number;
    sx?: Sx;
}

/** A share as a thin bar. Decorative: say the numbers beside it. */
export const ShareMeter = ({ share, color = dash.accent, sx }: MeterProps & { color?: string }) => (
    <Box component="span" aria-hidden sx={{ display: 'block', height: 4, borderRadius: '2px', overflow: 'hidden', backgroundColor: tint(dash.accent, 14), ...sx }}>
        <Box component="span" sx={{ display: 'block', height: '100%', borderRadius: '2px', backgroundColor: color, transition: `width ${MORPH}`, ...stillSx }} style={{ width: `${Math.min(1, share) * 100}%` }} />
    </Box>
);

/** How much of a goal is reached: green once it is. */
export const GoalMeter = ({ share, sx }: MeterProps) => <ShareMeter share={share} color={share >= 1 ? 'var(--mui-palette-success-main)' : dash.accent} sx={sx} />;
