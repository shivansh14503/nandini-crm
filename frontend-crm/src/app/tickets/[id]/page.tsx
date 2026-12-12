'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { Navbar } from '@/components/layout/Navbar';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { PendingPage } from '@/components/layout/PendingPage';
import TicketForm from '@/components/tickets/TicketForm';
import { TicketSlaCard } from '@/components/sla/slaUi';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { useTicket } from '@/hooks/queries';

function TicketDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar.
    const { data: record } = useTicket(id);
    const recordTitle = record?.ticketSubject ?? '';

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading ticket..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="ticket" entity={record} title={recordTitle} listHref={ROUTES.TICKETS}>
                <Navbar />
                <RecordApprovalBanner module="tickets" entityId={id} page />
                <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                    {/* The SLA timer (AUT-04), when a policy covers the ticket. */}
                    {record?.sla && (
                        <Box sx={{ mb: 2 }}>
                            <TicketSlaCard sla={record.sla} />
                        </Box>
                    )}
                    <TicketForm mode="view" ticketId={id} />
                </Container>
            </RecordWorkspace>
        </Box>
    );
}

export default function TicketDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading ticket..." />}>
            <TicketDetailContent />
        </Suspense>
    );
}
