'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { SubOpportunityEditor } from '@/components/sub-opportunities/SubOpportunityEditor';

function EditSubOpportunityContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading sub-opportunity..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 4 }}>
                <SubOpportunityEditor mode="edit" subOpportunityId={id} />
            </Container>
        </Box>
    );
}

/** /sub-opportunities/:id/edit: a Draft's lines, Invoice No and Invoice Date (CRM-473). */
export default function EditSubOpportunityPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading sub-opportunity..." />}>
            <EditSubOpportunityContent />
        </Suspense>
    );
}
