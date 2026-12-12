'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { SlaPoliciesView } from '@/components/settings/sla-policies/SlaPoliciesView';

export default function SlaPoliciesPage() {
    return (
        <AdminPageShell
            area="service"
            loadingMessage="Loading the SLA policies..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'SLA Policies' }]}
            deniedMessage="Only administrators with the Service setup area can manage SLA policies. Ask an Admin or Super Admin for access."
        >
            <SlaPoliciesView />
        </AdminPageShell>
    );
}
