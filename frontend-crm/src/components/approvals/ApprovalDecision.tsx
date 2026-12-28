'use client';

import React, { useId, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useApprovalActions } from '@/hooks/queries/useApprovals';
import type { ApprovalRequest } from '@/types/approval.types';
import { panelTitleSx } from './ApprovalPeople';

const buttonSx = { flex: '1 1 0', minWidth: 0, minHeight: 44, fontSize: '0.875rem', fontWeight: 700 } as const;
const REASON_NEEDED = 'Say why you are rejecting it.';

/**
 * The reader's part of a request: Reject and Approve for the people asked (a rejection must say why), Recall for its
 * requester or an admin who isn't an approver, with one comment box. Nothing when the reader can do neither.
 */
export function ApprovalDecision({ request, onDone }: { request: ApprovalRequest; onDone?: (message: string) => void }) {
    const actions = useApprovalActions();
    const commentId = useId();
    const [comment, setComment] = useState('');
    const [reasonMissing, setReasonMissing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    if (!request.canDecide && !request.canRecall) return null;
    const busy = actions.approve.isPending || actions.reject.isPending || actions.recall.isPending;
    const text = comment.trim() ? comment : null;

    const run = async (work: () => Promise<unknown>, message: string) => {
        setError(null);
        setReasonMissing(false);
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
            setReasonMissing(true);
            document.getElementById(commentId)?.focus();
            return;
        }
        void run(() => actions.reject.mutateAsync({ id: request.id, comment: text }), 'Rejected.');
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            <Typography component="h3" sx={panelTitleSx}>
                {request.canDecide ? 'Your decision' : 'Take it back'}
            </Typography>
            <Box sx={{ minWidth: 0 }}>
                <Typography component="label" htmlFor={commentId} sx={{ display: 'block', mb: 0.75, fontSize: '0.875rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                    Comment{' '}
                    <Box component="span" sx={{ fontWeight: 400, color: 'var(--mui-palette-text-secondary)' }}>
                        {request.canDecide ? '(needed only if you reject)' : '(optional)'}
                    </Box>
                </Typography>
                <LongTextInput
                    label="Comment"
                    value={comment}
                    onChange={(value) => {
                        setComment(value);
                        setReasonMissing(false);
                    }}
                    error={reasonMissing ? REASON_NEEDED : undefined}
                    htmlInputProps={{ id: commentId }}
                />
            </Box>
            {error && <Alert severity="error">{error}</Alert>}
            <Box sx={{ display: 'flex', gap: 1.25, minWidth: 0 }}>
                {request.canDecide && (
                    <>
                        <Button
                            variant="outlined"
                            startIcon={<CloseRoundedIcon />}
                            disabled={busy}
                            onClick={reject}
                            sx={{
                                ...secondaryButtonSx,
                                ...buttonSx,
                                color: 'var(--crm-red-700)',
                                borderColor: 'var(--mui-palette-error-softBorder)',
                                backgroundColor: 'var(--mui-palette-background-paper)',
                                '&:hover': { color: 'var(--crm-red-700)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-main)' },
                            }}
                        >
                            Reject
                        </Button>
                        <Button
                            variant="contained"
                            startIcon={<CheckRoundedIcon />}
                            disabled={busy}
                            onClick={() => void run(() => actions.approve.mutateAsync({ id: request.id, comment: text }), 'Approved.')}
                            sx={{ ...primaryButtonSx, ...buttonSx, color: '#ffffff' }}
                        >
                            Approve
                        </Button>
                    </>
                )}
                {request.canRecall && (
                    <Button
                        variant="outlined"
                        startIcon={<UndoRoundedIcon />}
                        disabled={busy}
                        onClick={() => void run(() => actions.recall.mutateAsync({ id: request.id, comment: text }), 'Request recalled.')}
                        sx={{ ...secondaryButtonSx, ...buttonSx, backgroundColor: 'var(--mui-palette-background-paper)' }}
                    >
                        Recall request
                    </Button>
                )}
            </Box>
        </Box>
    );
}
