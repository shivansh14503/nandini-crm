'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { ClampedText } from '@/components/common/ClampedText';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useApprovalActions } from '@/hooks/queries/useApprovals';
import type { ApprovalRequest } from '@/types/approval.types';
import { fmtInstant } from '@/utils/formats';
import { smallText } from '@/components/settings/workflows/workflowUi';
import { chipSx, REQUEST_STATUS_LABELS, REQUEST_STATUS_SX, STEP_MODE_NOTE, TASK_STATUS_COLOR, TASK_STATUS_LABELS } from './approvalUi';

const STEP_STATE_LABELS = { done: 'Done', current: 'Now', upcoming: 'Next', skipped: 'Skipped: nobody to ask' } as const;
const SOURCE_NOTES = { step: '', fallback: ' (fallback approver)', admins: ' (approvals admin: nobody else to ask)', escalation: ' (escalated)' } as const;

export function RequestStatusChip({ request }: { request: Pick<ApprovalRequest, 'status' | 'step' | 'steps'> }) {
    const stepNote = request.status === 'pending' && request.steps.length > 1 ? ` (step ${request.step} of ${request.steps.length})` : '';
    return (
        <Box component="span" sx={{ ...chipSx, ...REQUEST_STATUS_SX[request.status] }}>
            {REQUEST_STATUS_LABELS[request.status]}
            {stepNote}
        </Box>
    );
}

/** Who asked, why, and each step with the people asked and what they said. */
export function ApprovalRequestSteps({ request }: { request: ApprovalRequest }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Typography sx={smallText}>
                Asked by {request.submittedByName} on {fmtInstant(request.submittedAt)} · {request.processName}
            </Typography>
            {request.reasons.length > 0 && (
                <Box component="ul" sx={{ m: 0, pl: 2.25, fontSize: '0.82rem', color: 'var(--crm-slate-900)' }}>
                    {request.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                    ))}
                </Box>
            )}
            <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                {request.steps.map((step) => (
                    <Box
                        component="li"
                        key={step.step}
                        sx={{
                            listStyle: 'none',
                            p: 1,
                            borderRadius: '8px',
                            border: '1px solid',
                            borderColor: step.state === 'current' ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
                            backgroundColor: step.state === 'current' ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                            minWidth: 0,
                        }}
                    >
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'baseline' }}>
                            <Typography sx={{ flex: '1 1 200px', minWidth: 0, fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                {step.step}. {step.label}
                            </Typography>
                            <Typography sx={{ ...smallText, fontWeight: 700 }}>{STEP_STATE_LABELS[step.state]}</Typography>
                        </Box>
                        {step.tasks.filter((t) => t.source !== 'escalation').length > 1 && <Typography sx={smallText}>{STEP_MODE_NOTE[step.mode]}</Typography>}
                        {step.tasks.map((task) => (
                            <Box key={`${task.approver}:${task.source}`} sx={{ mt: 0.5, minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                                    <Box component="span" sx={{ fontWeight: 700, color: TASK_STATUS_COLOR[task.status] }}>
                                        {TASK_STATUS_LABELS[task.status]}
                                    </Box>{' '}
                                    · {task.approverName}
                                    {SOURCE_NOTES[task.source]}
                                    {task.decidedAt && task.status !== 'closed' ? ` · ${fmtInstant(task.decidedAt)}` : ''}
                                </Typography>
                                {task.comment && <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)' }}>{task.comment}</ClampedText>}
                            </Box>
                        ))}
                    </Box>
                ))}
            </Box>
            {request.closedAt && (
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={smallText}>
                        {REQUEST_STATUS_LABELS[request.status]} by {request.closedByName ?? 'the CRM'} on {fmtInstant(request.closedAt)}
                    </Typography>
                    {request.closeComment && <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)' }}>{request.closeComment}</ClampedText>}
                </Box>
            )}
        </Box>
    );
}

/**
 * Approve / Reject for the people asked and Recall for the requester, with one comment box (a rejection must say
 * why). Renders nothing when the reader can do neither.
 */
export function ApprovalRequestActions({ request, onDone }: { request: ApprovalRequest; onDone?: (message: string) => void }) {
    const actions = useApprovalActions();
    const [comment, setComment] = useState('');
    const [error, setError] = useState<string | null>(null);
    if (!request.canDecide && !request.canRecall) return null;
    const busy = actions.approve.isPending || actions.reject.isPending || actions.recall.isPending;
    const text = comment.trim() ? comment : null;

    const run = async (work: () => Promise<unknown>, message: string) => {
        setError(null);
        try {
            await work();
            setComment('');
            onDone?.(message);
        } catch (err) {
            setError(errorMessage(err));
        }
    };
    const reject = () => {
        if (!text) {
            setError('Say why you are rejecting it.');
            return;
        }
        void run(() => actions.reject.mutateAsync({ id: request.id, comment: text }), 'Rejected.');
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <LongTextInput
                label="Comment"
                inputLabel="Comment"
                value={comment}
                onChange={setComment}
                size="small"
                helperText={request.canDecide ? 'Needed to reject; optional otherwise.' : 'Optional.'}
            />
            {error && <Alert severity="error">{error}</Alert>}
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                {request.canDecide && (
                    <>
                        <Button
                            variant="contained"
                            startIcon={<CheckRoundedIcon />}
                            disabled={busy}
                            onClick={() => void run(() => actions.approve.mutateAsync({ id: request.id, comment: text }), 'Approved.')}
                            sx={{ ...primaryButtonSx, minHeight: 40 }}
                        >
                            Approve
                        </Button>
                        <Button
                            variant="outlined"
                            startIcon={<CloseRoundedIcon />}
                            disabled={busy}
                            onClick={reject}
                            sx={{
                                ...secondaryButtonSx,
                                minHeight: 40,
                                '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
                            }}
                        >
                            Reject
                        </Button>
                    </>
                )}
                {request.canRecall && (
                    <Button
                        variant="outlined"
                        startIcon={<UndoRoundedIcon />}
                        disabled={busy}
                        onClick={() => void run(() => actions.recall.mutateAsync({ id: request.id, comment: text }), 'Request recalled.')}
                        sx={{ ...secondaryButtonSx, minHeight: 40 }}
                    >
                        Recall request
                    </Button>
                )}
            </Box>
        </Box>
    );
}
