'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { DiscountPolicyView } from '@/components/settings/discount-policy/DiscountPolicyView';

export default function DiscountPolicyPage() {
    return (
        <AdminPageShell
            area="sales"
            loadingMessage="Loading the discount policy..."
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Discount policy' }]}
            deniedMessage="Only administrators with the Sales setup area can change the discount policy. Ask an Admin or Super Admin for access."
        >
            <DiscountPolicyView />
        </AdminPageShell>
    );
}
