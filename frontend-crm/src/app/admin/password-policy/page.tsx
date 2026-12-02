'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { PasswordPolicyView } from '@/components/settings/password-policy/PasswordPolicyView';

export default function PasswordPolicyPage() {
    return (
        <AdminPageShell
            area="users"
            loadingMessage="Loading the password policy..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Password & Sign-in' }]}
            deniedMessage="Only administrators can change the password policy. Ask an Admin or Super Admin for access."
            maxWidth="lg"
        >
            <PasswordPolicyView />
        </AdminPageShell>
    );
}
