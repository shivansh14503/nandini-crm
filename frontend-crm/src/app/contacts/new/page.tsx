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
import ContactForm from '@/components/contacts/ContactForm';

/**
 * `/contacts/new?organizationId=` (Create Contact on an organization's Contacts submodule, CRM-303) opens the form with
 * that organization filled in. Every hook, the query string included, runs inside the page's Suspense boundary so Next
 * can validate the route's instant navigation (CRM-316).
 */
function NewContactContent() {
    const searchParams = useSearchParams();
    const { user, loading } = useAuth();
    // Next keeps this page alive (cacheComponents): the form starts over on every return and for every organization.
    const viewKey = useFreshOnReturn();
    const organizationId = searchParams?.get('organizationId') || undefined;
    const organization = useOrganization(organizationId);

    useRequireAuth();

    if (loading || (organizationId && organization.isPending)) return <PendingPage variant="form" label="Loading..." />;
    if (!user) return null;

    // An organization that can't be read (gone, no access) just leaves the form empty.
    const initialData = organization.data ? { organizationName: organization.data.organizationName, organizationId: organization.data.id } : undefined;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />

            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                {/* ── Form with top action bar & breadcrumbs in a single row ── */}
                <ContactForm key={`${viewKey}:${organizationId ?? ''}`} mode="create" initialData={initialData} />
            </Container>
        </Box>
    );
}

export default function NewContactPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading..." />}>
            <NewContactContent />
        </Suspense>
    );
}
