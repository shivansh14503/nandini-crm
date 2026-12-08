'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Alert } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { PendingPage } from '@/components/layout/PendingPage';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { ReportBuilder } from '@/components/reports/ReportBuilder';
import { SignInsReport } from '@/components/reports/SignInsReport';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useStandardReport } from '@/hooks/queries/useReports';
import { SIGN_INS_REPORT_ID, standardAsReport } from '@/types/report.types';
import { hasAdminArea } from '@/utils/adminRoles';

function StandardReportPageContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    useRequireAuth();
    const signIns = id === SIGN_INS_REPORT_ID;
    const report = useStandardReport(user && !signIns ? id : null);

    if (loading || (user && !signIns && report.isLoading)) return <PendingPage variant="detail" label="Loading report..." />;
    if (!user) return null;

    const name = signIns ? 'Sign-ins by user' : (report.data?.name ?? 'Report');
    return (
        <AppPageLayout breadcrumbItems={[{ label: 'Reports', href: ROUTES.REPORTS }, { label: name }]}>
            {signIns ? (
                hasAdminArea(user, 'monitoring') ? (
                    <SignInsReport />
                ) : (
                    <Alert severity="warning">Only people who can open the Audit Log can see sign-ins.</Alert>
                )
            ) : (
                <>
                    {report.isError && <Alert severity="error">{errorMessage(report.error, 'Could not open the report.')}</Alert>}
                    {report.data && <ReportBuilder key={report.data.id} report={standardAsReport(report.data)} />}
                </>
            )}
        </AppPageLayout>
    );
}

/**
 * /reports/standard/<id> (RPT-03): a ready-made report, read only (Save a copy to change it). Every hook runs inside
 * the Suspense boundary so Next can prerender and validate the route.
 */
export default function StandardReportPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading report..." />}>
            <StandardReportPageContent />
        </Suspense>
    );
}
