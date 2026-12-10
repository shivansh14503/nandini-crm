'use client';

import React from 'react';
import { Box, type SxProps, type Theme } from '@mui/material';
import { isFormattedText, sanitizeFormattedText } from '@/lib/pdf-document/formattedText';

/** How formatted text (CRM-383) reads on screen: paragraphs without gaps, lists indented. Shared with the editor. */
export const formattedTextSx = {
    '& p': { m: 0 },
    // The CSS reset takes list markers away: put them back.
    '& ul, & ol': { m: 0, pl: 2.5 },
    '& ul': { listStyleType: 'disc' },
    '& ol': { listStyleType: 'decimal' },
    '& ul ul': { listStyleType: 'circle' },
    '& li > p': { m: 0 },
} as const;

/**
 * A long text value as it was written: formatted text (bold, lists… from `FormattedTextInput`, sanitized again here)
 * or plain text with its line breaks.
 */
export function FormattedText({ value, sx }: { value: string; sx?: SxProps<Theme> }) {
    if (!isFormattedText(value)) {
        return (
            <Box component="span" sx={[{ whiteSpace: 'pre-wrap' }, ...(Array.isArray(sx) ? sx : [sx])]}>
                {value}
            </Box>
        );
    }
    return (
        <Box
            sx={[{ whiteSpace: 'normal', overflowWrap: 'anywhere', ...formattedTextSx }, ...(Array.isArray(sx) ? sx : [sx])]}
            dangerouslySetInnerHTML={{ __html: sanitizeFormattedText(value) }}
        />
    );
}
