'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { WebFormsView } from '@/components/settings/web-forms/WebFormsView';

export default function WebFormsPage() {
    return (
        <AdminPageShell
            area="channels"
            loadingMessage="Loading web forms..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Web Forms' }]}
            deniedMessage="Only administrators with the Channels area can manage web forms. Ask an Admin or Super Admin for access."
        >
            <WebFormsView />
        </AdminPageShell>
    );
}
