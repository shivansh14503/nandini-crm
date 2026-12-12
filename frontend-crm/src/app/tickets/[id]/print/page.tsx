'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { RecordPrintPage } from '@/components/pdf/RecordPrintPage';
import { useTicket } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

function TicketPrintContent() {
    const showNumber = useShowRecordNumber();
    const params = useParams();
    const id = (params?.id as string) || '';
    const record = useTicket(id).data;
    const title = record ? [showNumber('ticket') ? record.ticketNumber : '', record.ticketSubject, record.organizationName].filter(Boolean).join(' · ') : '';
    return <RecordPrintPage module="TICKET" recordId={id} recordTitle={title} detailHref={ROUTES.TICKET_DETAIL(id)} />;
}

export default function TicketPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <TicketPrintContent />
        </Suspense>
    );
}
