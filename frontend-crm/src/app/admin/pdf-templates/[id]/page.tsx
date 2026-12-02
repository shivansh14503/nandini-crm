'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { PendingPage } from '@/components/layout/PendingPage';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { PdfTemplateBuilder } from '@/components/pdf/builder/PdfTemplateBuilder';

function EditPdfTemplateContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    return (
        <AdminPageShell
            area="customization"
            loadingMessage="Loading template..."
            loadingVariant="form"
            maxWidth={false}
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'PDF Templates', href: ROUTES.PDF_TEMPLATES }, { label: 'Edit template' }]}
        >
            <PdfTemplateBuilder templateId={id} />
        </AdminPageShell>
    );
}

export default function EditPdfTemplatePage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading template..." />}>
            <EditPdfTemplateContent />
        </Suspense>
    );
}
