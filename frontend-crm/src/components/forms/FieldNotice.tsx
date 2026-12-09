import React from 'react';
import { Box } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { isDuplicateBlock } from '@/services/duplicate.service';

/** Subtle amber, non-error note under a field (e.g. "Already exists in CRM"). Never marks the field invalid. */
export function FieldNotice({ children }: { children: React.ReactNode }) {
    return (
        <Box
            component="span"
            role="status"
            sx={{
                display: 'inline-flex',
                alignItems: 'flex-start',
                gap: 0.5,
                mt: 0.5,
                px: 0.75,
                py: 0.25,
                borderRadius: '4px',
                fontSize: '0.72rem',
                lineHeight: 1.4,
                fontWeight: 500,
                color: 'var(--crm-amber-700)',
                backgroundColor: 'var(--mui-palette-warning-soft)',
            }}
        >
            <InfoOutlinedIcon sx={{ fontSize: 14, mt: '1px', flexShrink: 0 }} />
            <span>{children}</span>
        </Box>
    );
}

/** The error type a duplicate rule's Block sets on a field (live check and a refused save alike). */
export const DUPLICATE_ERROR = 'duplicate';

/**
 * A field's helper text: its error, else its notice. A duplicate error with a notice (the `ExistingRecordMatches` list
 * of the records it duplicates, in red for a Block) shows the notice instead of the bare sentence, so the user can open
 * the existing record. Text notices are wrapped in a `FieldNotice`.
 */
export function fieldHelperText(error: { type?: string; message?: string } | undefined, notice: React.ReactNode): React.ReactNode {
    const shown = React.isValidElement(notice) ? notice : notice ? <FieldNotice>{notice}</FieldNotice> : undefined;
    if (error?.type === DUPLICATE_ERROR && React.isValidElement(notice)) return notice;
    return error?.message ?? shown;
}

/**
 * The error type for a field a refused save names in `errors[]`: `duplicate` for a 409 DUPLICATE_RECORD (so the field
 * shows the records it duplicates, with View, like the live check), else `server`.
 */
export const serverFieldErrorType = (err: unknown): string => (isDuplicateBlock(err) ? DUPLICATE_ERROR : 'server');
