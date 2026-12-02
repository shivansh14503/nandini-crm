'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { AssignmentRulesView } from '@/components/settings/assignment-rules/AssignmentRulesView';

export default function AssignmentRulesPage() {
    return (
        <AdminPageShell
            area="users"
            loadingMessage="Loading the assignment rules..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Assignment rules' }]}
            deniedMessage="Only administrators can change the assignment rules. Ask an Admin or Super Admin for access."
            maxWidth="lg"
        >
            <AssignmentRulesView />
        </AdminPageShell>
    );
}
