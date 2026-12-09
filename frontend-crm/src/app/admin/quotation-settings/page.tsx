'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { QuotationSettingsView } from '@/components/settings/quotation-settings/QuotationSettingsView';

export default function QuotationSettingsPage() {
    return (
        <AdminPageShell
            area="sales"
            loadingMessage="Loading the quotation settings..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Quotation Settings' }]}
            deniedMessage="Only administrators with the Sales setup area can change the quotation settings. Ask an Admin or Super Admin for access."
        >
            <QuotationSettingsView />
        </AdminPageShell>
    );
}
