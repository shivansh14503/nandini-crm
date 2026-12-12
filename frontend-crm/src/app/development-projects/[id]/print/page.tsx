'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useDevelopmentProject } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function DevelopmentProjectPrintContent() {
    const showNumber = useShowRecordNumber();
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useDevelopmentProject(id).data;
    const title = record ? [showNumber('developmentProject') ? record.projectNumber : '', record.organizationName].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="DEVELOPMENT_PROJECT" recordId={id} recordTitle={title} detailHref={ROUTES.DEVELOPMENT_PROJECT_DETAIL(id)} />;
}

export default function DevelopmentProjectPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <DevelopmentProjectPrintContent />
        </Suspense>
    );
}
