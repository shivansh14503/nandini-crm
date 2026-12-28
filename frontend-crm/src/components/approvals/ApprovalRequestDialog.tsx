'use client';

import React, { useId } from 'react';
import { Alert, Box, Dialog, DialogContent, IconButton, Skeleton, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useApprovalRequest } from '@/hooks/queries/useApprovals';
import { ApprovalRecordHeading, recordHeadingSx } from './ApprovalRecordHeading';
import { ApprovalRequestPanes, RequestStatusChip } from './ApprovalRequestDetail';

/**
 * One approval request (AUT-03, redesigned in CRM-736): the record and where it stands, who asked and why with the
 * figures, the people asked and what they said, and the reader's decision. Opened from the Approvals page, a
 * notification, the dashboard and the admin's request log.
 */
export function ApprovalRequestDialog({ requestId, onClose, onDone }: { requestId: string; onClose: () => void; onDone?: (message: string) => void }) {
    const titleId = useId();
    const request = useApprovalRequest(requestId);
    const data = request.data;

    return (
        <Dialog open onClose={onClose} maxWidth={false} fullWidth aria-labelledby={titleId} slotProps={{ paper: { sx: { ...phoneDialogPaperSx, maxWidth: 960 } } }}>
            <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'flex-start', gap: 1.5, px: { xs: 2, sm: 3 }, py: 2, borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', columnGap: 2, rowGap: 1 }}>
                    {data ? (
                        <>
                            <ApprovalRecordHeading request={data} titleId={titleId} />
                            <RequestStatusChip request={data} large />
                        </>
                    ) : (
                        <Typography id={titleId} component="h2" sx={recordHeadingSx}>
                            Approval request
                        </Typography>
                    )}
                </Box>
                <IconButton
                    onClick={onClose}
                    aria-label="Close"
                    sx={{
                        width: 40,
                        height: 40,
                        mt: -0.75,
                        mr: -1,
                        borderRadius: '10px',
                        color: 'var(--mui-palette-text-secondary)',
                        '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                    }}
                >
                    <CloseRoundedIcon sx={{ fontSize: 22 }} />
                </IconButton>
            </Box>
            <DialogContent sx={{ p: 0, minWidth: 0 }}>
                {data ? (
                    <ApprovalRequestPanes request={data} onDone={onDone} />
                ) : (
                    <Box sx={{ p: { xs: 2, sm: 3 } }}>
                        {request.isLoading ? <Skeleton variant="rounded" height={260} /> : <Alert severity="error">{errorMessage(request.error, 'Could not load the request.')}</Alert>}
                    </Box>
                )}
            </DialogContent>
        </Dialog>
    );
}
