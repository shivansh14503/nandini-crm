'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { DashboardPage } from '@/components/dashboards/DashboardPage';
import { PendingPage } from '@/components/layout/PendingPage';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading dashboard..." />;

function SignedInDashboard() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const params = useSearchParams();

    if (loading) return pending;
    if (!user) return null;
    return <DashboardPage id={params.get('id') || null} tv={params.get('tv') === '1'} />;
}

/**
 * /dashboard (RPT-01): what the user's page opens on, or `?id=<screen or dashboard>`; `&tv=1` shows it on a wall. Every hook
 * runs inside the Suspense boundary (useSearchParams needs one), so Next can prerender the route.
 */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedInDashboard />
        </Suspense>
    );
}
