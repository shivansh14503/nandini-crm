'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Box } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useFreshOnReturn } from '@/hooks/useFreshOnReturn';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { DevelopmentProjectsMasterView } from '@/components/development-projects/DevelopmentProjectsMasterView';

function DevelopmentProjectsContent() {
    const searchParams = useSearchParams();
    const { user, loading, error, clearError } = useAuth();
    // Back from a record page (or any other page) shows the plain list, not the drawer left open before.
    const viewKey = useFreshOnReturn();
    // ?view=overdue / my_projects starts on that pill; ?view=pending_testing (or another card id) on that card.
    const view = searchParams?.get('view') ?? '';

    useRequireAuth();

    if (loading) return <PendingPage variant="list" label="Loading development projects..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100dvh', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column' }}>
            <Navbar />
            <ErrorAlert error={error} onClose={clearError} />
            <DevelopmentProjectsMasterView key={`${viewKey}:${view}`} view={view} />
        </Box>
    );
}

export default function DevelopmentProjectsPage() {
    return (
        <Suspense fallback={<PendingPage variant="list" label="Loading development projects..." />}>
            <DevelopmentProjectsContent />
        </Suspense>
    );
}
