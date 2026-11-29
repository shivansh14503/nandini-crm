'use client';

import { Box } from '@mui/material';
import { PageBodySkeleton, type PageSkeletonVariant } from '@/components/common/skeletons';
import { Navbar } from './Navbar';

/**
 * The frame of a signed-in page while it waits for the session check (GET /api/auth/me) or for its route params
 * (CRM-155): the real Navbar (its nav pills, Create button and user menu stay placeholders until the user is known)
 * over a skeleton of the page body. It needs neither the user nor the URL, so it is what Partial Prerendering puts in
 * the static shell and what the browser paints first; the permission-gated content replaces the skeleton once the
 * user is known. Signed-out visitors never see it: `proxy.ts` sends a request without the session cookie to
 * /login?next=… before any HTML, and `useRequireAuth` still covers a cookie the session check rejects.
 *
 * Use it for the `if (loading)` branch of a page and for the page's own `<Suspense>` fallback. Pass `variant`
 * (list / detail / form / page) so the skeleton matches the page without reading the pathname.
 */
export function PendingPage({ variant, label }: { variant: PageSkeletonVariant; label?: string }) {
    return (
        <Box sx={{ minHeight: '100dvh', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column' }}>
            <Navbar />
            <PageBodySkeleton variant={variant} label={label} />
        </Box>
    );
}
