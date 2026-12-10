'use client';

import React from 'react';
import { Box, Chip, Typography, type SxProps, type Theme } from '@mui/material';
import { DrawerCopyButton } from '../common/Drawer/DrawerPrimitives';
import { ClampedText } from '../common/ClampedText';
import { formattedTextToPlain } from '@/lib/pdf-document/formattedText';

export interface ReadOnlyFieldProps {
    label: string;
    value?: React.ReactNode;
    /** Shows a copy button next to the value (uses `copyText`, or `value` when it is a string/number). */
    copyable?: boolean;
    copyText?: string;
    /** Renders the value as a non-interactive pill. */
    badge?: boolean;
    /** Main colour of the badge (text); the background is a light tint of it. */
    badgeColor?: string;
    hint?: React.ReactNode;
    /** Buttons shown beside the value (e.g. call / email); shown instead of the plain copy button. */
    actions?: React.ReactNode;
    /** Render nothing at all when there is no value (record views only show filled-in data). */
    hideWhenEmpty?: boolean;
    /**
     * Long values show their first 3 lines with "Show more". On by default for text values (the toggle appears only
     * when the text runs past 3 lines); pass true for a value wrapped in an element (e.g. double-click-to-copy).
     */
    clamp?: boolean;
    sx?: SxProps<Theme>;
}

const isEmpty = (value: React.ReactNode) =>
    value === undefined || value === null || value === false || value === '';

/** Borderless label/value pair for record detail views — no input box, no disabled look. */
export function ReadOnlyField({
    label,
    value,
    copyable,
    copyText,
    badge,
    badgeColor = 'var(--crm-slate-600)',
    hint,
    actions,
    hideWhenEmpty,
    clamp,
    sx,
}: ReadOnlyFieldProps) {
    const empty = isEmpty(value);
    if (empty && hideWhenEmpty) return null;
    const isText = typeof value === 'string' || typeof value === 'number';
    // Formatted text (CRM-383) copies as plain text.
    const textToCopy = copyText ?? (isText ? formattedTextToPlain(String(value)) : undefined);
    const clamped = clamp ?? isText;

    return (
        <Box sx={sx}>
            <Typography
                sx={{
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    color: 'var(--mui-palette-text-secondary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    mb: 0.4,
                }}
            >
                {label}
            </Typography>

            {empty ? (
                <Typography sx={{ color: 'var(--mui-palette-text-muted)', fontSize: '0.86rem' }} aria-label="Not provided">
                    —
                </Typography>
            ) : (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                    {badge ? (
                        <Chip
                            label={value}
                            size="small"
                            sx={{
                                height: 24,
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                color: badgeColor,
                                backgroundColor: `color-mix(in srgb, ${badgeColor} 14%, transparent)`,
                                border: `1px solid color-mix(in srgb, ${badgeColor} 28%, transparent)`,
                                cursor: 'default',
                            }}
                        />
                    ) : (
                        <Typography
                            component="div"
                            sx={{
                                minWidth: 0,
                                fontSize: '0.86rem',
                                fontWeight: 600,
                                color: 'var(--crm-slate-900)',
                                lineHeight: 1.35,
                                wordBreak: 'break-word',
                                whiteSpace: 'pre-wrap',
                            }}
                        >
                            {clamped ? <ClampedText>{value}</ClampedText> : value}
                        </Typography>
                    )}
                    {actions ?? (copyable && textToCopy && <DrawerCopyButton text={textToCopy} title={`Copy ${label}`} />)}
                </Box>
            )}

            {hint && (
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)', mt: 0.3 }}>{hint}</Typography>
            )}
        </Box>
    );
}
