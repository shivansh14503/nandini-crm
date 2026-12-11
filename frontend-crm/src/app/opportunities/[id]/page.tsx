'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box } from '@mui/material';
import { FollowUpHistoryLayout } from '@/components/common/FollowUpHistory/FollowUpHistoryLayout';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { Navbar } from '@/components/layout/Navbar';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { PendingPage } from '@/components/layout/PendingPage';
import OpportunityForm from '@/components/opportunities/OpportunityForm';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { useOpportunity } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function OpportunityDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar.
    const { data: record } = useOpportunity(id);
    const showNumber = useShowRecordNumber();
    const recordTitle = (showNumber('opportunity') ? record?.opportunityCode : '') || record?.organizationName || '';

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading opportunity details..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="opportunity" entity={record} title={recordTitle} listHref={ROUTES.OPPORTUNITIES}>
                <Navbar />
                <RecordApprovalBanner module="opportunities" entityId={id} page />

                <FollowUpHistoryLayout entityType="opportunities" recordId={id} recordLabel="Opportunity">
                    <OpportunityForm mode="view" opportunityId={id} />
                </FollowUpHistoryLayout>
            </RecordWorkspace>
        </Box>
    );
}

export default function OpportunityDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading opportunity..." />}>
            <OpportunityDetailContent />
        </Suspense>
    );
}
