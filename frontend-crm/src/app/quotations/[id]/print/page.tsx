'use client';

import { Suspense, useCallback, useMemo } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { PdfViewerPage } from '@/components/pdf/PdfViewerPage';
import { pdfErrorMessage } from '@/components/pdf/usePdfActions';
import { useRecordPdfUrl } from '@/components/pdf/useRecordPdfUrl';
import { linkedTemplateChoices, useSelectedPdfTemplate } from '@/components/pdf/useSelectedPdfTemplate';
import { usePdfTemplates } from '@/hooks/queries/usePdfTemplates';
import { useQuotation } from '@/hooks/queries/useQuotations';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { useCompanies } from '@/hooks/queries/useCompanySettings';
import { companyQuotationPdfTemplates } from '@/types/companySettings.types';

const MODULE = 'QUOTATION' as const;

function QuotationPrintContent() {
    const showNumber = useShowRecordNumber();
    const router = useRouter();
    const params = useParams();
    const searchParams = useSearchParams();
    const id = (params?.id as string) || '';
    const { user, loading: authLoading, isAuthenticated } = useAuth();

    const templatesQuery = usePdfTemplates({ module: MODULE }, { enabled: isAuthenticated });
    const quotationQuery = useQuotation(id);
    // No template in the link: one of the issuing company's (Admin › PDF Templates, CRM-359), once the quotation and the
    // companies are known; the picker then lists only the company's templates.
    const linkTemplateId = searchParams.get('templateId');
    const companies = useCompanies({ enabled: isAuthenticated && !linkTemplateId });
    const company = quotationQuery.data?.company;
    const linkedIds = useMemo(() => (linkTemplateId ? null : companyQuotationPdfTemplates(companies.data, company)), [linkTemplateId, companies.data, company]);
    const preferredKnown = Boolean(linkTemplateId) || (quotationQuery.isFetched && !companies.isPending);
    const { templates, preferredId } = useMemo(() => linkedTemplateChoices(templatesQuery.data, linkedIds), [templatesQuery.data, linkedIds]);
    const { selected, select } = useSelectedPdfTemplate(MODULE, templates, linkTemplateId ?? preferredId);
    const templateId = preferredKnown ? selected?.id : undefined;

    const { current, retry } = useRecordPdfUrl({ module: MODULE, recordId: id, templateId, enabled: isAuthenticated });

    useRequireAuth();

    const configError = templatesQuery.isError
        ? pdfErrorMessage(templatesQuery.error, 'PDF templates could not be loaded.')
        : templatesQuery.isSuccess && !selected
          ? 'No active PDF templates are available. Ask an administrator to activate one.'
          : null;
    const error = configError ?? current?.error ?? null;
    const loading = !configError && !current;
    const pdfUrl = current?.url ?? null;

    const changeTemplate = useCallback(
        (nextId: string) => {
            select(nextId);
            router.replace(ROUTES.QUOTATION_PRINT(id, nextId));
        },
        [id, router, select],
    );

    const close = useCallback(() => {
        window.close();
        // window.close() is ignored for tabs the script didn't open; fall back to the quotation.
        window.setTimeout(() => router.push(ROUTES.QUOTATION_DETAIL(id)), 150);
    }, [id, router]);

    if (authLoading) return <LoadingScreen message="Loading..." />;
    if (!user) return null;

    const quotation = quotationQuery.data;
    const title = quotation ? [showNumber('quotation') ? quotation.quotationCode : '', quotation.organizationName || quotation.contact].filter(Boolean).join(' · ') || 'Quotation PDF' : 'Quotation PDF';
    const subtitle = selected?.name;

    return (
        <PdfViewerPage
            title={title}
            subtitle={subtitle}
            templates={templates ?? []}
            templateId={templateId}
            onTemplateChange={changeTemplate}
            pdfUrl={pdfUrl}
            fileName={current?.fileName}
            loading={loading}
            error={error}
            onRetry={retry}
            backLabel="Back to quotation"
            onBack={() => router.push(ROUTES.QUOTATION_DETAIL(id))}
            onClose={close}
        />
    );
}

export default function QuotationPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <QuotationPrintContent />
        </Suspense>
    );
}
