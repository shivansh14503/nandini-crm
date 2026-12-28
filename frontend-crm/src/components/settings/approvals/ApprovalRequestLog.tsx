'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { ApprovalRequestDialog } from '@/components/approvals/ApprovalRequestDialog';
import { ApprovalRequestRow } from '@/components/approvals/ApprovalRequestRow';
import { REQUEST_STATUS_LABELS } from '@/components/approvals/approvalUi';
import { EmptyState, errorMessage, inputSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { smallText } from '@/components/settings/workflows/workflowUi';
import { useApprovalLog } from '@/hooks/queries/useApprovals';
import { REQUEST_STATUSES, type ApprovalModule, type ApprovalProcess, type RequestStatus } from '@/types/approval.types';

interface ApprovalRequestLogProps {
    module: ApprovalModule;
    processes: readonly ApprovalProcess[];
    onDone: (message: string) => void;
}

/** Every approval request of a module (newest first), filtered by process and status. An admin can recall a waiting one. */
export function ApprovalRequestLog({ module, processes, onDone }: ApprovalRequestLogProps) {
    const [processId, setProcessId] = useState('');
    const [status, setStatus] = useState<RequestStatus | ''>('');
    const [openId, setOpenId] = useState<string | null>(null);
    const log = useApprovalLog({ module, processId: processId || undefined, status: status || undefined });
    const items = log.data?.pages.flatMap((p) => p.items) ?? [];

    return (
        <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography sx={{ flex: '1 1 200px', fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Requests</Typography>
                <TextField select size="small" label="Process" value={processId} onChange={(e) => setProcessId(e.target.value)} sx={{ ...inputSx, flex: '1 1 200px', maxWidth: { sm: 280 } }}>
                    <MenuItem value="">All processes</MenuItem>
                    {processes.map((p) => (
                        <MenuItem key={p.id} value={p.id}>
                            {p.name}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value as RequestStatus | '')} sx={{ ...inputSx, flex: '1 1 180px', maxWidth: { sm: 220 } }}>
                    <MenuItem value="">All statuses</MenuItem>
                    {REQUEST_STATUSES.map((s) => (
                        <MenuItem key={s} value={s}>
                            {REQUEST_STATUS_LABELS[s]}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>
            <Typography sx={smallText}>Every request made for this module, with who was asked and what they decided. Decisions are also in the audit log.</Typography>
            {log.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : log.isError ? (
                <Alert severity="error">{errorMessage(log.error, 'Could not load the requests.')}</Alert>
            ) : items.length === 0 ? (
                <EmptyState icon={<HistoryRoundedIcon sx={{ fontSize: 36 }} />} title="Nothing here yet" description="When a record needs approval, its request shows up here." />
            ) : (
                <>
                    <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        {items.map((request) => (
                            <ApprovalRequestRow key={request.id} request={request} onOpen={() => setOpenId(request.id)} />
                        ))}
                    </Box>
                    {log.hasNextPage && (
                        <Button variant="outlined" sx={{ ...secondaryButtonSx, alignSelf: 'center', minHeight: 40 }} disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
                            {log.isFetchingNextPage ? 'Loading…' : 'Load more'}
                        </Button>
                    )}
                </>
            )}
            {openId && <ApprovalRequestDialog key={openId} requestId={openId} onClose={() => setOpenId(null)} onDone={onDone} />}
        </Box>
    );
}
