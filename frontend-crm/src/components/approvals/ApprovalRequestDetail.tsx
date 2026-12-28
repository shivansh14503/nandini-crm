'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { ApprovalRequest } from '@/types/approval.types';
import { fmtInstant } from '@/utils/formats';
import { ApprovalDecision } from './ApprovalDecision';
import { ApprovalPeople } from './ApprovalPeople';
import { ApprovalReasons } from './ApprovalReasons';
import { chipSx, REQUEST_STATUS_LABELS, REQUEST_STATUS_SX } from './approvalUi';

/** Where a request stands. `large`: with a clock while it waits, for the popup's header. */
export function RequestStatusChip({ request, large = false }: { request: Pick<ApprovalRequest, 'status' | 'step' | 'steps'>; large?: boolean }) {
    const stepNote = request.status === 'pending' && request.steps.length > 1 ? ` (step ${request.step} of ${request.steps.length})` : '';
    return (
        <Box component="span" sx={{ ...chipSx, ...REQUEST_STATUS_SX[request.status], ...(large ? { gap: 0.75, px: 1.25, py: 0.5, fontSize: '0.75rem' } : {}) }}>
            {large && request.status === 'pending' && <ScheduleRoundedIcon aria-hidden sx={{ fontSize: 15 }} />}
            {REQUEST_STATUS_LABELS[request.status]}
            {stepNote}
        </Box>
    );
}

/** Who asked for the approval, and when. `compact`: in a request's card, with the date under the name. */
export function Requester({ request, compact = false }: { request: ApprovalRequest; compact?: boolean }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: compact ? 1.25 : 1.75, minWidth: 0 }}>
            <UserAvatar name={request.submittedByName} size={compact ? 38 : 46} />
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2 }}>
                <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.8rem', lineHeight: 1.4, color: 'var(--mui-palette-text-secondary)' }}>Asked by</Typography>
                    <Typography sx={{ fontSize: compact ? '0.94rem' : '1.125rem', lineHeight: 1.4, fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{request.submittedByName}</Typography>
                </Box>
                <Typography sx={{ ...(compact ? { flexBasis: '100%' } : {}), fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{fmtInstant(request.submittedAt)}</Typography>
            </Box>
        </Box>
    );
}

/**
 * A request (CRM-736): who asked and why on the left; who can approve, and the reader's decision, in a panel on the
 * right. The panel comes below on phones and tablets, and with `stacked` (a drawer) at any width.
 */
export function ApprovalRequestPanes({ request, onDone, stacked = false }: { request: ApprovalRequest; onDone?: (message: string) => void; stacked?: boolean }) {
    const divider = '1px solid var(--mui-palette-border-main)';
    const decides = request.canDecide || request.canRecall;
    return (
        <Box sx={{ display: 'flex', flexDirection: stacked ? 'column' : { xs: 'column', md: 'row' }, alignItems: 'stretch', minWidth: 0 }}>
            <Box sx={{ flex: 1, minWidth: 0, p: stacked ? 2 : { xs: 2, sm: 3 }, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
                <Requester request={request} />
                <ApprovalReasons need={request} title={request.processName} />
            </Box>
            <Box
                sx={{
                    flexShrink: 0,
                    width: stacked ? 'auto' : { xs: 'auto', md: 330 },
                    minWidth: 0,
                    p: stacked ? 2 : { xs: 2, sm: 3 },
                    borderTop: stacked ? divider : { xs: divider, md: 'none' },
                    borderLeft: stacked ? 'none' : { xs: 'none', md: divider },
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2.25,
                }}
            >
                <ApprovalPeople request={request} />
                {decides && (
                    <Box sx={{ pt: 2.25, borderTop: divider, minWidth: 0 }}>
                        <ApprovalDecision request={request} onDone={onDone} />
                    </Box>
                )}
            </Box>
        </Box>
    );
}
