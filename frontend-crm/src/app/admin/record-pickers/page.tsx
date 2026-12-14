'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { RecordPickersView } from '@/components/settings/record-pickers/RecordPickersView';

export default function RecordPickersPage() {
    return (
        <AdminPageShell
            area="customization"
            loadingMessage="Loading the record picker settings..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Record Pickers' }]}
            deniedMessage="Only administrators with the Customization area can change the record pickers. Ask an Admin or Super Admin for access."
        >
            <RecordPickersView />
        </AdminPageShell>
    );
}
