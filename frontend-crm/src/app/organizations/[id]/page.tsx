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
import OrganizationForm from '@/components/organizations/OrganizationForm';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { useOrganization } from '@/hooks/queries';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';

function OrganizationDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar.
    const { data: record, error } = useOrganization(id);
    const recordTitle = record?.organizationName ?? '';
    const router = useRouter();
    // A merged-away record (an old link or bookmark) opens its surviving record instead (DAT-02).
    const mergedToast = useMergedRecordRedirect('organizations', error, (survivorId) => router.replace(ROUTES.ORGANIZATION_DETAIL(survivorId)), { recordId: id });

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading organization..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="organization" entity={record} title={recordTitle} listHref={ROUTES.ORGANIZATIONS}>
                <Navbar />
                <RecordApprovalBanner module="organizations" entityId={id} page />

                <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                    <OrganizationForm mode="view" organizationId={id} />
                </Container>
            </RecordWorkspace>
            {mergedToast}
        </Box>
    );
}

export default function OrganizationDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading organization..." />}>
            <OrganizationDetailContent />
        </Suspense>
    );
}
