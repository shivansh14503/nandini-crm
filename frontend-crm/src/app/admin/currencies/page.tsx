'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { CurrenciesView } from '@/components/settings/currencies/CurrenciesView';

export default function CurrenciesPage() {
    return (
        <AdminPageShell
            area="company"
            loadingMessage="Loading the currencies..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Currencies' }]}
            deniedMessage="Only administrators with the Company area can change the currencies. Ask an Admin or Super Admin for access."
        >
            <CurrenciesView />
        </AdminPageShell>
    );
}
