'use client';

import { useEffect, useRef, useState } from 'react';
import { pdfErrorMessage } from '@/components/pdf/usePdfActions';
import { pdfTemplateService } from '@/services/pdfTemplate.service';
import type { PdfRecordKind } from '@/types/pdfTemplate.types';

/**
 * One record's PDF as a blob URL for the print pages: fetched again when the template changes or on `retry`, the
 * previous URL revoked when replaced and the last one when the page unmounts. Waits while `templateId` is unknown.
 */
export function useRecordPdfUrl({ module, recordId, templateId, enabled }: { module: PdfRecordKind; recordId: string; templateId: string | undefined; enabled: boolean }) {
    const [attempt, setAttempt] = useState(0);
    /** Result of the latest request, tagged with its key so a stale result reads as "loading". */
    const [result, setResult] = useState<{ key: string; url?: string; fileName?: string; error?: string } | null>(null);
    const requestKey = templateId ? `${templateId}:${attempt}` : null;

    useEffect(() => {
        if (!enabled || !recordId || !templateId || !requestKey) return;
        const controller = new AbortController();
        pdfTemplateService
            .fetchRecordPdf(module, recordId, templateId, 'inline', controller.signal)
            .then(({ blob, fileName }) => {
                const url = URL.createObjectURL(blob);
                setResult((previous) => {
                    if (previous?.url) URL.revokeObjectURL(previous.url);
                    // The server's name (Admin › Document Series › File names), for the page's Download button.
                    return { key: requestKey, url, fileName };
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
    }, [enabled, module, recordId, requestKey, templateId]);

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

    const current = result && result.key === requestKey ? result : null;
    return { current, retry: () => setAttempt((n) => n + 1) };
}
