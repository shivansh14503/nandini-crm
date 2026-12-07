'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { JobsMonitorView } from '@/components/settings/jobs/JobsMonitorView';

export default function JobsMonitorPage() {
    return (
        <AdminPageShell
            area="monitoring"
            loadingMessage="Loading background jobs..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Jobs Monitor' }]}
            deniedMessage="Only administrators with the Monitoring area can see background jobs. Ask an Admin or Super Admin for access."
        >
            <JobsMonitorView />
        </AdminPageShell>
    );
}
