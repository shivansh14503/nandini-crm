'use client';

import { Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Box } from '@mui/material';
import { FollowUpHistoryLayout } from '@/components/common/FollowUpHistory/FollowUpHistoryLayout';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { Navbar } from '@/components/layout/Navbar';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { PendingPage } from '@/components/layout/PendingPage';
import LeadForm from '@/components/leads/LeadForm';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { useLead } from '@/hooks/queries';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';

function LeadDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar.
    const { data: record, error } = useLead(id);
    const recordTitle = record?.name ?? '';
    const router = useRouter();
    // A merged-away record (an old link or bookmark) opens its surviving record instead (DAT-02).
    const mergedToast = useMergedRecordRedirect('leads', error, (survivorId) => router.replace(ROUTES.LEAD_DETAIL(survivorId)), { recordId: id });

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading lead details..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="lead" entity={record} title={recordTitle} listHref={ROUTES.LEADS}>
                <Navbar />
                <RecordApprovalBanner module="leads" entityId={id} page />

                <FollowUpHistoryLayout entityType="leads" recordId={id} recordLabel="Lead">
                    <LeadForm mode="view" leadId={id} />
                </FollowUpHistoryLayout>
            </RecordWorkspace>
            {mergedToast}
        </Box>
    );
}

export default function LeadDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading lead..." />}>
            <LeadDetailContent />
        </Suspense>
    );
}
