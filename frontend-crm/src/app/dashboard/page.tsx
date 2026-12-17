'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { PendingPage } from '@/components/layout/PendingPage';
import { DashboardView } from '@/components/dashboards/DashboardView';

function DashboardPageContent() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const params = useSearchParams();
    const id = params?.get('id') || null;
    const tv = params?.get('tv') === '1';

    if (loading) return <PendingPage variant="page" label="Loading dashboard..." />;
    if (!user) return null;

    return (
        <AppPageLayout>
            <DashboardView id={id} tv={tv} />
        </AppPageLayout>
    );
}

/**
 * /dashboard (RPT-01): the user's home dashboard, or `?id=<dashboard>`; `&tv=1` opens it in TV mode (CRM-609). Every hook runs inside the Suspense boundary
 * (useSearchParams needs one), so Next can prerender the route.
 */
export default function DashboardPage() {
    return (
        <Suspense fallback={<PendingPage variant="page" label="Loading dashboard..." />}>
            <DashboardPageContent />
        </Suspense>
    );
}
