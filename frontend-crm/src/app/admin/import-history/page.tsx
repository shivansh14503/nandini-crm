'use client';

import { Suspense } from 'react';
import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { ImportHistoryView } from '@/components/settings/import-history/ImportHistoryView';

export default function ImportHistoryPage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading the import history..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Import History' }]}
            deniedMessage="Only administrators with the Data area can see the import history. Ask an Admin or Super Admin for access."
        >
            {/* The view reads `?import=<id>` (useSearchParams). */}
            <Suspense fallback={null}>
                <ImportHistoryView />
            </Suspense>
        </AdminPageShell>
    );
}
