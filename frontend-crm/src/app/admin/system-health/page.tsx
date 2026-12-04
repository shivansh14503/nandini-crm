'use client';

import { Suspense } from 'react';
import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { SystemHealthView } from '@/components/settings/system-health/SystemHealthView';

export default function SystemHealthPage() {
    return (
        <AdminPageShell
            area="monitoring"
            loadingMessage="Loading storage and backups..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Storage & Backups' }]}
            deniedMessage="Only administrators can see storage and backups. Ask an Admin or Super Admin for access."
        >
            {/* The view reads `?tab=storage|backups` (useSearchParams). */}
            <Suspense fallback={null}>
                <SystemHealthView />
            </Suspense>
        </AdminPageShell>
    );
}
