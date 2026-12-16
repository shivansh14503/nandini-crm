'use client';

import { useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { PdfViewerPage } from '@/components/pdf/PdfViewerPage';
import { pdfErrorMessage, printRouteOf } from '@/components/pdf/usePdfActions';
import { useRecordPdfUrl } from '@/components/pdf/useRecordPdfUrl';
import { useSelectedPdfTemplate } from '@/components/pdf/useSelectedPdfTemplate';
import { usePdfTemplates } from '@/hooks/queries/usePdfTemplates';
import { PDF_MODULE_LABELS, type PdfModule, type PdfRecordKind } from '@/types/pdfTemplate.types';

interface RecordPrintPageProps {
    module: PdfModule;
    recordId: string;
    /** The record as the toolbar names it ("TKT-0042 · Acme"); blank while it loads. */
    recordTitle: string;
    /** The record's page (Back, and Close when the tab can't close itself). */
    detailHref: string;
    /** A record printed with `module`'s templates through its own endpoint (a sub-opportunity, CRM-474). */
    recordKind?: PdfRecordKind;
}

/**
 * The print page of a record module whose PDFs print with any of its active templates (contracts and the record modules
 * of CRM-442): template picker, the PDF and Back / Close. Quotations have their own (templates per issuing company).
 */
export function RecordPrintPage({ module, recordId, recordTitle, detailHref, recordKind = module }: RecordPrintPageProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { user, loading: authLoading, isAuthenticated } = useAuth();

    const templatesQuery = usePdfTemplates({ module }, { enabled: isAuthenticated });
    const { selected, select } = useSelectedPdfTemplate(module, templatesQuery.data, searchParams.get('templateId'));
    const { current, retry } = useRecordPdfUrl({ module: recordKind, recordId, templateId: selected?.id, enabled: isAuthenticated });

    useRequireAuth();

    const configError = templatesQuery.isError
        ? pdfErrorMessage(templatesQuery.error, 'PDF templates could not be loaded.')
        : templatesQuery.isSuccess && !selected
          ? 'No active PDF templates are available. Ask an administrator to activate one.'
          : null;

    const changeTemplate = useCallback(
        (nextId: string) => {
            select(nextId);
            router.replace(printRouteOf(recordKind, recordId, nextId));
        },
        [recordKind, recordId, router, select],
    );

    const close = useCallback(() => {
        window.close();
        // window.close() is ignored for tabs the script didn't open; fall back to the record.
        window.setTimeout(() => router.push(detailHref), 150);
    }, [detailHref, router]);

    if (authLoading) return <LoadingScreen message="Loading..." />;
    if (!user) return null;

    const noun = recordKind === 'SUB_OPPORTUNITY' ? 'Sub-opportunity' : PDF_MODULE_LABELS[module];
    return (
        <PdfViewerPage
            title={recordTitle || `${noun} PDF`}
            subtitle={selected?.name}
            templates={templatesQuery.data ?? []}
            templateId={selected?.id}
            onTemplateChange={changeTemplate}
            pdfUrl={current?.url ?? null}
            fileName={current?.fileName}
            loading={!configError && !current}
            error={configError ?? current?.error ?? null}
            onRetry={retry}
            backLabel={`Back to ${noun.toLowerCase()}`}
            onBack={() => router.push(detailHref)}
            onClose={close}
        />
    );
}
