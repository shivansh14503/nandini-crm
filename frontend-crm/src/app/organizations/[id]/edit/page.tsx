'use client';

import { Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import OrganizationForm from '@/components/organizations/OrganizationForm';
import { ROUTES } from '@/config/constants';
import { useOrganization } from '@/hooks/queries';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';

function EditOrganizationContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    const router = useRouter();
    // A merged-away record (an old link or bookmark) opens its surviving record instead (DAT-02).
    const { error } = useOrganization(id);
    const mergedToast = useMergedRecordRedirect('organizations', error, (survivorId) => router.replace(ROUTES.ORGANIZATION_EDIT(survivorId)), { recordId: id });

    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading organization..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />

            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <OrganizationForm mode="edit" organizationId={id} />
            </Container>
            {mergedToast}
        </Box>
    );
}

export default function EditOrganizationPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading organization..." />}>
            <EditOrganizationContent />
        </Suspense>
    );
}
