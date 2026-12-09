'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { NotificationCenterView } from '@/components/settings/notifications/NotificationCenterView';

export default function NotificationsAdminPage() {
    return (
        <AdminPageShell
            area="channels"
            loadingMessage="Loading the notification settings..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Notifications' }]}
            deniedMessage="Only administrators can change the notification settings. Ask an Admin or Super Admin for access."
            maxWidth="lg"
        >
            <NotificationCenterView />
        </AdminPageShell>
    );
}
