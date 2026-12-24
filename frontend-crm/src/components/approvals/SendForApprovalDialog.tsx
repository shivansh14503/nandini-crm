'use client';

import React from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';

export interface SendForApprovalDialogProps {
    open: boolean;
    /** What the record can't do as it is ("This opportunity needs approval."). */
    message: string;
    /** Why, one line each ("Gold: discount 25% (₹5,000) is over the permissible 10% (₹2,000)"). */
    reasons: readonly string[];
    sending: boolean;
    error: string | null;
    onSend: () => void;
    /** Back to the form, to bring it within the limit. */
    onChange: () => void;
}

/**
 * A save that needs approval (CRM-679): send it, or change what is over the limit. There is no third way out, so it has
 * no close button and doesn't close on Escape or a click outside. Nothing is sent until Send for approval is clicked.
 */
export function SendForApprovalDialog({ open, message, reasons, sending, error, onSend, onChange }: SendForApprovalDialogProps) {
    return (
        <Dialog open={open} maxWidth="xs" fullWidth aria-labelledby="send-for-approval-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="send-for-approval-title" sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                <FactCheckOutlinedIcon sx={{ fontSize: 22, color: 'var(--crm-amber-700)', flexShrink: 0 }} />
                Approval needed
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                <Typography sx={{ fontSize: '0.875rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{message}</Typography>
                {reasons.length > 0 && (
                    <Box
                        component="ul"
                        sx={{
                            m: 0,
                            py: 1,
                            pr: 1.25,
                            pl: 3.5,
                            borderRadius: '8px',
                            border: '1px solid var(--mui-palette-warning-softBorder)',
                            backgroundColor: 'var(--mui-palette-warning-soft)',
                            fontSize: '0.82rem',
                            lineHeight: 1.55,
                            color: 'var(--crm-slate-900)',
                            overflowWrap: 'anywhere',
                        }}
                    >
                        {reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                        ))}
                    </Box>
                )}
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Send it for approval, or go back and change it. Once sent, it can&apos;t be changed until it is approved, rejected or recalled.
                </Typography>
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onChange} disabled={sending} sx={{ ...secondaryButtonSx, minHeight: 40, flex: { xs: '1 1 140px', sm: 'none' } }}>
                    Go back and change it
                </Button>
                <Button variant="contained" onClick={onSend} disabled={sending} sx={{ ...primaryButtonSx, minHeight: 40, flex: { xs: '1 1 140px', sm: 'none' } }}>
                    {sending ? 'Sending…' : 'Send for approval'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
