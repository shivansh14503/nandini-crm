'use client';

import { Box } from '@mui/material';
import { useDisplayFormats } from '@/utils/formats';
import { dash, tnum, type Sx } from './dash';
import { exactFigure, shortFigure } from './numbers';

export interface FigureProps {
    value: number;
    money?: boolean;
    /** Write all of it instead of `₹12.4L`. */
    exact?: boolean;
    sx?: Sx;
}

/**
 * A number, or an amount in rupees. The rupee sign is drawn smaller and quieter than the digits on purpose: the CRM's
 * font has no `₹`, so the device's own one would otherwise stand out next to large figures.
 */
export function Figure({ value, money = false, exact = false, sx }: FigureProps) {
    useDisplayFormats();
    const text = exact ? exactFigure(value, money) : shortFigure(value, money);
    const sign = money ? text.indexOf('₹') : -1;
    return (
        <Box component="span" sx={{ whiteSpace: 'nowrap', ...tnum, ...sx }}>
            {sign < 0 ? (
                text
            ) : (
                <>
                    {text.slice(0, sign)}
                    <Box component="span" sx={{ fontSize: '0.72em', fontWeight: 500, mr: '0.08em', color: dash.muted, letterSpacing: 0 }}>
                        ₹
                    </Box>
                    {text.slice(sign + 1)}
                </>
            )}
        </Box>
    );
}
