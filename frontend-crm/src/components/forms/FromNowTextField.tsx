'use client';

import React from 'react';
import { TextField, type TextFieldProps } from '@mui/material';
import { useBusinessNow } from '@/hooks/useNow';

/**
 * A native date (or date-time) input that starts at now: earlier days are greyed out in its picker, as the save refuses
 * them (utils/pastDates). It goes by the business clock, also on a form left open past midnight.
 */
export function FromNowTextField({ slotProps, ...props }: TextFieldProps) {
    const now = useBusinessNow();
    const htmlInput = slotProps?.htmlInput as Record<string, unknown> | undefined;
    return <TextField {...props} slotProps={{ ...slotProps, htmlInput: { ...htmlInput, min: props.type === 'date' ? now.slice(0, 10) : now } }} />;
}
