'use client';

import React from 'react';
import { Alert, Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { ContentSkeleton, type PageSkeletonVariant } from '@/components/common/skeletons';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { AppBreadcrumbsBar } from '@/components/common/AppBreadcrumbsBar';
import type { BreadcrumbItem } from '@/components/common/AppBreadcrumbs';
import type { AdminAreaKey } from '@/config/adminPages';
import { hasAdminArea, isAdminUser, missingAreaMessage } from '@/utils/adminRoles';

/**
 * Auth + admin area guard and the standard admin chrome (Navbar, breadcrumbs) for the admin pages. The chrome renders
 * at once, before the session check answers (so it is part of the prerendered shell, CRM-155); the page itself, or the
 * "admins only" note, replaces the `loadingVariant` skeleton once the user is known. The page opens only for roles
 * holding its admin area (SEC-10; any of them when a list is given), as the API's `requireAdminArea` decides.
 */
export function AdminPageShell({
    area,
    breadcrumbs,
    loadingMessage,
    loadingVariant = 'page',
    children,
    maxWidth = 'xl',
    deniedMessage = 'Only administrators can manage PDF templates. Ask an Admin or Super Admin for access.',
}: {
    /** The admin area (config/adminPages ADMIN_AREAS) the page belongs to; a list opens it for any of them. */
    area: AdminAreaKey | readonly AdminAreaKey[];
    breadcrumbs: BreadcrumbItem[];
    loadingMessage: string;
    /** Shape of the placeholder while the session check runs. */
    loadingVariant?: PageSkeletonVariant;
    children: React.ReactNode;
    maxWidth?: 'lg' | 'xl' | false;
    /**
     * Shown instead of the page to signed-in users who aren't administrators. Admins holding other areas but not this
     * one see which area they lack instead.
     */
    deniedMessage?: string;
}) {
    const { user, loading, error, clearError } = useAuth();

    useRequireAuth();

    if (!loading && !user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column' }}>
            <Navbar />
            <ErrorAlert error={error} onClose={clearError} />
            <Container maxWidth={maxWidth} sx={{ pt: 2, pb: 4, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <AppBreadcrumbsBar items={breadcrumbs} />
                {!user ? (
                    <Box role="status" aria-busy="true" aria-label={loadingMessage} sx={{ minWidth: 0 }}>
                        <ContentSkeleton variant={loadingVariant} />
                    </Box>
                ) : hasAdminArea(user, area) ? (
                    children
                ) : (
                    <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '13px' }}>
                        {isAdminUser(user) ? missingAreaMessage(area) : deniedMessage}
                    </Alert>
                )}
            </Container>
        </Box>
    );
}
