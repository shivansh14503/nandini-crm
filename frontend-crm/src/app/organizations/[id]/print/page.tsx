'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useOrganization } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function OrganizationPrintContent() {
    const showNumber = useShowRecordNumber();
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useOrganization(id).data;
    const title = record ? [showNumber('organization') ? record.accountCode : '', record.organizationName].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="ORGANIZATION" recordId={id} recordTitle={title} detailHref={ROUTES.ORGANIZATION_DETAIL(id)} />;
}

export default function OrganizationPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <OrganizationPrintContent />
        </Suspense>
    );
}
