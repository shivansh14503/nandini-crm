'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { DuplicatesView } from '@/components/settings/duplicates/DuplicatesView';

export default function DuplicatesPage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading duplicates..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Duplicates' }]}
            deniedMessage="Only administrators with the Data area can review duplicate leads, contacts and organizations. Ask an Admin or Super Admin for access."
        >
            <DuplicatesView />
        </AdminPageShell>
    );
}
