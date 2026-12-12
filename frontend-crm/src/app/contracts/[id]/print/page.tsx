'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useContract } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function ContractPrintContent() {
    const showNumber = useShowRecordNumber();
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useContract(id).data;
    const title = record ? [showNumber('contract') ? record.contractNumber : '', record.organizationName || record.contractTitle].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="CONTRACT" recordId={id} recordTitle={title} detailHref={ROUTES.CONTRACT_DETAIL(id)} />;
}

export default function ContractPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <ContractPrintContent />
        </Suspense>
    );
}
