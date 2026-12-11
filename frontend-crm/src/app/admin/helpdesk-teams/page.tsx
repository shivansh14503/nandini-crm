'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { HelpdeskTeamsView } from '@/components/settings/helpdesk-teams/HelpdeskTeamsView';

export default function HelpdeskTeamsPage() {
    return (
        <AdminPageShell
            area="service"
            loadingMessage="Loading the helpdesk teams..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Helpdesk Teams' }]}
            deniedMessage="Only administrators with the Service setup area can manage helpdesk teams. Ask an Admin or Super Admin for access."
        >
            <HelpdeskTeamsView />
        </AdminPageShell>
    );
}
