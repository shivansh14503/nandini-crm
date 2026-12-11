'use client';

import React, { useMemo } from 'react';
import { Box, Skeleton } from '@mui/material';
import { PAGE_DIMENSIONS_MM, renderDocument, type PdfDocument, type RenderContext } from '@/lib/pdf-document';
import { pdfTemplateService } from '@/services/pdfTemplate.service';

/** How much smaller than the printed page a thumbnail is drawn (about 190 px across for A4 portrait). */
const THUMBNAIL_ZOOM = 0.24;

const assetSrc = (key: string) => pdfTemplateService.assetUrl(key);

/** A page's size in mm, turned for landscape (A4 portrait while the design is loading). */
function pageSize(doc: Pick<PdfDocument, 'page'> | undefined): { width: number; height: number } {
    if (!doc) return PAGE_DIMENSIONS_MM.A4;
    const dims = PAGE_DIMENSIONS_MM[doc.page.size];
    return doc.page.orientation === 'landscape' ? { width: dims.height, height: dims.width } : dims;
}

/** The thumbnail's outer box: the page's shape at thumbnail scale. */
const frameSx = (width: number, height: number) => ({ width: `calc(${width}mm * ${THUMBNAIL_ZOOM})`, height: `calc(${height}mm * ${THUMBNAIL_ZOOM})`, maxWidth: '100%', flexShrink: 0 });

/**
 * The first page of a design drawn small, with sample data, as it prints (CRM-432). Drawn in the browser from the
 * same renderer as the PDF; it shows every part whatever its show / hide rule, and cuts off past the first page.
 */
export function TemplateThumbnail({ document: doc, context }: { document: PdfDocument | undefined; context: RenderContext | undefined }) {
    const rendered = useMemo(() => (doc && context ? renderDocument(doc, context, { mode: 'pdf', assetSrc }) : null), [doc, context]);
    const { width, height } = pageSize(doc);
    if (!doc || !rendered) return <Skeleton variant="rectangular" sx={{ ...frameSx(width, height), borderRadius: '2px' }} />;
    const m = doc.page.margins;

    return (
        // `light`: a printed page keeps light-scheme colours in dark mode, as on the builder canvas.
        <Box className="light" aria-hidden sx={{ ...frameSx(width, height), overflow: 'hidden', backgroundColor: '#fff', boxShadow: '0 2px 10px rgba(15,23,42,0.14)', pointerEvents: 'none', userSelect: 'none' }}>
            <Box
                style={{ zoom: THUMBNAIL_ZOOM }}
                sx={{
                    width: `${width}mm`,
                    height: `${height}mm`,
                    display: 'flex',
                    flexDirection: 'column',
                    paddingLeft: `${m.left}mm`,
                    paddingRight: `${m.right}mm`,
                    color: 'var(--mui-palette-text-primary)',
                    colorScheme: 'light',
                    overflowWrap: 'break-word',
                    '& *': { boxSizing: 'border-box' },
                    '& table': { borderCollapse: 'collapse', width: '100%' },
                    '& p': { m: 0 },
                    '& img': { maxWidth: '100%' },
                }}
            >
                <Box sx={{ minHeight: `${m.top}mm`, paddingTop: `${m.header}mm`, flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: rendered.header }} />
                <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }} dangerouslySetInnerHTML={{ __html: rendered.body }} />
                <Box sx={{ height: `${m.bottom}mm`, paddingBottom: `${m.footer}mm`, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', flexShrink: 0, overflow: 'hidden' }}>
                    <Box dangerouslySetInnerHTML={{ __html: rendered.footer }} />
                </Box>
            </Box>
        </Box>
    );
}

/** The same frame with something else in it (the Blank card's plus sign). */
export function ThumbnailFrame({ children }: { children: React.ReactNode }) {
    const { width, height } = PAGE_DIMENSIONS_MM.A4;
    return (
        <Box className="light" aria-hidden sx={{ ...frameSx(width, height), display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', boxShadow: '0 2px 10px rgba(15,23,42,0.14)', color: 'var(--mui-palette-text-muted)' }}>
            {children}
        </Box>
    );
}
