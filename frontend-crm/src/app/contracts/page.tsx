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
import { ContractsMasterView } from '@/components/contracts/ContractsMasterView';

function ContractsContent() {
    const searchParams = useSearchParams();
    const { user, loading, error, clearError } = useAuth();
    // Back from a record page (or any other page) shows the plain list, not the drawer left open before.
    const viewKey = useFreshOnReturn();
    // ?view=expiring_soon (the morning summary email's "and N more" contracts link) starts on that pill.
    const view = searchParams?.get('view') ?? '';

    useRequireAuth();

    if (loading) return <PendingPage variant="list" label="Loading contracts..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100dvh', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column' }}>
            <Navbar />
            <ErrorAlert error={error} onClose={clearError} />
            <ContractsMasterView key={`${viewKey}:${view}`} view={view} />
        </Box>
    );
}

export default function ContractsPage() {
    return (
        <Suspense fallback={<PendingPage variant="list" label="Loading contracts..." />}>
            <ContractsContent />
        </Suspense>
    );
}
