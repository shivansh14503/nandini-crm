'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { PendingPage } from '@/components/layout/PendingPage';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { ReportBuilder } from '@/components/reports/ReportBuilder';
import { ROUTES } from '@/config/constants';
import { CRM_MODULE_KEYS } from '@/types/formConfig.types';
import type { ReportModule } from '@/types/report.types';

/** /reports/new (RPT-02): builds a new report; `?module=leads` starts on that module. */
function NewReportContent() {
    const { user, loading } = useAuth();
    const params = useSearchParams();
    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading report builder..." />;
    if (!user) return null;

    const asked = params?.get('module') ?? '';
    const startModule = (CRM_MODULE_KEYS as readonly string[]).includes(asked) ? (asked as ReportModule) : undefined;
    return (
        <AppPageLayout breadcrumbItems={[{ label: 'Reports', href: ROUTES.REPORTS }, { label: 'New report' }]}>
            <ReportBuilder initialModule={startModule} />
        </AppPageLayout>
    );
}

export default function NewReportPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading report builder..." />}>
            <NewReportContent />
        </Suspense>
    );
}
