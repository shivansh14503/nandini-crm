'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { SubOpportunityEditor } from '@/components/sub-opportunities/SubOpportunityEditor';

function CreateSubOpportunityContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading opportunity..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 4 }}>
                <SubOpportunityEditor mode="create" opportunityId={id} />
            </Container>
        </Box>
    );
}

/** /opportunities/:id/sub-opportunity: Create Sub-opportunity, an invoice for part of the opportunity (CRM-473). */
export default function CreateSubOpportunityPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading opportunity..." />}>
            <CreateSubOpportunityContent />
        </Suspense>
    );
}
