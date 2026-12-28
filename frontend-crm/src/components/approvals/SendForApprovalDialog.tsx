'use client';

import React from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { ApprovalNeed } from '@/types/approval.types';
import { ApprovalReasons } from './ApprovalReasons';

export interface SendForApprovalDialogProps {
    open: boolean;
    /** What the record can't do as it is ("This opportunity needs approval."). */
    message: string;
    /** Why: discounts over the policy as the table the approver gets (CRM-737), anything else as a list. */
    need: ApprovalNeed;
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
export function SendForApprovalDialog({ open, message, need, sending, error, onSend, onChange }: SendForApprovalDialogProps) {
    return (
        <Dialog open={open} maxWidth="sm" fullWidth aria-labelledby="send-for-approval-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="send-for-approval-title" sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                <FactCheckOutlinedIcon sx={{ fontSize: 22, color: 'var(--crm-amber-700)', flexShrink: 0 }} />
                Approval needed
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <Typography sx={{ fontSize: '0.875rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{message}</Typography>
                <ApprovalReasons need={need} />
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
