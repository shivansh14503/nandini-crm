'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { MassUpdateView } from '@/components/settings/mass-update/MassUpdateView';

export default function MassUpdatePage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading mass update..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Mass Update' }]}
            deniedMessage="Only administrators can run mass updates. Ask an Admin or Super Admin for access."
        >
            <MassUpdateView />
        </AdminPageShell>
    );
}
