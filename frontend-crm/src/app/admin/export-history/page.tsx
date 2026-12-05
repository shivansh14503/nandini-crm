'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { ExportHistoryView } from '@/components/settings/export-history/ExportHistoryView';

export default function ExportHistoryPage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading the export history..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Export History' }]}
            deniedMessage="Only administrators with the Data area can see the export history. Ask an Admin or Super Admin for access."
        >
            <ExportHistoryView />
        </AdminPageShell>
    );
}
