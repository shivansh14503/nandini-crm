'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { PendingPage } from '@/components/layout/PendingPage';
import { AdminPageShell } from '@/components/pdf/admin/AdminPageShell';
import { PdfTemplateBuilder } from '@/components/pdf/builder/PdfTemplateBuilder';
import { PDF_MODULES, type PdfModule } from '@/types/pdfTemplate.types';

function NewPdfTemplateContent() {
    const searchParams = useSearchParams();
    const moduleParam = searchParams.get('module');
    const pdfModule: PdfModule = (PDF_MODULES as readonly string[]).includes(moduleParam ?? '') ? (moduleParam as PdfModule) : 'QUOTATION';
    return (
        <AdminPageShell
            area="customization"
            loadingMessage="Loading editor..."
            loadingVariant="form"
            maxWidth={false}
            breadcrumbs={[{ label: 'Admin', href: ROUTES.ADMIN }, { label: 'PDF Templates', href: ROUTES.PDF_TEMPLATES }, { label: 'New template' }]}
        >
            <PdfTemplateBuilder module={pdfModule} sourceTemplateId={searchParams.get('from')} starterKey={searchParams.get('starter')} />
        </AdminPageShell>
    );
}

export default function NewPdfTemplatePage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading editor..." />}>
            <NewPdfTemplateContent />
        </Suspense>
    );
}
