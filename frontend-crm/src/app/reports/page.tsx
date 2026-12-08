'use client';

import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { PendingPage } from '@/components/layout/PendingPage';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { ReportsListView } from '@/components/reports/ReportsListView';

/** /reports: saved reports (RPT-02), the user's own and those shared with their role. */
export default function ReportsPage() {
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="list" label="Loading reports..." />;
    if (!user) return null;

    return (
        <AppPageLayout breadcrumbItems={[{ label: 'Reports' }]}>
            <ReportsListView />
        </AppPageLayout>
    );
}
