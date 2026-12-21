'use client';

import React, { useState } from 'react';
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';

import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { usePermissions } from '@/hooks/usePermissions';
import { ApiClientError } from '@/services/apiClient';
import { subOpportunityService } from '@/services/subOpportunity.service';
import { IN_PROCESS, type SubOpportunity } from '@/types/subOpportunity.types';
import { subOpportunityOwner } from './subOpportunityUi';

const outlinedSx = {
    fontSize: '0.82rem',
    textTransform: 'none',
    fontWeight: 700,
    height: 36,
    px: 1.8,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

const primarySx = {
    fontSize: '0.82rem',
    textTransform: 'none',
    fontWeight: 700,
    height: 36,
    px: 1.8,
    borderRadius: '8px',
    boxShadow: 'none',
    color: '#ffffff',
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    '&:hover': { background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)', boxShadow: 'none' },
} as const;

/** Mark as Closed Won: a soft green step-forward action (like View Quote), so Edit stays the row's one primary button. */
const closeWonSx = {
    ...outlinedSx,
    color: 'var(--crm-emerald-700)',
    borderColor: 'var(--mui-palette-success-softBorder)',
    backgroundColor: 'var(--mui-palette-success-soft)',
    '&:hover': { color: 'var(--crm-emerald-700)', borderColor: 'var(--crm-emerald-600)', backgroundColor: 'var(--crm-emerald-100)' },
} as const;

type Notify = (message: string, severity?: 'success' | 'error') => void;

/** Mark as Closed Won: Invoice No and Invoice Date are needed by then (filled from the sub-opportunity, editable here). */
function MarkClosedWonDialog({ record, open, onClose, notify }: { record: SubOpportunity; open: boolean; onClose: () => void; notify: Notify }) {
    const [invoiceNo, setInvoiceNo] = useState(record.invoiceNo);
    const [invoiceDate, setInvoiceDate] = useState(record.invoiceDate);
    const [submitted, setSubmitted] = useState(false);
    const [busy, setBusy] = useState(false);
    // An Invoice No already used on another bill (CRM-477): the refusal lists that bill with a View link.
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const [invoiceNoError, setInvoiceNoError] = useState('');
    const missingNo = !invoiceNo.trim();
    const missingDate = !invoiceDate;

    const confirm = async () => {
        setSubmitted(true);
        if (missingNo || missingDate) return;
        setBusy(true);
        try {
            const saved = await saveWithDuplicateConfirm((duplicateAck) => subOpportunityService.markClosedWon(record.id, { invoiceNo: invoiceNo.trim(), invoiceDate }, { duplicateAck }));
            if (saved === undefined) return;
            // Billing the last of the opportunity moves it to Closed Won (built-in workflow rule, CRM-661).
            const parent = saved.parentClosedWon;
            if (parent && !parent.closed) {
                notify(`${record.subOpportunityCode} is marked as Closed Won, but ${parent.opportunityCode} could not be moved to Closed Won: ${parent.reason ?? 'its save was refused.'}`, 'error');
            } else {
                notify(
                    parent
                        ? `${record.subOpportunityCode} is marked as Closed Won. Every line is billed, so ${parent.opportunityCode} moved to Closed Won.`
                        : `${record.subOpportunityCode} is marked as Closed Won.`,
                    'success',
                );
            }
            onClose();
        } catch (err) {
            const invoiceError = err instanceof ApiClientError ? (err.details?.errors ?? []).find((e) => e.path?.[0] === 'invoiceNo') : undefined;
            if (invoiceError) setInvoiceNoError(invoiceError.message);
            notify(err instanceof Error ? err.message : 'It could not be marked as Closed Won.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Mark as Closed Won</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Its lines and totals are fixed from now on, and the opportunity&apos;s details are kept as they are today. A Closed Won
                    sub-opportunity can&apos;t be changed or undone.
                </Typography>
                <TextField
                    size="small"
                    label="Invoice No"
                    required
                    value={invoiceNo}
                    onChange={(e) => {
                        setInvoiceNo(e.target.value);
                        setInvoiceNoError('');
                    }}
                    error={(submitted && missingNo) || Boolean(invoiceNoError)}
                    helperText={submitted && missingNo ? 'Invoice No is required.' : invoiceNoError || undefined}
                    autoFocus
                />
                <TextField
                    size="small"
                    type="date"
                    label="Invoice Date"
                    required
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    error={submitted && missingDate}
                    helperText={submitted && missingDate ? 'Invoice Date is required.' : undefined}
                    slotProps={{ inputLabel: { shrink: true } }}
                />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
                <Button onClick={onClose} disabled={busy} sx={outlinedSx}>
                    Cancel
                </Button>
                <Button onClick={() => void confirm()} disabled={busy} startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined} sx={primarySx}>
                    Mark as Closed Won
                </Button>
            </DialogActions>
            {duplicateDialog}
        </Dialog>
    );
}

/**
 * A sub-opportunity's status action (CRM-473, CRM-619): Mark as Closed Won while In Process. There is no Delete
 * (CRM-618) and no Cancel (CRM-624). Shown to roles whose Sub-opportunities Edit reaches it (CRM-639).
 */
export function SubOpportunityActions({ record, notify }: { record: SubOpportunity; notify: Notify }) {
    const { canRecord } = usePermissions();
    const [open, setOpen] = useState(false);
    const canEdit = canRecord('sub-opportunities', 'edit', subOpportunityOwner(record));

    if (!canEdit || record.status !== IN_PROCESS) return null;
    return (
        <>
            <Button startIcon={<TaskAltOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setOpen(true)} sx={closeWonSx}>
                Mark as Closed Won
            </Button>
            {open && <MarkClosedWonDialog record={record} open onClose={() => setOpen(false)} notify={notify} />}
        </>
    );
}
