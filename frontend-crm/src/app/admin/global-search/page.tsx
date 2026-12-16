'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { GlobalSearchView } from '@/components/settings/global-search/GlobalSearchView';

export default function GlobalSearchPage() {
    return (
        <AdminPageShell
            area="customization"
            loadingMessage="Loading the global search settings..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Global Search' }]}
            deniedMessage="Only administrators with the Customization area can change what global search searches. Ask an Admin or Super Admin for access."
        >
            <GlobalSearchView />
        </AdminPageShell>
    );
}
