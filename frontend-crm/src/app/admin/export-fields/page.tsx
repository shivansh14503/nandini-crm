'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { ExportFieldSetsView } from '@/components/settings/export-fields/ExportFieldSetsView';

export default function ExportFieldsPage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading the export fields..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Export Fields' }]}
            deniedMessage="Only administrators with the Data area can change the export fields. Ask an Admin or Super Admin for access."
        >
            <ExportFieldSetsView />
        </AdminPageShell>
    );
}
