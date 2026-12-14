'use client';

import { Suspense } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { PendingPage } from '@/components/layout/PendingPage';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { SubOpportunitiesListView } from '@/components/sub-opportunities/SubOpportunitiesListView';

function SubOpportunitiesContent() {
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="list" label="Loading sub-opportunities..." />;
    if (!user) return null;

    return (
        <AppPageLayout breadcrumbItems={[{ label: 'Sales' }, { label: 'Sub-opportunities' }]}>
            <SubOpportunitiesListView />
        </AppPageLayout>
    );
}

/** /sub-opportunities: invoices raised for part of an opportunity (CRM-473). */
export default function SubOpportunitiesPage() {
    return (
        <Suspense fallback={<PendingPage variant="list" label="Loading sub-opportunities..." />}>
            <SubOpportunitiesContent />
        </Suspense>
    );
}
