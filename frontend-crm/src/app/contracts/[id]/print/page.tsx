'use client';

import { Suspense, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { LoadingScreen } from '@/components/common/LoadingScreen';
import { PdfViewerPage } from '@/components/pdf/PdfViewerPage';
import { pdfErrorMessage } from '@/components/pdf/usePdfActions';
import { useRecordPdfUrl } from '@/components/pdf/useRecordPdfUrl';
import { useSelectedPdfTemplate } from '@/components/pdf/useSelectedPdfTemplate';
import { usePdfTemplates } from '@/hooks/queries/usePdfTemplates';
import { useContract } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

const MODULE = 'CONTRACT' as const;

function ContractPrintContent() {
    const showNumber = useShowRecordNumber();
    const router = useRouter();
    const params = useParams();
    const searchParams = useSearchParams();
    const id = (params?.id as string) || '';
    const { user, loading: authLoading, isAuthenticated } = useAuth();

    const templatesQuery = usePdfTemplates({ module: MODULE }, { enabled: isAuthenticated });
    const contractQuery = useContract(id);
    const { selected, select } = useSelectedPdfTemplate(MODULE, templatesQuery.data, searchParams.get('templateId'));
    const { current, retry } = useRecordPdfUrl({ module: MODULE, recordId: id, templateId: selected?.id, enabled: isAuthenticated });

    useRequireAuth();

    const configError = templatesQuery.isError
        ? pdfErrorMessage(templatesQuery.error, 'PDF templates could not be loaded.')
        : templatesQuery.isSuccess && !selected
          ? 'No active PDF templates are available. Ask an administrator to activate one.'
          : null;

    const changeTemplate = useCallback(
        (nextId: string) => {
            select(nextId);
            router.replace(ROUTES.CONTRACT_PRINT(id, nextId));
        },
        [id, router, select],
    );

    const close = useCallback(() => {
        window.close();
        // window.close() is ignored for tabs the script didn't open; fall back to the contract.
        window.setTimeout(() => router.push(ROUTES.CONTRACT_DETAIL(id)), 150);
    }, [id, router]);

    if (authLoading) return <LoadingScreen message="Loading..." />;
    if (!user) return null;

    const contract = contractQuery.data;
    const title = (contract && [showNumber('contract') ? contract.contractNumber : '', contract.organizationName || contract.contractTitle].filter(Boolean).join(' · ')) || 'Contract PDF';

    return (
        <PdfViewerPage
            title={title}
            subtitle={selected?.name}
            templates={templatesQuery.data ?? []}
            templateId={selected?.id}
            onTemplateChange={changeTemplate}
            pdfUrl={current?.url ?? null}
            loading={!configError && !current}
            error={configError ?? current?.error ?? null}
            onRetry={retry}
            backLabel="Back to contract"
            onBack={() => router.push(ROUTES.CONTRACT_DETAIL(id))}
            onClose={close}
        />
    );
}

export default function ContractPrintPage() {
    return (
        <Suspense fallback={<LoadingScreen message="Loading PDF..." />}>
            <ContractPrintContent />
        </Suspense>
    );
}
