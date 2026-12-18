'use client';

import React, { useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';

import { CommonActionModal } from '@/components/common/CommonActionModal';
import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { usePermissions } from '@/hooks/usePermissions';
import { ApiClientError } from '@/services/apiClient';
import { subOpportunityService } from '@/services/subOpportunity.service';
import { CANCELLED, CLOSED_WON, IN_PROCESS, type SubOpportunity } from '@/types/subOpportunity.types';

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

const dangerSx = {
    ...outlinedSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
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
            notify(`${record.subOpportunityCode} is marked as Closed Won.`, 'success');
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
                    sub-opportunity can only be cancelled.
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
 * A sub-opportunity's status actions (CRM-473, CRM-618/619): Mark as Closed Won while In Process, and Cancel (with a
 * reason; its lines can then be billed again) while In Process or Closed Won. There is no Delete: a wrong one is
 * cancelled and stays on record. Shown to roles that may edit the parent opportunity.
 */
export function SubOpportunityActions({ record, notify }: { record: SubOpportunity; notify: Notify }) {
    const { canRecord } = usePermissions();
    const [dialog, setDialog] = useState<'close-won' | 'cancel' | null>(null);
    const [busy, setBusy] = useState(false);
    const canEdit = canRecord('opportunities', 'edit', { assignedTo: record.assignedTo, createdBy: record.createdBy });
    const close = () => setDialog(null);
    const closedWon = record.status === CLOSED_WON;

    const cancel = async (reason: string) => {
        setBusy(true);
        try {
            await subOpportunityService.cancel(record.id, reason);
            notify(`${record.subOpportunityCode} is cancelled. Its lines can be billed again.`, 'success');
            close();
        } catch (err) {
            notify(err instanceof Error ? err.message : 'It could not be cancelled.');
        } finally {
            setBusy(false);
        }
    };

    if (!canEdit || record.status === CANCELLED) return null;
    return (
        <Box sx={{ display: 'contents' }}>
            {/* Destructive first, away from the primary Edit at the end of the row (as on the other record pages). */}
            <Button startIcon={<BlockOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setDialog('cancel')} sx={dangerSx}>
                Cancel Sub-opportunity
            </Button>
            {record.status === IN_PROCESS && (
                <Button startIcon={<TaskAltOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setDialog('close-won')} sx={closeWonSx}>
                    Mark as Closed Won
                </Button>
            )}

            {dialog === 'close-won' && <MarkClosedWonDialog record={record} open onClose={close} notify={notify} />}
            <CommonActionModal
                open={dialog === 'cancel'}
                title={`Cancel ${record.subOpportunityCode}?`}
                description={
                    closedWon
                        ? 'It stays on record as Cancelled, with its invoice, and its lines can be billed again on another sub-opportunity.'
                        : 'It stays on record as Cancelled, and its lines can be billed again on another sub-opportunity.'
                }
                reasonLabel="Cancellation Reason"
                reasonPlaceholder="Why is this sub-opportunity cancelled?"
                confirmLabel="Cancel Sub-opportunity"
                cancelLabel="Keep it"
                confirmColor="error"
                loading={busy}
                onConfirm={cancel}
                onClose={close}
            />
        </Box>
    );
}
