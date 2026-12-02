'use client';

import { Suspense } from 'react';
import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { SessionsAdminView } from '@/components/settings/sessions/SessionsAdminView';

export default function SessionsAdminPage() {
    return (
        <AdminPageShell
            area="users"
            loadingMessage="Loading sessions..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Sessions' }]}
            deniedMessage="Only administrators can see who's signed in. Ask an Admin or Super Admin for access."
            maxWidth="lg"
        >
            {/* Reads ?tab= with useSearchParams. */}
            <Suspense fallback={null}>
                <SessionsAdminView />
            </Suspense>
        </AdminPageShell>
    );
}
