'use client';

import React from 'react';
import { Box, FormHelperText, type SxProps, type Theme } from '@mui/material';
import { DUPLICATE_ERROR } from './FieldNotice';

/**
 * Duplicate notes under any form field (CRM-462): a duplicate rule may be on any field of a form, so the form puts the
 * notes of its live check (`useDuplicateFieldCheck` `notices`, by field name) in this context and every shared field
 * (`RhfTextField`, `RhfSelect`, `RhfCheckbox`… and the custom fields built on them) shows its own note: the matched
 * records with View links, in red for a Block.
 */
const DuplicateNoticesContext = React.createContext<Partial<Record<string, React.ReactNode>>>({});

export function DuplicateNoticesProvider({ notices, children }: { notices: Partial<Record<string, React.ReactNode>>; children: React.ReactNode }) {
    return <DuplicateNoticesContext.Provider value={notices}>{children}</DuplicateNoticesContext.Provider>;
}

/** The duplicate note of a form field (by its form name, e.g. `customFields.cf_serial`), if any. */
export function useDuplicateNotice(name: string | undefined): React.ReactNode {
    const notices = React.useContext(DuplicateNoticesContext);
    return name ? notices[name] : undefined;
}

/**
 * A field's error under it, or its duplicate note: the note replaces a duplicate error (so the matched record can be
 * opened) and shows on its own when the field has no error. For fields that render their own `FormHelperText`.
 */
export function FieldErrorOrNote({ name, error, sx }: { name: string; error?: { type?: string; message?: string }; sx?: SxProps<Theme> }) {
    const notice = useDuplicateNotice(name);
    const noteWins = React.isValidElement(notice) && (!error || error.type === DUPLICATE_ERROR);
    if (noteWins) return <Box sx={sx}>{notice}</Box>;
    if (!error?.message) return null;
    return (
        <FormHelperText error sx={sx}>
            {error.message}
        </FormHelperText>
    );
}
