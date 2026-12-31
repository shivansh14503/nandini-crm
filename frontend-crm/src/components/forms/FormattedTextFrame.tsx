'use client';

import React from 'react';
import { Box, FormHelperText, type SxProps, type Theme } from '@mui/material';
import { LONG_TEXT_MAX_ROWS, LONG_TEXT_MIN_ROWS } from './LongTextInput';
import { formattedTextSx } from '../common/FormattedText';

const LINE_HEIGHT = 1.5;

export interface FormattedTextFrameProps {
    /** Names the field for screen readers. */
    label: string;
    /** What sits in the toolbar band: the formatting buttons, or nothing while the editor is on its way. */
    toolbar?: React.ReactNode;
    /** Shown in the text area while it is `empty`. */
    placeholder?: string;
    empty?: boolean;
    focused?: boolean;
    disabled?: boolean;
    /** The editor isn't here yet (screen readers). */
    busy?: boolean;
    /** Error message under the field. */
    error?: React.ReactNode;
    sx?: SxProps<Theme>;
    /** A click anywhere in the text area. */
    onTextAreaClick?: () => void;
    children: React.ReactNode;
}

/**
 * The box of a formatted text field (CRM-383): border, toolbar band, and a text area that starts 3 lines tall, grows
 * to 10, then scrolls. Shared by the editor (`FormattedTextEditor`) and by what `FormattedTextInput` shows until the
 * editor's code has arrived, so nothing moves when one replaces the other.
 */
export function FormattedTextFrame({
    label,
    toolbar,
    placeholder,
    empty = false,
    focused = false,
    disabled = false,
    busy = false,
    error,
    sx,
    onTextAreaClick,
    children,
}: FormattedTextFrameProps) {
    const hasError = Boolean(error);
    return (
        <Box aria-busy={busy || undefined} sx={[{ minWidth: 0, width: '100%' }, ...(Array.isArray(sx) ? sx : [sx])]}>
            <Box
                sx={{
                    border: '1px solid',
                    borderColor: hasError ? 'var(--mui-palette-error-main)' : focused ? 'var(--mui-palette-primary-main)' : 'var(--mui-palette-border-main)',
                    boxShadow: focused ? '0 0 0 1px var(--mui-palette-primary-main) inset' : 'none',
                    borderRadius: '8px',
                    backgroundColor: disabled ? 'var(--mui-palette-background-subtle)' : 'var(--mui-palette-background-paper)',
                    transition: 'border-color 0.15s ease',
                    '&:hover': disabled || focused || hasError ? {} : { borderColor: 'var(--mui-palette-primary-main)' },
                    overflow: 'hidden',
                }}
            >
                <Box
                    role="toolbar"
                    aria-label={`Formatting for ${label}`}
                    sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 0.25,
                        px: 0.5,
                        py: 0.25,
                        // One row of 32px buttons, also before they are here.
                        minHeight: 37,
                        borderBottom: '1px solid var(--mui-palette-border-light)',
                        backgroundColor: 'var(--mui-palette-background-subtle)',
                    }}
                >
                    {toolbar}
                </Box>
                <Box
                    sx={{
                        position: 'relative',
                        px: 1.75,
                        py: 1,
                        fontSize: '0.85rem',
                        lineHeight: LINE_HEIGHT,
                        color: 'var(--mui-palette-text-primary)',
                        minHeight: `calc(${LONG_TEXT_MIN_ROWS * LINE_HEIGHT}em + 16px)`,
                        maxHeight: `calc(${LONG_TEXT_MAX_ROWS * LINE_HEIGHT}em + 16px)`,
                        overflowY: 'auto',
                        cursor: disabled ? 'default' : 'text',
                        '& .tiptap': { outline: 'none', minHeight: `${LONG_TEXT_MIN_ROWS * LINE_HEIGHT}em`, overflowWrap: 'anywhere', wordBreak: 'break-word' },
                        ...formattedTextSx,
                    }}
                    onClick={onTextAreaClick}
                >
                    {empty && placeholder && (
                        <Box
                            aria-hidden
                            sx={{ position: 'absolute', top: 8, left: 14, right: 14, color: 'var(--mui-palette-text-muted)', pointerEvents: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                            {placeholder}
                        </Box>
                    )}
                    {children}
                </Box>
            </Box>
            {hasError && <FormHelperText error sx={{ mt: '3px', mx: '14px' }}>{error}</FormHelperText>}
        </Box>
    );
}
