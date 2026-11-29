'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { CreateQuoteForm } from '@/components/quotations/CreateQuoteForm';

function QuotationEditContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();

    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading quotation editor..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />

            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 4 }}>
                <CreateQuoteForm mode="edit" quotationId={id} />
            </Container>
        </Box>
    );
}

export default function QuotationEditPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading quotation editor..." />}>
            <QuotationEditContent />
        </Suspense>
    );
}
