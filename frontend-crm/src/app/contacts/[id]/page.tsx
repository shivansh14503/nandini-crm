'use client';

import { Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { Navbar } from '@/components/layout/Navbar';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { PendingPage } from '@/components/layout/PendingPage';
import ContactForm from '@/components/contacts/ContactForm';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { useContact } from '@/hooks/queries';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';

function ContactDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar.
    const { data: record, error } = useContact(id);
    const recordTitle = record?.name ?? '';
    const router = useRouter();
    // A merged-away record (an old link or bookmark) opens its surviving record instead (DAT-02).
    const mergedToast = useMergedRecordRedirect('contacts', error, (survivorId) => router.replace(ROUTES.CONTACT_DETAIL(survivorId)), { recordId: id });

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading contact..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="contact" entity={record} title={recordTitle} listHref={ROUTES.CONTACTS}>
                <Navbar />
                <RecordApprovalBanner module="contacts" entityId={id} page />

                <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                    <ContactForm mode="view" contactId={id} />
                </Container>
            </RecordWorkspace>
            {mergedToast}
        </Box>
    );
}

export default function ContactDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading contact..." />}>
            <ContactDetailContent />
        </Suspense>
    );
}
