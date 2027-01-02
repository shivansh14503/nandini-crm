'use client';

import React from 'react';
import { Alert, Button } from '@mui/material';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';

// One line on a phone too: the message beside it wraps, the button doesn't.
const retryButtonSx = { ...secondaryButtonSx, minHeight: 40, whiteSpace: 'nowrap' } as const;

function RetryButton({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
    return (
        <Button size="small" variant="outlined" sx={retryButtonSx} onClick={onRetry} disabled={retrying}>
            Try again
        </Button>
    );
}

interface RetryProps {
    onRetry: () => void;
    /** True while the retry runs: the button waits for it. */
    retrying: boolean;
    /** Where the alert sits in its screen (a margin, wrapping); its look is the same everywhere. */
    sx?: object;
}

/** An admin page could not load what it shows and has nothing on screen: the reason, with Try again. */
export function LoadErrorAlert({ error, fallback, onRetry, retrying, sx }: RetryProps & { error: unknown; fallback: string }) {
    return (
        <Alert severity="error" sx={{ borderRadius: '10px', alignItems: 'center', ...sx }} action={<RetryButton onRetry={onRetry} retrying={retrying} />}>
            {errorMessage(error, fallback)}
        </Alert>
    );
}

/**
 * A refresh failed while the page keeps showing what it loaded before, or part of a page could not be read while the
 * rest works: says so (`children`), with Try again.
 */
export function RefreshWarningAlert({ children, onRetry, retrying, sx }: RetryProps & { children: React.ReactNode }) {
    return (
        <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center', ...sx }} action={<RetryButton onRetry={onRetry} retrying={retrying} />}>
            {children}
        </Alert>
    );
}
