'use client';

import React, { useState } from 'react';
import { Button, CircularProgress } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';

import { SendForApprovalDialog } from '@/components/approvals/SendForApprovalDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { ApiClientError } from '@/services/apiClient';
import { subOpportunityService } from '@/services/subOpportunity.service';
import type { ApprovalNeed } from '@/types/approval.types';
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
    const closed = record.invoiceNo ? ` Its invoice ${record.invoiceNo} was already raised.` : ' It is already Closed Won.';
    const raised = record.status === IN_PROCESS ? '' : closed;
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
 * Mark as Closed Won, in one click: Invoice No and Invoice Date are the invoicing API's to fill in, so nothing is asked
 * (CRM-707). An opportunity that needs approval first opens the dialog that sends it (CRM-700).
 */
function MarkClosedWonButton({ record, notify }: { record: SubOpportunity; notify: Notify }) {
    const [busy, setBusy] = useState(false);
    /** Why the opportunity needs approval before this one can be marked. */
    const [approval, setApproval] = useState<{ message: string; need: ApprovalNeed } | null>(null);

    const mark = async (sendForApproval = false) => {
        setBusy(true);
        try {
            const saved = await subOpportunityService.markClosedWon(record.id, sendForApproval ? { sendForApproval } : {});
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
            setApproval(null);
        } catch (err) {
            if (err instanceof ApiClientError && err.details?.code === 'APPROVAL_REQUIRED' && err.details.approval) {
                setApproval({ message: err.message, need: err.details.approval });
                return;
            }
            setApproval(null);
            notify(err instanceof Error ? err.message : 'It could not be marked as Closed Won.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <Button
                startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <TaskAltOutlinedIcon sx={{ fontSize: 16 }} />}
                onClick={() => void mark()}
                disabled={busy}
                sx={closeWonSx}
            >
                Mark as Closed Won
            </Button>
            {approval && (
                <SendForApprovalDialog
                    open
                    message={approval.message}
                    need={approval.need}
                    sending={busy}
                    error={null}
                    onSend={() => void mark(true)}
                    onChange={() => setApproval(null)}
                />
            )}
        </>
    );
}

/**
 * A sub-opportunity's actions (CRM-473, CRM-619): Delete, in either status (CRM-693), and Mark as Closed Won while In
 * Process; no Cancel (CRM-624). Shown to roles whose Sub-opportunities Delete / Edit reaches it (CRM-639). `onDeleted`
 * leaves the deleted record (the drawer closes, the page goes to its opportunity).
 */
export function SubOpportunityActions({ record, notify, onDeleted }: { record: SubOpportunity; notify: Notify; onDeleted: () => void }) {
    const { canRecord } = usePermissions();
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
            {canCloseWon && <MarkClosedWonButton record={record} notify={notify} />}
        </>
    );
}
