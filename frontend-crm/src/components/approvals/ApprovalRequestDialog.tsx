'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, Typography } from '@mui/material';
import { RecordLink } from '@/components/common/RecordLink';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useApprovalRequest } from '@/hooks/queries/useApprovals';
import { ApprovalRequestActions, ApprovalRequestSteps, RequestStatusChip } from './ApprovalRequestDetail';

/**
 * One approval request (AUT-03): the record, why it needs approval, every step with the people asked and what they
 * said, and Approve / Reject / Recall for whoever may. Opened from the Approvals page, a notification and the
 * admin's request log.
 */
export function ApprovalRequestDialog({ requestId, onClose, onDone }: { requestId: string; onClose: () => void; onDone?: (message: string) => void }) {
    const router = useRouter();
    const request = useApprovalRequest(requestId);
    const data = request.data;

    return (
        <Dialog open onClose={onClose} maxWidth="sm" fullWidth slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)', pb: 1 }}>Approval request</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                {request.isLoading ? (
                    <Skeleton variant="rounded" height={180} />
                ) : request.isError || !data ? (
                    <Alert severity="error">{errorMessage(request.error, 'Could not load the request.')}</Alert>
                ) : (
                    <>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>{data.recordType}</Typography>
                            <RecordLink
                                href={data.recordHref}
                                onOpen={() => router.push(data.recordHref)}
                                sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-text-blue-700)', overflowWrap: 'anywhere' }}
                            >
                                {data.recordLabel}
                            </RecordLink>
                            <RequestStatusChip request={data} />
                        </Box>
                        <ApprovalRequestSteps request={data} />
                        <ApprovalRequestActions request={data} onDone={onDone} />
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
