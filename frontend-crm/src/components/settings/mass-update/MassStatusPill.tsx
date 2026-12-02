'use client';

import React from 'react';
import { Box } from '@mui/material';
import type { MassActionStatus } from '@/types/massActions.types';
import { STATUS_STYLE } from './massUpdateUi';

/** A run's status as a small tinted pill. */
export function MassStatusPill({ status }: { status: MassActionStatus }) {
    const style = STATUS_STYLE[status] ?? STATUS_STYLE.failed;
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 1,
                py: 0.25,
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                color: style.color,
                backgroundColor: style.bg,
                border: `1px solid ${style.border}`,
            }}
        >
            {style.label}
        </Box>
    );
}
