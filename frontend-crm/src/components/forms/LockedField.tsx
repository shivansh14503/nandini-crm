'use client';

import React from 'react';
import { InputAdornment } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { ConfiguredTextField as TextField } from './ConfiguredTextField';
import { FormField, fieldSx } from './FormField';
import { LOCKED_VALUE_COLOR, lockedInputSx } from './LockedInputs';
import { isTaxIdentifierField, resolveFieldMaxLength, type FieldContentFit } from './fieldSizing';

/**
 * Room the lock takes at the end of a locked input: its 16px icon, a 4px gap and a little slack. "Auto" width adds it to the
 * value's width, so a full value (e.g. a 15-character GST Number) never runs under the lock.
 */
export const LOCK_ADORNMENT_PX = 24;

/** The lock shown at the end (or start) of a locked input, with a tight gap so the value keeps its room. */
export function LockAdornment({ position = 'end', size = 16 }: { position?: 'start' | 'end'; size?: number }) {
    return (
        <InputAdornment position={position} sx={position === 'end' ? { ml: 0.5, mr: 0 } : { mr: 0.5, ml: 0 }}>
            <LockOutlinedIcon sx={{ fontSize: size, color: 'var(--mui-palette-text-muted)' }} />
        </InputAdornment>
    );
}

/**
 * Input padding beside a lock: the outlined root's 14px end padding drops to 10px, and a value too long for a
 * narrow cell ends in an ellipsis instead of being silently cut.
 */
export const lockedInputPaddingSx = {
    '& .MuiOutlinedInput-root.MuiInputBase-adornedEnd': { paddingRight: '10px' },
    '& .MuiOutlinedInput-root.MuiInputBase-adornedStart': { paddingLeft: '10px' },
    '& .MuiInputBase-input': { textOverflow: 'ellipsis' },
} as const;

export interface LockedFieldProps {
    name: string;
    label: string;
    value: string;
    hint?: React.ReactNode;
    placeholder?: string;
}

/**
 * A form value the user can't change because it follows another field (e.g. Mailing Name follows
 * Organization Name). It keeps the input-box look so the form grid stays aligned, but it can't be
 * clicked, focused, tabbed to or text-selected, so it never looks editable.
 */
export function LockedField({ name, label, value, hint, placeholder }: LockedFieldProps) {
    // "Auto" width fits the longest value plus the lock, so the end of the value is never hidden under it.
    const maxChars = resolveFieldMaxLength(name);
    const fit: FieldContentFit | undefined = maxChars
        ? { chars: maxChars, wide: isTaxIdentifierField(name), chromePx: LOCK_ADORNMENT_PX }
        : undefined;
    return (
        <FormField name={name} label={label} hint={hint} fit={fit}>
            <TextField
                fullWidth
                size="small"
                value={value}
                placeholder={placeholder}
                // On the root, not the input: the input ignores the pointer, so the hover lands here.
                title={value || undefined}
                // Layered on fieldSx (not spread over it) so the input keeps the standard size and font.
                sx={[
                    fieldSx,
                    lockedInputPaddingSx,
                    // The fill and outline of every locked input.
                    lockedInputSx,
                    {
                        cursor: 'default',
                        '& .MuiOutlinedInput-root': {
                            pointerEvents: 'none',
                            userSelect: 'none',
                            color: LOCKED_VALUE_COLOR,
                        },
                    },
                ]}
                slotProps={{
                    htmlInput: { readOnly: true, tabIndex: -1, 'aria-readonly': true },
                    input: { endAdornment: <LockAdornment /> },
                }}
            />
        </FormField>
    );
}
