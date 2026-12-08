'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Alert } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { PendingPage } from '@/components/layout/PendingPage';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { ReportBuilder } from '@/components/reports/ReportBuilder';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useReport } from '@/hooks/queries/useReports';

function ReportPageContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    useRequireAuth();
    const report = useReport(user ? id : null);

    if (loading || (user && report.isLoading)) return <PendingPage variant="detail" label="Loading report..." />;
    if (!user) return null;

    return (
        <AppPageLayout breadcrumbItems={[{ label: 'Reports', href: ROUTES.REPORTS }, { label: report.data?.name ?? 'Report' }]}>
            {report.isError && <Alert severity="error">{errorMessage(report.error, 'Could not open the report.')}</Alert>}
            {/* A save keeps the builder as it is (only the saved copy it compares with changes). */}
            {report.data && <ReportBuilder key={report.data.id} report={report.data} />}
        </AppPageLayout>
    );
}

/**
 * /reports/<id> (RPT-02): opens a saved report (its owner may change it; roles it is shared with read it). Every hook
 * runs inside the Suspense boundary, like the other record pages, so Next can prerender and validate the route.
 */
export default function ReportPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading report..." />}>
            <ReportPageContent />
        </Suspense>
    );
}
