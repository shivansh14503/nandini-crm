'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { DuplicateRulesView } from '@/components/settings/duplicate-rules/DuplicateRulesView';

export default function DuplicateRulesPage() {
    return (
        <AdminPageShell
            area="data"
            loadingMessage="Loading duplicate rules..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Duplicate Rules' }]}
            deniedMessage="Only administrators can change the duplicate rules. Ask an Admin or Super Admin for access."
        >
            <DuplicateRulesView />
        </AdminPageShell>
    );
}
