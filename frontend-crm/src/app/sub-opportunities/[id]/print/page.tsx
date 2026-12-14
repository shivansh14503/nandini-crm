'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useSubOpportunity } from '@/hooks/queries/useSubOpportunities';

function SubOpportunityPrintContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useSubOpportunity(id).data;
    const title = record ? [record.subOpportunityCode, record.details?.organizationName].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="OPPORTUNITY" recordKind="SUB_OPPORTUNITY" recordId={id} recordTitle={title} detailHref={ROUTES.SUB_OPPORTUNITY_DETAIL(id)} />;
}

/** /sub-opportunities/:id/print: printed with the opportunity PDF templates (CRM-474). */
export default function SubOpportunityPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <SubOpportunityPrintContent />
        </Suspense>
    );
}
