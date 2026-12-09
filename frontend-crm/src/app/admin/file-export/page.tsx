'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { FileExportView } from '@/components/settings/file-export/FileExportView';

export default function FileExportPage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading the file export..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'File Export' }]}
            deniedMessage="Only administrators with the Data area can export the stored files. Ask an Admin or Super Admin for access."
        >
            <FileExportView />
        </AdminPageShell>
    );
}
