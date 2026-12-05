'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { BusinessHoursView } from '@/components/settings/business-hours/BusinessHoursView';

export default function BusinessHoursPage() {
    return (
        <AdminPageShell
            area="company"
            loadingMessage="Loading the business hours..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Business Hours' }]}
            deniedMessage="Only administrators with the Company area can change the business hours. Ask an Admin or Super Admin for access."
        >
            <BusinessHoursView />
        </AdminPageShell>
    );
}
