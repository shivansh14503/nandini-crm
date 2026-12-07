'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { ConnectorsHubView } from '@/components/settings/connectors/ConnectorsHubView';

export default function ConnectorsHubPage() {
    return (
        <AdminPageShell
            area="channels"
            loadingMessage="Loading integrations..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Integrations' }]}
            deniedMessage="Only administrators with the Channels and integrations area can manage integrations. Ask an Admin or Super Admin for access."
        >
            <ConnectorsHubView />
        </AdminPageShell>
    );
}
