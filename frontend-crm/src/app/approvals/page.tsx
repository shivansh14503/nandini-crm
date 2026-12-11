'use client';

import { Suspense } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { PendingPage } from '@/components/layout/PendingPage';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { ApprovalsView } from '@/components/approvals/ApprovalsView';

function ApprovalsContent() {
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="list" label="Loading approvals..." />;
    if (!user) return null;

    return (
        <AppPageLayout breadcrumbItems={[{ label: 'Approvals' }]}>
            <ApprovalsView />
        </AppPageLayout>
    );
}

/** /approvals: the signed-in user's approval requests (AUT-03); `?request=<id>` opens one. */
export default function ApprovalsPage() {
    return (
        <Suspense fallback={<PendingPage variant="list" label="Loading approvals..." />}>
            <ApprovalsContent />
        </Suspense>
    );
}
