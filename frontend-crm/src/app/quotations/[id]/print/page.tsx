'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { PdfViewerPage } from '@/components/pdf/PdfViewerPage';
import { pdfErrorMessage } from '@/components/pdf/usePdfActions';
import { linkedTemplateChoices, useSelectedPdfTemplate } from '@/components/pdf/useSelectedPdfTemplate';
import { usePdfTemplates } from '@/hooks/queries/usePdfTemplates';
import { useQuotation } from '@/hooks/queries/useQuotations';
import { pdfTemplateService } from '@/services/pdfTemplate.service';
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

    const [attempt, setAttempt] = useState(0);
    /** Result of the latest request, tagged with its key so a stale result reads as "loading". */
    const [result, setResult] = useState<{ key: string; url?: string; error?: string } | null>(null);
    const requestKey = templateId ? `${templateId}:${attempt}` : null;

    useRequireAuth();

    // Fetch (and re-fetch on template change / retry); the previous blob URL is revoked when replaced.
    useEffect(() => {
        if (!isAuthenticated || !id || !templateId || !requestKey) return;
        const controller = new AbortController();
        pdfTemplateService
            .fetchRecordPdf(MODULE, id, templateId, 'inline', controller.signal)
            .then(({ blob }) => {
                const url = URL.createObjectURL(blob);
                setResult((previous) => {
                    if (previous?.url) URL.revokeObjectURL(previous.url);
                    return { key: requestKey, url };
                });
            })
            .catch((err: unknown) => {
                if (err instanceof DOMException && err.name === 'AbortError') return;
                setResult((previous) => {
                    if (previous?.url) URL.revokeObjectURL(previous.url);
                    return { key: requestKey, error: pdfErrorMessage(err) };
                });
            });
        return () => controller.abort();
    }, [id, isAuthenticated, requestKey, templateId]);

    const configError = templatesQuery.isError
        ? pdfErrorMessage(templatesQuery.error, 'PDF templates could not be loaded.')
        : templatesQuery.isSuccess && !selected
          ? 'No active PDF templates are available. Ask an administrator to activate one.'
          : null;
    const current = result && result.key === requestKey ? result : null;
    const error = configError ?? current?.error ?? null;
    const loading = !configError && !current;
    const pdfUrl = current?.url ?? null;

    // Revoke the current blob URL when the page unmounts.
    const pdfUrlRef = useRef<string | null>(null);
    useEffect(() => {
        pdfUrlRef.current = result?.url ?? null;
    }, [result]);
    useEffect(
        () => () => {
            if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
        },
        [],
    );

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
            loading={loading}
            error={error}
            onRetry={() => setAttempt((n) => n + 1)}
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
