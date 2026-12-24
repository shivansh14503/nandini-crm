'use client';

import React, { useState } from 'react';
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';

import { SendForApprovalDialog } from '@/components/approvals/SendForApprovalDialog';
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

const deleteSx = {
    ...outlinedSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

type Notify = (message: string, severity?: 'success' | 'error') => void;

/** Asks, then moves one to the recycle bin (list row, drawer and record page); true once it is deleted. */
export async function deleteSubOpportunity(record: Pick<SubOpportunity, 'id' | 'subOpportunityCode' | 'opportunityCode' | 'invoiceNo' | 'status'>, notify: Notify): Promise<boolean> {
    const raised = record.status === IN_PROCESS ? '' : ` Its invoice${record.invoiceNo ? ` ${record.invoiceNo}` : ''} was already raised.`;
    if (!window.confirm(`Delete ${record.subOpportunityCode}?${raised} What it bills can be billed again on ${record.opportunityCode}.`)) return false;
    try {
        await subOpportunityService.delete(record.id);
        notify(`${record.subOpportunityCode} deleted.`, 'success');
        return true;
    } catch (err) {
        notify(err instanceof Error && err.message ? err.message : 'The sub-opportunity could not be deleted.');
        return false;
    }
}

/**
 * Mark as Closed Won: Invoice No and Invoice Date are needed by then (filled from the sub-opportunity, editable here).
 * An opportunity that needs approval first is sent for it from here, in the same dialog (CRM-700).
 */
function MarkClosedWonDialog({ record, open, onClose, notify }: { record: SubOpportunity; open: boolean; onClose: () => void; notify: Notify }) {
    const [invoiceNo, setInvoiceNo] = useState(record.invoiceNo);
    const [invoiceDate, setInvoiceDate] = useState(record.invoiceDate);
    const [submitted, setSubmitted] = useState(false);
    const [busy, setBusy] = useState(false);
    const [invoiceNoError, setInvoiceNoError] = useState('');
    /** Why the opportunity needs approval before this one can be marked: the dialog that offers to send it. */
    const [approval, setApproval] = useState<{ message: string; reasons: string[] } | null>(null);
    const missingNo = !invoiceNo.trim();
    const missingDate = !invoiceDate;

    const confirm = async (sendForApproval = false) => {
        setSubmitted(true);
        if (missingNo || missingDate) return;
        setBusy(true);
        try {
            const saved = await subOpportunityService.markClosedWon(record.id, { invoiceNo: invoiceNo.trim(), invoiceDate, ...(sendForApproval && { sendForApproval }) });
            // Billing the last of the opportunity moves it to Closed Won (built-in workflow rule, CRM-661).
            const parent = saved.parentClosedWon;
            if (saved.parentSentForApproval) {
                notify(`${record.opportunityCode} was sent for approval. Mark ${record.subOpportunityCode} as Closed Won once it is approved.`, 'success');
            } else if (parent && !parent.closed) {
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
            if (err instanceof ApiClientError && err.details?.code === 'APPROVAL_REQUIRED' && err.details.approval) {
                setApproval({ message: err.message, reasons: err.details.approval.reasons });
                return;
            }
            setApproval(null);
            const invoiceError = err instanceof ApiClientError ? (err.details?.errors ?? []).find((e) => e.path?.[0] === 'invoiceNo') : undefined;
            if (invoiceError) setInvoiceNoError(invoiceError.message);
            notify(err instanceof Error ? err.message : 'It could not be marked as Closed Won.');
        } finally {
            setBusy(false);
        }
    };

    if (approval) {
        return (
            <SendForApprovalDialog
                open={open}
                message={approval.message}
                reasons={approval.reasons}
                sending={busy}
                error={null}
                onSend={() => void confirm(true)}
                onChange={onClose}
            />
        );
    }
    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Mark as Closed Won</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Its lines and totals are fixed from now on, and the opportunity&apos;s details are kept as they are today. A Closed Won
                    sub-opportunity can&apos;t be changed any more, only deleted.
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
        </Dialog>
    );
}

/**
 * A sub-opportunity's actions (CRM-473, CRM-619): Delete, in either status (CRM-693), and Mark as Closed Won while In
 * Process; no Cancel (CRM-624). Shown to roles whose Sub-opportunities Delete / Edit reaches it (CRM-639). `onDeleted`
 * leaves the deleted record (the drawer closes, the page goes to its opportunity).
 */
export function SubOpportunityActions({ record, notify, onDeleted }: { record: SubOpportunity; notify: Notify; onDeleted: () => void }) {
    const { canRecord } = usePermissions();
    const [open, setOpen] = useState(false);
    const canEdit = canRecord('sub-opportunities', 'edit', subOpportunityOwner(record));

    const canDelete = canRecord('sub-opportunities', 'delete', subOpportunityOwner(record));
    const canCloseWon = canEdit && record.status === IN_PROCESS;

    if (!canCloseWon && !canDelete) return null;
    return (
        <>
            {canDelete && (
                <Button startIcon={<DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />} onClick={() => void deleteSubOpportunity(record, notify).then((deleted) => deleted && onDeleted())} sx={deleteSx}>
                    Delete
                </Button>
            )}
            {canCloseWon && (
                <Button startIcon={<TaskAltOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setOpen(true)} sx={closeWonSx}>
                    Mark as Closed Won
                </Button>
            )}
            {open && <MarkClosedWonDialog record={record} open onClose={() => setOpen(false)} notify={notify} />}
        </>
    );
}
