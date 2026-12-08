'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useOpportunity } from '@/hooks/queries';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import DevelopmentProjectForm from '@/components/development-projects/DevelopmentProjectForm';
import type { DevelopmentProjectFormData } from '@/types/developmentProject.types';
import type { Opportunity } from '@/types/opportunity.types';

/** What a project takes from the won opportunity it starts from (owner's answer Q2, CRM-315); all editable. */
function fromOpportunity(opp: Opportunity): Partial<DevelopmentProjectFormData> {
    return {
        organizationName: opp.organizationName,
        organizationId: opp.organizationId,
        contact: opp.contact,
        contactId: opp.contactId,
        contactNumber: opp.contactNumber ?? '',
        contactEmail: opp.contactEmail ?? '',
        tallySerialNo: opp.tallySerialNo ?? '',
        projectAmount: Number(opp.grandTotal) > 0 ? Number(opp.grandTotal).toFixed(2) : '',
    };
}

/** `?opportunityId=` (the opportunity's "Create Development Project" button) fills the form in from it. */
function NewDevelopmentProject() {
    const opportunityId = useSearchParams().get('opportunityId') ?? undefined;
    const opportunity = useOpportunity(opportunityId);

    if (opportunityId && opportunity.isPending) return <PendingPage variant="form" label="Loading the opportunity..." />;
    // An opportunity that can't be read (gone, no access) just leaves the form empty.
    const initialData = opportunity.data ? fromOpportunity(opportunity.data) : undefined;
    return <DevelopmentProjectForm key={opportunityId ?? 'new'} mode="create" initialData={initialData} />;
}

export default function NewDevelopmentProjectPage() {
    const { user, loading } = useAuth();

    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <Suspense fallback={<PendingPage variant="form" label="Loading..." />}>
                    <NewDevelopmentProject />
                </Suspense>
            </Container>
        </Box>
    );
}
