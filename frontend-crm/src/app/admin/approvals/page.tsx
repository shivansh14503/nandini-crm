'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { ApprovalsAdminView } from '@/components/settings/approvals/ApprovalsAdminView';

export default function AdminApprovalsPage() {
    return (
        <AdminPageShell
            area="automation"
            loadingMessage="Loading approvals..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Approvals' }]}
            deniedMessage="Only administrators with the Automation area can change approvals. Ask an Admin or Super Admin for access."
        >
            <ApprovalsAdminView />
        </AdminPageShell>
    );
}
