'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Box, Button, Typography } from '@mui/material';
import { RecordLink } from '@/components/common/RecordLink';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { smallText } from '@/components/settings/workflows/workflowUi';
import type { ApprovalRequest } from '@/types/approval.types';
import { fmtInstant } from '@/utils/formats';
import { RequestStatusChip } from './ApprovalRequestDetail';

/** A request in a list (the Approvals page, the admin's request log): the record, where it stands, who asked and why. */
export function ApprovalRequestRow({ request, onOpen }: { request: ApprovalRequest; onOpen: () => void }) {
    const router = useRouter();
    const waitingOn = request.status === 'pending' ? request.steps.find((s) => s.state === 'current') : undefined;
    return (
        <Box
            component="li"
            sx={{
                listStyle: 'none',
                p: 1.5,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                display: 'flex',
                gap: 1.5,
                flexWrap: 'wrap',
                alignItems: 'flex-start',
                minWidth: 0,
            }}
        >
            <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={smallText}>{request.recordType}</Typography>
                    <RecordLink
                        href={request.recordHref}
                        onOpen={() => router.push(request.recordHref)}
                        sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-text-blue-700)', overflowWrap: 'anywhere' }}
                    >
                        {request.recordLabel}
                    </RecordLink>
                    <RequestStatusChip request={request} />
                </Box>
                <Typography sx={{ ...smallText, mt: 0.5, color: 'var(--crm-slate-900)' }}>
                    {request.processName}
                    {request.reasons.length > 0 ? `: ${request.reasons.join('; ')}` : ''}
                </Typography>
                <Typography sx={smallText}>
                    Asked by {request.submittedByName} on {fmtInstant(request.submittedAt)}
                    {waitingOn ? ` · waiting on ${waitingOn.label}` : ''}
                    {request.closedAt ? ` · closed ${fmtInstant(request.closedAt)}${request.closedByName ? ` by ${request.closedByName}` : ''}` : ''}
                </Typography>
            </Box>
            <Button
                size="small"
                variant={request.canDecide ? 'contained' : 'outlined'}
                onClick={onOpen}
                sx={{ ...(request.canDecide ? primaryButtonSx : secondaryButtonSx), minHeight: 36, ml: 'auto' }}
            >
                {request.canDecide ? 'Decide' : 'Details'}
            </Button>
        </Box>
    );
}
