'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { SubOpportunityView } from '@/components/sub-opportunities/SubOpportunityView';

function SubOpportunityDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading sub-opportunity..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <RecordApprovalBanner module="sub-opportunities" entityId={id} page />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <SubOpportunityView subOpportunityId={id} />
            </Container>
        </Box>
    );
}

/** /sub-opportunities/:id: a sub-opportunity's record page (CRM-473). */
export default function SubOpportunityDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading sub-opportunity..." />}>
            <SubOpportunityDetailContent />
        </Suspense>
    );
}
