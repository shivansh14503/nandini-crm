'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, IconButton, Tooltip, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { errorMessage, LabeledSwitch, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { pdfTemplateService } from '@/services/pdfTemplate.service';
import type { PdfModule, PdfSampleKey } from '@/types/pdfTemplate.types';
import { pdfViewerUrl } from '@/utils/pdfViewerUrl';
import { useBuilder } from './state/builderState';

/**
 * The PDF pane (CRM-413): the real PDF of the document as it stands, unsaved changes included, made by the server's
 * Chromium like every printed PDF. It sits beside the page on wide screens and opens over it on narrower ones.
 * The PDF is made again on Refresh, or by itself a moment after the last change when "Refresh as I edit" is on;
 * until then the pane says that it is out of date and keeps showing the last one.
 */

/** How long after the last change the PDF is made again by itself (ms): slow enough to stay under the preview limit of 20 a minute. */
const AUTO_REFRESH_MS = 3000;

interface Shown {
    url: string;
    /** What it was made from: the document object (edits replace it) and the record or sample. */
    doc: unknown;
    source: string;
}

export function PdfPane({ module, recordId, sample, recordLabel, onClose }: { module: PdfModule; recordId: string | undefined; sample: PdfSampleKey; recordLabel: string; onClose: () => void }) {
    /** What the PDF is printed with: the record, or else the sample. */
    const source = recordId ?? `sample:${sample}`;
    const { doc } = useBuilder();
    const docked = useMediaQuery(useTheme().breakpoints.up('lg'));
    const [shown, setShown] = useState<Shown | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [auto, setAuto] = useState(false);
    const request = useRef<AbortController | null>(null);

    const refresh = useCallback(async () => {
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        setError(null);
        try {
            const blob = await pdfTemplateService.previewPdf(module, doc, recordId, sample, controller.signal);
            if (controller.signal.aborted) return;
            const url = URL.createObjectURL(blob);
            setShown((prev) => {
                if (prev) URL.revokeObjectURL(prev.url);
                return { url, doc, source };
            });
        } catch (err) {
            if (controller.signal.aborted) return;
            setError(errorMessage(err, 'The PDF could not be generated.'));
        } finally {
            if (request.current === controller) {
                request.current = null;
                setLoading(false);
            }
        }
    }, [module, doc, recordId, sample, source]);

    const stale = !shown || shown.doc !== doc || shown.source !== source;

    // The first PDF when the pane opens; later ones on Refresh, or a moment after the last change with auto on.
    const latest = useRef(refresh);
    useEffect(() => {
        latest.current = refresh;
    });
    useEffect(() => {
        void latest.current();
        return () => request.current?.abort();
    }, []);
    useEffect(() => {
        if (!auto || !stale) return;
        const timer = window.setTimeout(() => void latest.current(), AUTO_REFRESH_MS);
        return () => window.clearTimeout(timer);
    }, [auto, stale, doc, source]);

    const url = shown?.url;
    // The last PDF is released when the pane goes away (a replaced one is released in refresh).
    const lastUrl = useRef<string | undefined>(undefined);
    useEffect(() => {
        lastUrl.current = url;
    }, [url]);
    useEffect(
        () => () => {
            if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
        },
        [],
    );

    const body = (
        <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, flex: 1, height: '100%' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, px: 1.5, py: 1, borderBottom: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <Box sx={{ minWidth: 0, flex: '1 1 140px' }}>
                    <Typography component="h2" sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                        PDF
                    </Typography>
                    <Typography noWrap title={recordLabel} sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {recordLabel} · unsaved changes included
                    </Typography>
                </Box>
                <Typography
                    role="status"
                    sx={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        px: 0.75,
                        py: 0.25,
                        borderRadius: '6px',
                        whiteSpace: 'nowrap',
                        ...(loading
                            ? { color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-hover)' }
                            : stale
                              ? { color: 'var(--crm-amber-700)', backgroundColor: 'var(--mui-palette-warning-soft)' }
                              : { color: 'var(--crm-emerald-700)', backgroundColor: 'var(--mui-palette-success-soft)' }),
                    }}
                >
                    {loading ? 'Making the PDF…' : stale ? 'Out of date' : 'Up to date'}
                </Typography>
                <Box component="label" sx={{ display: 'flex', alignItems: 'center', gap: 0.25, fontSize: '0.72rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    <LabeledSwitch checked={auto} onChange={setAuto} label="Refresh as I edit" />
                    Refresh as I edit
                </Box>
                <Button
                    size="small"
                    variant={stale && !loading ? 'contained' : 'outlined'}
                    startIcon={loading ? <CircularProgress size={14} /> : <RefreshRoundedIcon sx={{ fontSize: 18 }} />}
                    disabled={loading}
                    onClick={() => void refresh()}
                    sx={{ ...(stale && !loading ? primaryButtonSx : secondaryButtonSx), height: 32 }}
                >
                    Refresh
                </Button>
                <Tooltip title="Close the PDF pane" arrow>
                    <IconButton aria-label="Close the PDF pane" size="small" onClick={onClose}>
                        <CloseRoundedIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                </Tooltip>
            </Box>
            {error && (
                <Box sx={{ p: 1.5 }}>
                    <ErrorAlert error={error} />
                </Box>
            )}
            <Box sx={{ position: 'relative', flex: 1, minHeight: { xs: 320, lg: 0 }, display: 'flex', backgroundColor: 'var(--mui-palette-background-default)' }}>
                {url ? (
                    <Box component="iframe" title="PDF of this template" src={pdfViewerUrl(url)} sx={{ flex: 1, border: 0, width: '100%', opacity: loading ? 0.55 : 1, transition: 'opacity 120ms' }} />
                ) : (
                    !error && (
                        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)' }}>
                            <CircularProgress size={20} /> Making the PDF…
                        </Box>
                    )
                )}
            </Box>
        </Box>
    );

    if (docked) {
        return (
            <Box component="aside" aria-label="PDF" sx={{ display: 'flex', flex: '0 0 38%', minWidth: 360, maxWidth: 640, borderLeft: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                {body}
            </Box>
        );
    }
    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="lg" aria-label="PDF" slotProps={{ paper: { sx: { borderRadius: '12px', height: '92vh', m: { xs: 1, sm: 3 }, width: { xs: 'calc(100% - 16px)', sm: undefined }, maxHeight: 'calc(100% - 16px)' } } }}>
            {body}
        </Dialog>
    );
}
