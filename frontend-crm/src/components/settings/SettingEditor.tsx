'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { findCrmUser } from '@/services/masterData.store';
import { fmtInstant } from '@/utils/formats';

/** What the editors of one company setting share (Company Formats › Dates & numbers, Password & Sign-in). */

const buttonSize = { minHeight: 40 } as const;

const resetButtonSx = {
    ...secondaryButtonSx,
    ...buttonSize,
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

const dangerButtonSx = {
    ...primaryButtonSx,
    ...buttonSize,
    color: '#ffffff',
    // --crm-fill-red-* stays a deep red in both schemes, so white text stays readable.
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
} as const;

/**
 * The editor's working copy of a setting. It is taken from the server copy on first load and again after every save,
 * reset or reload: a new server copy replaces unsaved edits and clears the field errors.
 */
export function useSettingDraft<Dto, Draft, Field extends string>(data: Dto | undefined, draftFrom: (dto: Dto) => Draft, sameDraft: (a: Draft, b: Draft) => boolean) {
    const [draft, setDraft] = useState<Draft | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
    // React's "adjust state while rendering" pattern.
    const [syncedFrom, setSyncedFrom] = useState<Dto | undefined>(undefined);
    if (data && data !== syncedFrom) {
        setSyncedFrom(data);
        setDraft(draftFrom(data));
        setFieldErrors({});
    }

    const saved = useMemo(() => (data ? draftFrom(data) : null), [data, draftFrom]);
    const dirty = Boolean(draft && saved && !sameDraft(draft, saved));
    /** Cancel: back to the saved values. */
    const discard = () => {
        if (saved) setDraft(saved);
        setFieldErrors({});
    };
    return { draft, setDraft, saved, dirty, fieldErrors, setFieldErrors, discard };
}

/** "Last changed by Asha K on 25-Mar-2026, 1:07 PM." under the header of a setting that was saved. */
export function SettingLastChanged({ updatedBy, updatedAt }: { updatedBy: string | null | undefined; updatedAt: string | null | undefined }) {
    // Re-renders once the user directory loads, so the admin's name shows instead of the username.
    useMasterData();
    const changedBy = updatedBy ? findCrmUser(updatedBy)?.name || updatedBy : null;
    const changedAt = fmtInstant(updatedAt);
    return (
        <Alert severity="success" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
            Last changed{changedBy ? ` by ${changedBy}` : ''}
            {changedAt ? ` on ${changedAt}` : ''}.
        </Alert>
    );
}

/** The row under a saved setting that takes it back to the CRM's own values: what that means, and the button. */
export function ResetSettingRow({ hint, label, disabled, onReset, sx }: { hint: string; label: string; disabled: boolean; onReset: () => void; sx?: object }) {
    return (
        <Box sx={{ px: 2, py: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, ...sx }}>
            <Typography sx={{ flex: 1, minWidth: 200, fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>{hint}</Typography>
            <Button variant="outlined" sx={resetButtonSx} disabled={disabled} onClick={onReset}>
                {label}
            </Button>
        </Box>
    );
}

/** Asks before a reset: `children` says what the CRM goes back to. */
export function ResetSettingDialog({
    open,
    pending,
    titleId,
    title,
    children,
    onClose,
    onConfirm,
}: {
    open: boolean;
    pending: boolean;
    titleId: string;
    title: string;
    children: React.ReactNode;
    onClose: () => void;
    onConfirm: () => void;
}) {
    return (
        <Dialog open={open} onClose={pending ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby={titleId} slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id={titleId} sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                {title}
            </DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>{children}</Typography>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={pending} sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={onConfirm} disabled={pending} sx={{ ...dangerButtonSx, flex: { xs: 1, sm: 'none' } }}>
                    {pending ? 'Resetting…' : 'Reset'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
