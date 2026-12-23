'use client';

import { Box } from '@mui/material';
import type { WidgetSize } from '@/types/dashboard.types';
import { widthBars } from './grid';

/** A width as a picture: four little bars, as many of them filled as the widget takes of the row. It has the colour of the text around it. */
export const WidthPicture = ({ size, height = 12 }: { size: WidgetSize; height?: number }) => (
    <Box component="span" aria-hidden sx={{ display: 'inline-flex', gap: '2px', flexShrink: 0 }}>
        {[0, 1, 2, 3].map((bar) => (
            <Box key={bar} component="span" sx={{ width: '4px', height, borderRadius: '1.5px', backgroundColor: 'currentColor', opacity: bar < widthBars(size) ? 1 : 0.24 }} />
        ))}
    </Box>
);
