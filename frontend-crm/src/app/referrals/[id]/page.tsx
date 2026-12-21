'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { Navbar } from '@/components/layout/Navbar';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { PendingPage } from '@/components/layout/PendingPage';
import ReferralForm from '@/components/referrals/ReferralForm';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { useReferral } from '@/hooks/queries';

function ReferralDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar (Customers, CRM-659).
    const { data: record } = useReferral(id || undefined);
    const recordTitle = record?.name ?? '';

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading referral..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="referral" entity={record} title={recordTitle} listHref={ROUTES.REFERRALS}>
                <Navbar />
                <RecordApprovalBanner module="referrals" entityId={id} page />
                <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                    <ReferralForm mode="view" referralId={id} />
                </Container>
            </RecordWorkspace>
        </Box>
    );
}

export default function ReferralDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading referral..." />}>
            <ReferralDetailContent />
        </Suspense>
    );
}
