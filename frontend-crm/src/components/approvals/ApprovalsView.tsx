'use client';

import React, { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Alert, Box, Button, Skeleton, Typography } from '@mui/material';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import HowToRegOutlinedIcon from '@mui/icons-material/HowToRegOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { AppToast } from '@/components/common/AppToast';
import { EmptyState, PillTabs, errorMessage, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useApprovalSummary, useMyApprovals } from '@/hooks/queries/useApprovals';
import type { MyApprovalsTab } from '@/types/approval.types';
import { ApprovalRequestDialog } from './ApprovalRequestDialog';
import { ApprovalRequestRow } from './ApprovalRequestRow';

const EMPTY: Record<MyApprovalsTab, { title: string; description: string }> = {
    waiting: { title: 'Nothing is waiting for you', description: 'When a record needs your approval it shows here, and you get a notification.' },
    sent: { title: 'You have not asked for an approval', description: 'Records of yours that needed approval show here with where they stand.' },
    decided: { title: 'No decisions yet', description: 'Requests you approved or rejected show here.' },
};

/**
 * /approvals (AUT-03, Jira CRM-419): the requests waiting for the reader's decision, the ones they sent and the ones
 * they decided. A request opens in a dialog (`?request=<id>`, the link of an approval notification) with its steps
 * and Approve / Reject / Recall.
 */
export function ApprovalsView() {
    const router = useRouter();
    const pathname = usePathname();
    const params = useSearchParams();
    const requestId = params.get('request');
    const [tab, setTab] = useState<MyApprovalsTab>('waiting');
    const summary = useApprovalSummary();
    const list = useMyApprovals(tab);
    const [toast, setToast] = useState<{ open: boolean; message: string }>({ open: false, message: '' });
    const items = list.data?.pages.flatMap((p) => p.items) ?? [];

    const open = (id: string | null) => router.replace(id ? `${pathname}?request=${encodeURIComponent(id)}` : pathname, { scroll: false });

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ minWidth: 0 }}>
                <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    Approvals
                </Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                    Records that need a decision before they go further. A record can&apos;t be changed while its request is waiting.
                </Typography>
            </Box>
            {summary.data && !summary.data.enabled && <Alert severity="info">Approvals are switched off, so no new requests are made.</Alert>}

            <PillTabs<MyApprovalsTab>
                items={[
                    { key: 'waiting', label: 'Waiting for me', icon: <FactCheckOutlinedIcon sx={{ fontSize: 18 }} />, count: summary.data?.waiting },
                    { key: 'sent', label: 'Sent by me', icon: <SendOutlinedIcon sx={{ fontSize: 18 }} /> },
                    { key: 'decided', label: 'Decided by me', icon: <HowToRegOutlinedIcon sx={{ fontSize: 18 }} /> },
                ]}
                value={tab}
                onChange={setTab}
            />

            <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                {list.isLoading ? (
                    <Skeleton variant="rounded" height={160} />
                ) : list.isError ? (
                    <Alert severity="error">{errorMessage(list.error, 'Could not load the requests.')}</Alert>
                ) : items.length === 0 ? (
                    <EmptyState icon={<FactCheckOutlinedIcon sx={{ fontSize: 36 }} />} title={EMPTY[tab].title} description={EMPTY[tab].description} />
                ) : (
                    <>
                        <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                            {items.map((request) => (
                                <ApprovalRequestRow key={request.id} request={request} onOpen={() => open(request.id)} />
                            ))}
                        </Box>
                        {list.hasNextPage && (
                            <Button variant="outlined" sx={{ ...secondaryButtonSx, alignSelf: 'center', minHeight: 40 }} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                                {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
                            </Button>
                        )}
                    </>
                )}
            </Box>

            {requestId && <ApprovalRequestDialog key={requestId} requestId={requestId} onClose={() => open(null)} onDone={(message) => setToast({ open: true, message })} />}
            <AppToast open={toast.open} message={toast.message} severity="success" onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
