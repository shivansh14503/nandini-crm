'use client';

import React from 'react';
import { Alert, Button } from '@mui/material';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';

const retryButtonSx = { ...secondaryButtonSx, minHeight: 40 } as const;

function RetryButton({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
    return (
        <Button size="small" variant="outlined" sx={retryButtonSx} onClick={onRetry} disabled={retrying}>
            Try again
        </Button>
    );
}

/** An admin page could not load what it shows and has nothing on screen: the reason, with Try again. */
export function LoadErrorAlert({ error, fallback, onRetry, retrying }: { error: unknown; fallback: string; onRetry: () => void; retrying: boolean }) {
    return (
        <Alert severity="error" sx={{ borderRadius: '10px', alignItems: 'center' }} action={<RetryButton onRetry={onRetry} retrying={retrying} />}>
            {errorMessage(error, fallback)}
        </Alert>
    );
}

/** A refresh failed while the page keeps showing what it loaded before: says so (`children`), with Try again. */
export function RefreshWarningAlert({ children, onRetry, retrying }: { children: React.ReactNode; onRetry: () => void; retrying: boolean }) {
    return (
        <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center' }} action={<RetryButton onRetry={onRetry} retrying={retrying} />}>
            {children}
        </Alert>
    );
}
