'use client';

import { Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Box } from '@mui/material';
import { FollowUpHistoryLayout } from '@/components/common/FollowUpHistory/FollowUpHistoryLayout';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import LeadForm from '@/components/leads/LeadForm';
import { ROUTES } from '@/config/constants';
import { useLead } from '@/hooks/queries';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';

function LeadEditContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    const router = useRouter();
    // A merged-away record (an old link or bookmark) opens its surviving record instead (DAT-02).
    const { error } = useLead(id);
    const mergedToast = useMergedRecordRedirect('leads', error, (survivorId) => router.replace(ROUTES.LEAD_EDIT(survivorId)), { recordId: id });

    useRequireAuth();

    if (loading) return <PendingPage variant="form" label="Loading lead editor..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />

            <FollowUpHistoryLayout entityType="leads" recordId={id} recordLabel="Lead">
                <LeadForm mode="edit" leadId={id} />
            </FollowUpHistoryLayout>
            {mergedToast}
        </Box>
    );
}

export default function LeadEditPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading lead editor..." />}>
            <LeadEditContent />
        </Suspense>
    );
}
