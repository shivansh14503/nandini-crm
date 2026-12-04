'use client';

import { Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import ContactForm from '@/components/contacts/ContactForm';
import { ROUTES } from '@/config/constants';
import { useContact } from '@/hooks/queries';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';

function EditContactContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    const router = useRouter();
    // A merged-away record (an old link or bookmark) opens its surviving record instead (DAT-02).
    const { error } = useContact(id);
    const mergedToast = useMergedRecordRedirect('contacts', error, (survivorId) => router.replace(ROUTES.CONTACT_EDIT(survivorId)), { recordId: id });

    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading contact..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />

            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <ContactForm mode="edit" contactId={id} />
            </Container>
            {mergedToast}
        </Box>
    );
}

export default function EditContactPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading contact..." />}>
            <EditContactContent />
        </Suspense>
    );
}
