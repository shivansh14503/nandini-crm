'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { SubOpportunityView } from '@/components/sub-opportunities/SubOpportunityView';
import { useSubOpportunity } from '@/hooks/queries/useSubOpportunities';

function SubOpportunityDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar (CRM-660), the same request the view reads.
    const { data: record } = useSubOpportunity(id);
    const recordTitle = record?.details?.organizationName || record?.subOpportunityCode || '';
    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading sub-opportunity..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="sub-opportunity" entity={record} title={recordTitle} listHref={ROUTES.SUB_OPPORTUNITIES}>
                <Navbar />
                <RecordApprovalBanner module="sub-opportunities" entityId={id} page />
                <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                    <SubOpportunityView subOpportunityId={id} />
                </Container>
            </RecordWorkspace>
        </Box>
    );
}

/** /sub-opportunities/:id: a sub-opportunity's record page (CRM-473), with its submodules sidebar (CRM-660). */
export default function SubOpportunityDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading sub-opportunity..." />}>
            <SubOpportunityDetailContent />
        </Suspense>
    );
}
