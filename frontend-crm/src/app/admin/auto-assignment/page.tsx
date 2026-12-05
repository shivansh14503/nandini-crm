'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { AutoAssignmentView } from '@/components/settings/auto-assignment/AutoAssignmentView';

export default function AutoAssignmentPage() {
    return (
        <AdminPageShell
            area="automation"
            loadingMessage="Loading auto-assignment..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Auto-assignment' }]}
            deniedMessage="Only administrators with the Automation area can change auto-assignment. Ask an Admin or Super Admin for access."
        >
            <AutoAssignmentView />
        </AdminPageShell>
    );
}
