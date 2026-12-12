'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useOpportunity } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function OpportunityPrintContent() {
    const showNumber = useShowRecordNumber();
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useOpportunity(id).data;
    const title = record ? [showNumber('opportunity') ? record.opportunityCode : '', record.opportunityName, record.organizationName].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="OPPORTUNITY" recordId={id} recordTitle={title} detailHref={ROUTES.OPPORTUNITY_DETAIL(id)} />;
}

export default function OpportunityPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <OpportunityPrintContent />
        </Suspense>
    );
}
