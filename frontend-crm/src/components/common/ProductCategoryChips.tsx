'use client';

import React from 'react';
import { Box, Chip, Typography } from '@mui/material';

const chipSx = {
    height: 20,
    fontSize: '0.66rem',
    fontWeight: 600,
    backgroundColor: 'var(--mui-palette-primary-soft)',
    color: 'var(--crm-text-blue-700)',
    border: '1px solid var(--mui-palette-primary-softBorder)',
} as const;

/**
 * A Product Category list as small chips in a table cell (Opportunities and Quotations tables), wrapping onto
 * several lines; "-" when there are none.
 */
export function ProductCategoryChips({ values }: { values?: readonly string[] }) {
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, minWidth: 0 }}>
            {values && values.length > 0 ? (
                values.map((category, index) => <Chip key={`${category}-${index}`} label={category} size="small" sx={chipSx} />)
            ) : (
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)' }}>-</Typography>
            )}
        </Box>
    );
}
