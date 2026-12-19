'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import ActivityForm from '@/components/activities/ActivityForm';

/** An activity's own page (no related-modules workspace: its related record is a link on the page). */
function ActivityDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading activity..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <RecordApprovalBanner module="activities" entityId={id} page />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <ActivityForm key={id} mode="view" activityId={id} />
            </Container>
        </Box>
    );
}

export default function ActivityDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading activity..." />}>
            <ActivityDetailContent />
        </Suspense>
    );
}
