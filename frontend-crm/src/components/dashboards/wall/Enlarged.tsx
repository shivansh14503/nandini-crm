import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { Sx } from '../kit/dash';

/** The kit is drawn for a desk. On a wall its parts stand at twice their size: their 12 px text becomes 24 design pixels, the smallest there is. */
export const KIT = 2;

/** Parts of the kit at the size of a wall. Lengths in `sx` are the kit's own: half of what they take up. Only for what sets its own type size. */
export const Enlarged = ({ children, sx }: { children: ReactNode; sx?: Sx }) => (
    <Box sx={{ lineHeight: 1.35, ...sx }} style={{ zoom: KIT }}>
        {children}
    </Box>
);
