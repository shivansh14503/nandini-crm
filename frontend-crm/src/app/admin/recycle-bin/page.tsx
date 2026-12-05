'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { RecycleBinView } from '@/components/settings/recycle-bin/RecycleBinView';

export default function RecycleBinPage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading the recycle bin..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Recycle Bin' }]}
            deniedMessage="Only administrators with the Data area can open the recycle bin. Ask an Admin or Super Admin for access."
        >
            <RecycleBinView />
        </AdminPageShell>
    );
}
