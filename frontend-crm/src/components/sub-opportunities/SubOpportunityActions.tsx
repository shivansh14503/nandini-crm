'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';

import { CommonActionModal } from '@/components/common/CommonActionModal';
import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { ConfirmDeleteDialog } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import { ApiClientError } from '@/services/apiClient';
import { subOpportunityService } from '@/services/subOpportunity.service';
import type { SubOpportunity } from '@/types/subOpportunity.types';
import { setSaveFlash } from '@/utils/saveFlash';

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

/** Mark as Invoiced: a soft green step-forward action (like View Quote), so Edit stays the row's one primary button. */
const invoiceSx = {
    ...outlinedSx,
    color: 'var(--crm-emerald-700)',
    borderColor: 'var(--mui-palette-success-softBorder)',
    backgroundColor: 'var(--mui-palette-success-soft)',
    '&:hover': { color: 'var(--crm-emerald-700)', borderColor: 'var(--crm-emerald-600)', backgroundColor: 'var(--crm-emerald-100)' },
} as const;

type Notify = (message: string, severity?: 'success' | 'error') => void;

/** Mark as Invoiced: Invoice No and Invoice Date are needed by then (filled from the Draft, editable here). */
function MarkInvoicedDialog({ record, open, onClose, notify }: { record: SubOpportunity; open: boolean; onClose: () => void; notify: Notify }) {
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
            const saved = await saveWithDuplicateConfirm((duplicateAck) => subOpportunityService.markInvoiced(record.id, { invoiceNo: invoiceNo.trim(), invoiceDate }, { duplicateAck }));
            if (saved === undefined) return;
            notify(`${record.subOpportunityCode} is marked as invoiced.`, 'success');
            onClose();
        } catch (err) {
            const invoiceError = err instanceof ApiClientError ? (err.details?.errors ?? []).find((e) => e.path?.[0] === 'invoiceNo') : undefined;
            if (invoiceError) setInvoiceNoError(invoiceError.message);
            notify(err instanceof Error ? err.message : 'It could not be marked as invoiced.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Mark as Invoiced</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Its lines and totals are fixed from now on, and the opportunity&apos;s details are kept as they are today. An invoiced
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
                    Mark as Invoiced
                </Button>
            </DialogActions>
            {duplicateDialog}
        </Dialog>
    );
}

/**
 * A sub-opportunity's status actions (CRM-473): Mark as Invoiced and Delete while Draft, Cancel once Invoiced (with a
 * reason; its lines can then be billed again). Shown to roles that may edit (delete) the parent opportunity.
 * In a drawer, `onDeleted` runs after a delete instead of going to the parent's page.
 */
export function SubOpportunityActions({ record, notify, onDeleted }: { record: SubOpportunity; notify: Notify; onDeleted?: () => void }) {
    const router = useRouter();
    const { canRecord } = usePermissions();
    const [dialog, setDialog] = useState<'invoice' | 'cancel' | 'delete' | null>(null);
    const [busy, setBusy] = useState(false);
    const owned = { assignedTo: record.assignedTo, createdBy: record.createdBy };
    const canEdit = canRecord('opportunities', 'edit', owned);
    const canDelete = canRecord('opportunities', 'delete', owned);
    const close = () => setDialog(null);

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

    const remove = async () => {
        setBusy(true);
        try {
            await subOpportunityService.delete(record.id);
            if (onDeleted) {
                close();
                setBusy(false);
                onDeleted();
                return;
            }
            setSaveFlash({ listPath: ROUTES.OPPORTUNITY_DETAIL(record.opportunityId), message: `${record.subOpportunityCode} was deleted.` });
            router.push(ROUTES.OPPORTUNITY_DETAIL(record.opportunityId));
        } catch (err) {
            notify(err instanceof Error ? err.message : 'It could not be deleted.');
            setBusy(false);
            close();
        }
    };

    return (
        <Box sx={{ display: 'contents' }}>
            {/* Destructive first, away from the primary Edit at the end of the row (as on the other record pages). */}
            {record.status === 'Draft' && canDelete && (
                <Button startIcon={<DeleteOutlineIcon sx={{ fontSize: 16 }} />} onClick={() => setDialog('delete')} sx={dangerSx}>
                    Delete
                </Button>
            )}
            {record.status === 'Draft' && canEdit && (
                <Button startIcon={<TaskAltOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setDialog('invoice')} sx={invoiceSx}>
                    Mark as Invoiced
                </Button>
            )}
            {record.status === 'Invoiced' && canEdit && (
                <Button startIcon={<BlockOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setDialog('cancel')} sx={dangerSx}>
                    Cancel Invoice
                </Button>
            )}

            {dialog === 'invoice' && <MarkInvoicedDialog record={record} open onClose={close} notify={notify} />}
            <CommonActionModal
                open={dialog === 'cancel'}
                title={`Cancel ${record.subOpportunityCode}?`}
                description="The invoice stays on record as Cancelled, and its lines can be billed again on another sub-opportunity."
                reasonLabel="Cancellation Reason"
                reasonPlaceholder="Why is this invoice cancelled?"
                confirmLabel="Cancel Invoice"
                cancelLabel="Keep it"
                confirmColor="error"
                loading={busy}
                onConfirm={cancel}
                onClose={close}
            />
            <ConfirmDeleteDialog open={dialog === 'delete'} title={`Delete ${record.subOpportunityCode}?`} confirmDisabled={busy} onConfirm={() => void remove()} onClose={close}>
                This Draft is deleted and its lines are free to bill again. Its number is not used again.
            </ConfirmDeleteDialog>
        </Box>
    );
}
