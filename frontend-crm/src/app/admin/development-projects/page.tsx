'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { DevProjectRemindersView } from '@/components/settings/development-projects/DevProjectRemindersView';

export default function DevelopmentProjectsAdminPage() {
    return (
        <AdminPageShell
            area="service"
            loadingMessage="Loading the development project settings..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Development Projects' }]}
            deniedMessage="Only administrators can change the development project reminders. Ask an Admin or Super Admin for access."
            maxWidth="lg"
        >
            <DevProjectRemindersView />
        </AdminPageShell>
    );
}
