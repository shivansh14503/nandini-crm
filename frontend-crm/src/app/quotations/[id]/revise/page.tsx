'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { CreateQuoteForm } from '@/components/quotations/CreateQuoteForm';

/** "Revise Quotation" (Jira CRM-235): the next version of quotation :id. `?from=opportunity` takes the opportunity's lines (CRM-250). */
function QuotationReviseContent() {
    const params = useParams();
    const search = useSearchParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();

    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading quotation..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />

            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 4 }}>
                <CreateQuoteForm mode="revise" quotationId={id} reviseFromOpportunity={search?.get('from') === 'opportunity'} />
            </Container>
        </Box>
    );
}

export default function QuotationRevisePage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading quotation..." />}>
            <QuotationReviseContent />
        </Suspense>
    );
}
