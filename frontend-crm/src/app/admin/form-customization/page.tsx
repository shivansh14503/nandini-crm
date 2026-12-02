'use client';

import { Suspense } from 'react';
import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { FormCustomizationView } from '@/components/settings/form-customization/FormCustomizationView';

/**
 * Admin › Form Customization. Opens with the Customization admin area (forms, dropdowns, drawer layouts) or Automation
 * (its Rating and Response Rules, the admin home's "Rating & Response Rules" page); the view decides what each may change.
 */
export default function FormCustomizationPage() {
    return (
        <AdminPageShell
            area={['customization', 'automation']}
            loadingMessage="Loading form customization..."
            maxWidth={false}
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'Form Customization' }]}
            deniedMessage="Only administrators can customize forms and dropdowns. Ask an Admin or Super Admin for access."
        >
            {/* The view reads useSearchParams. */}
            <Suspense fallback={null}>
                <FormCustomizationView />
            </Suspense>
        </AdminPageShell>
    );
}
