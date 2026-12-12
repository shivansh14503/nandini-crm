'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useContact } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function ContactPrintContent() {
    const showNumber = useShowRecordNumber();
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useContact(id).data;
    const title = record ? [showNumber('contact') ? record.contactCode : '', record.name, record.organizationName].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="CONTACT" recordId={id} recordTitle={title} detailHref={ROUTES.CONTACT_DETAIL(id)} />;
}

export default function ContactPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <ContactPrintContent />
        </Suspense>
    );
}
