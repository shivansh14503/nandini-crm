'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import DevelopmentProjectForm from '@/components/development-projects/DevelopmentProjectForm';

function DevelopmentProjectDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading project..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <RecordApprovalBanner module="development-projects" entityId={id} page />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <DevelopmentProjectForm mode="view" projectId={id} />
            </Container>
        </Box>
    );
}

export default function DevelopmentProjectDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading project..." />}>
            <DevelopmentProjectDetailContent />
        </Suspense>
    );
}
