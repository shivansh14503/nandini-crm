'use client';

import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { ClampedText } from '@/components/common/ClampedText';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import type { ApprovalRequest } from '@/types/approval.types';
import { fmtInstant } from '@/utils/formats';
import { dealOver, discountsInShort, money, overPolicyText, type DealOver } from './approvalFigures';
import { ApprovalRecordHeading } from './ApprovalRecordHeading';
import { Requester, RequestStatusChip } from './ApprovalRequestDetail';
import { REQUEST_STATUS_LABELS } from './approvalUi';

const noteSx = { fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

/** "Waiting for admin or Shivansh Kavatra (you)"; once it ended, who ended it and when. */
function whereItStands(request: ApprovalRequest, reader: string | undefined): string | null {
    if (request.closedAt) return `${REQUEST_STATUS_LABELS[request.status]} by ${request.closedByName ?? 'the CRM'} on ${fmtInstant(request.closedAt)}`;
    const step = request.steps.find((s) => s.state === 'current');
    if (!step) return null;
    const names = step.tasks.filter((t) => t.status === 'waiting').map((t) => (t.approver.toLowerCase() === reader?.toLowerCase() ? `${t.approverName} (you)` : t.approverName));
    if (names.length === 0) return null;
    const last = names[names.length - 1];
    const people = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${step.mode === 'all' ? 'and' : 'or'} ${last}` : last;
    return `Waiting for ${people}`;
}

/** Asked for, permissible and over by, as the popup's table heads them. */
function Figures({ over }: { over: DealOver }) {
    const figures = [
        { label: 'Asked for', amount: over.asked, color: 'var(--crm-slate-900)', weight: 700 },
        { label: 'Permissible', amount: over.permissible, color: 'var(--crm-slate-700)', weight: 500 },
        { label: 'Over by', amount: over.overBy, color: 'var(--crm-red-700)', weight: 700 },
    ];
    return (
        <Box component="dl" sx={{ m: 0, display: 'flex', flexWrap: 'wrap', columnGap: { xs: 2.5, sm: 3.5 }, rowGap: 1 }}>
            {figures.map(({ label, amount, color, weight }) => (
                <Box key={label} sx={{ textAlign: { xs: 'left', md: 'right' } }}>
                    <Typography component="dt" sx={{ fontSize: '0.75rem', fontWeight: 600, lineHeight: 1.5, whiteSpace: 'nowrap', color: 'var(--mui-palette-text-secondary)' }}>
                        {label}
                    </Typography>
                    <Typography component="dd" sx={{ m: 0, fontSize: '1rem', lineHeight: 1.4, fontWeight: weight, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color }}>
                        {money(amount)}
                    </Typography>
                </Box>
            ))}
        </Box>
    );
}

/**
 * A request in a list (the Approvals page, the admin's request log), as a card in the popup's look (CRM-740): the record
 * and where it stands, who asked, why in short with the figures of a discount, and who it waits for.
 */
export function ApprovalRequestRow({ request, onOpen }: { request: ApprovalRequest; onOpen: () => void }) {
    const { user } = useAuth();
    const over = request.discounts.length > 0 ? dealOver(request.discounts) : null;
    const why = over ? discountsInShort(request.discounts) : request.reasons.join(' · ');
    const standing = whereItStands(request, user?.username);
    return (
        <Box
            component="li"
            sx={{
                listStyle: 'none',
                borderRadius: '12px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                overflow: 'hidden',
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', columnGap: 2, rowGap: 1, px: { xs: 1.5, sm: 2 }, py: 1.5, borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                <ApprovalRecordHeading request={request} />
                <RequestStatusChip request={request} large />
            </Box>
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '220px minmax(0, 1fr) auto' },
                    alignItems: { md: 'center' },
                    columnGap: 3,
                    rowGap: 1.5,
                    px: { xs: 1.5, sm: 2 },
                    py: 1.75,
                }}
            >
                <Requester request={request} compact />
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '1.05rem', lineHeight: 1.4, fontWeight: 800, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{over ? overPolicyText(over) : request.processName}</Typography>
                    {why && <ClampedText sx={{ mt: 0.25, fontSize: '0.85rem', lineHeight: 1.5, color: 'var(--crm-slate-700)' }}>{why}</ClampedText>}
                </Box>
                {over && <Figures over={over} />}
            </Box>
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 1.5,
                    px: { xs: 1.5, sm: 2 },
                    py: 1,
                    borderTop: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                }}
            >
                <Typography sx={{ ...noteSx, flex: '1 1 200px', minWidth: 0 }}>{standing}</Typography>
                <Button
                    variant={request.canDecide ? 'contained' : 'outlined'}
                    onClick={onOpen}
                    aria-label={`${request.canDecide ? 'Decide' : 'Details'}: ${request.recordLabel}`}
                    sx={{ ...(request.canDecide ? primaryButtonSx : secondaryButtonSx), minHeight: 40, minWidth: 104, ml: 'auto' }}
                >
                    {request.canDecide ? 'Decide' : 'Details'}
                </Button>
            </Box>
        </Box>
    );
}
