'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { WorkflowsView } from '@/components/settings/workflows/WorkflowsView';

export default function WorkflowsPage() {
    return (
        <AdminPageShell
            area="automation"
            loadingMessage="Loading workflows..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Workflows' }]}
            deniedMessage="Only administrators with the Automation area can change workflows. Ask an Admin or Super Admin for access."
        >
            <WorkflowsView />
        </AdminPageShell>
    );
}
