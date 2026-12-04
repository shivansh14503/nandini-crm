'use client';

import React from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, useMediaQuery, useTheme } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { dangerConfirmSx, outlinedActionSx } from './duplicateFinderUi';

/**
 * Confirms "Not duplicates" / "Ignore this value" and their undo (DAT-02). Full screen below `sm`; the content scrolls inside.
 */
export function ConfirmDismissDialog({
    open,
    title,
    confirmLabel,
    busy,
    tone = 'danger',
    onConfirm,
    onClose,
    children,
}: {
    open: boolean;
    title: string;
    confirmLabel: string;
    busy?: boolean;
    /** `danger` (dismissing): deep red; `primary` (undoing a dismissal): the brand fill. */
    tone?: 'danger' | 'primary';
    onConfirm: () => void;
    onClose: () => void;
    children: React.ReactNode;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    return (
        <Dialog
            open={open}
            onClose={busy ? undefined : onClose}
            fullScreen={phone}
            maxWidth="xs"
            fullWidth
            slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', backgroundColor: 'var(--mui-palette-background-paper)' } } }}
        >
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{title}</DialogTitle>
            <DialogContent sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 }}>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>{children}</Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={busy} sx={outlinedActionSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={onConfirm} disabled={busy} sx={tone === 'danger' ? dangerConfirmSx : { ...primaryButtonSx, minHeight: 40 }}>
                    {busy ? 'Saving…' : confirmLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
