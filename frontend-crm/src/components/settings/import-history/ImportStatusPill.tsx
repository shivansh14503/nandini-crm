'use client';

import React from 'react';
import { Box } from '@mui/material';
import type { ImportRunStatus, ImportUndoStatus } from '@/types/importHistory.types';
import { STATUS_STYLE, UNDO_STATUS_STYLE } from './importHistoryUi';

/** An import's status (or, with `undoStatus`, its undo's) as a small tinted pill. */
export function ImportStatusPill({ status, undoStatus }: { status: ImportRunStatus; undoStatus?: ImportUndoStatus | null }) {
    const style = (undoStatus ? UNDO_STATUS_STYLE[undoStatus] : null) ?? STATUS_STYLE[status] ?? STATUS_STYLE.failed;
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
