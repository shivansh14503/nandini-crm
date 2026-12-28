'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useFreshOnReturn } from '@/hooks/useFreshOnReturn';
import { useOrganization } from '@/hooks/queries/useOrganizations';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import OpportunityForm from '@/components/opportunities/OpportunityForm';

/**
 * `/opportunities/new?organizationId=` (Create Opportunity on an organization's Opportunities submodule, CRM-303) opens
 * the form with that organization's name filled in. The name alone, as when it is typed: the save links the
 * opportunity to the organization of that name, so a name the user changes is never saved against this one.
 * `&productCategory=` (Create beside a product the customer hasn't bought, on its 360 tab, CRM-719) picks that category. Every
 * hook, the query string included, runs inside the page's Suspense boundary so Next can validate the route's instant
 * navigation (CRM-316).
 */
function NewOpportunityContent() {
    const searchParams = useSearchParams();
    const { user, loading } = useAuth();
    // Next keeps this page alive (cacheComponents): the form starts over on every return and for every organization.
    const viewKey = useFreshOnReturn();
    const organizationId = searchParams?.get('organizationId') || undefined;
    const productCategory = searchParams?.get('productCategory') || undefined;
    const organization = useOrganization(organizationId);

    useRequireAuth();

    if (loading || (organizationId && organization.isPending)) return <PendingPage variant="form" label="Loading opportunity creator..." />;
    if (!user) return null;

    // An organization that can't be read (gone, no access) just leaves the form empty.
    const initialData = {
        ...(organization.data ? { organizationName: organization.data.organizationName } : {}),
        ...(productCategory ? { productCategory: [productCategory] } : {}),
    };

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />

            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <OpportunityForm key={`${viewKey}:${organizationId ?? ''}:${productCategory ?? ''}`} mode="create" initialData={initialData} />
            </Container>
        </Box>
    );
}

export default function NewOpportunityPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading opportunity creator..." />}>
            <NewOpportunityContent />
        </Suspense>
    );
}
