'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useLead } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function LeadPrintContent() {
    const showNumber = useShowRecordNumber();
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useLead(id).data;
    const title = record ? [showNumber('lead') ? record.leadCode : '', record.name, record.organizationName].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="LEAD" recordId={id} recordTitle={title} detailHref={ROUTES.LEAD_DETAIL(id)} />;
}

export default function LeadPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <LeadPrintContent />
        </Suspense>
    );
}
