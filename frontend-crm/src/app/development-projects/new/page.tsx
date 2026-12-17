'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useFreshOnReturn } from '@/hooks/useFreshOnReturn';
import { useOpportunity } from '@/hooks/queries';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import DevelopmentProjectForm, { type OpportunityFilledField } from '@/components/development-projects/DevelopmentProjectForm';
import { offersDevProject } from '@/components/development-projects/CreateDevProjectButton';
import type { DevelopmentProjectFormData } from '@/types/developmentProject.types';
import type { Opportunity } from '@/types/opportunity.types';
import { opportunityTallySerial } from '@/utils/tallySerial';

/**
 * What a project takes from the won opportunity it starts from (owner's answer Q2, CRM-315). The values it fills in
 * are locked (CRM-319); a field the opportunity left empty stays editable.
 */
function fromOpportunity(opp: Opportunity): Partial<DevelopmentProjectFormData> {
    return {
        organizationName: opp.organizationName,
        organizationId: opp.organizationId,
        contact: opp.contact,
        contactId: opp.contactId,
        contactNumber: opp.contactNumber ?? '',
        contactEmail: opp.contactEmail ?? '',
        tallySerialNo: opportunityTallySerial(opp),
        projectAmount: Number(opp.grandTotal) > 0 ? Number(opp.grandTotal).toFixed(2) : '',
        // The advance the deal recorded (CRM-387) is the project's advance (CRM-409); none leaves both editable.
        ...(Number(opp.advanceAmount) > 0 ? { advanceReceived: 'Yes', advanceAmount: Number(opp.advanceAmount).toFixed(2) } : {}),
    };
}

const OPPORTUNITY_FIELDS: readonly OpportunityFilledField[] = ['organizationName', 'contact', 'contactNumber', 'contactEmail', 'tallySerialNo', 'projectAmount', 'advanceAmount'];

/**
 * `/development-projects/new?opportunityId=` (the opportunity's "Create Development Project" button) fills the form in
 * from that opportunity. Every hook, the query string included, runs inside the page's Suspense boundary so Next can
 * validate the route's instant navigation (CRM-316).
 */
function NewDevelopmentProjectContent() {
    const searchParams = useSearchParams();
    const { user, loading } = useAuth();
    // Next keeps this page alive (cacheComponents): the form starts over on every return and for every opportunity.
    const viewKey = useFreshOnReturn();
    const opportunityId = searchParams?.get('opportunityId') || undefined;
    const opportunity = useOpportunity(opportunityId);

    useRequireAuth();

    if (loading || (opportunityId && opportunity.isPending)) return <PendingPage variant="form" label="Loading..." />;
    if (!user) return null;

    // An opportunity that can't be read (gone, no access), or that doesn't offer a project (not at PO / Advance
    // Received, e.g. a closed deal, CRM-585), just leaves the form empty.
    const source = opportunity.data && offersDevProject(opportunity.data.salesStage) ? opportunity.data : undefined;
    const initialData = source ? fromOpportunity(source) : undefined;
    const opportunityFields = initialData ? OPPORTUNITY_FIELDS.filter((field) => String(initialData[field] ?? '').trim()) : [];

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <DevelopmentProjectForm
                    key={`${viewKey}:${opportunityId ?? ''}`}
                    mode="create"
                    initialData={initialData}
                    opportunityFields={opportunityFields}
                />
            </Container>
        </Box>
    );
}

export default function NewDevelopmentProjectPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading..." />}>
            <NewDevelopmentProjectContent />
        </Suspense>
    );
}
