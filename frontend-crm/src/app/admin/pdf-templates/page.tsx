'use client';

import { ROUTES } from '@/config/constants';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { PdfTemplatesListView } from '@/components/pdf/admin/PdfTemplatesListView';

export default function PdfTemplatesPage() {
    return (
        <AdminPageShell
            area="customization"
            loadingMessage="Loading PDF templates..."
            loadingVariant="list"
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'PDF Templates' }]}
        >
            <PdfTemplatesListView />
        </AdminPageShell>
    );
}
