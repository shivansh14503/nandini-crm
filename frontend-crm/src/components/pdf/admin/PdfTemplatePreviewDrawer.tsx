'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Box, Button, CircularProgress, Drawer, IconButton, Skeleton, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { ROUTES } from '@/config/constants';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePdfTemplate, usePdfTemplatePreview } from '@/hooks/queries/usePdfTemplates';
import { PDF_MODULE_LABELS, type PdfTemplateListItem } from '@/types/pdfTemplate.types';
import { pdfViewerUrl } from '@/utils/pdfViewerUrl';
import { StatusChip } from './PdfTemplateChips';

/**
 * Right-side drawer of the PDF Templates list: the saved template rendered as a PDF with sample data, through the
 * same API renderer as the builder's Preview PDF. Shows the published version (what prints), with a switch to its
 * unpublished draft when there is one (CRM-366). Full width on phones, where "Open PDF" opens it in a new tab
 * for browsers that don't show PDFs inline.
 */
export function PdfTemplatePreviewDrawer({ template, onClose }: { template: PdfTemplateListItem | null; onClose: () => void }) {
    const detail = usePdfTemplate(template?.id);
    const [shown, setShown] = useState<{ id: string | undefined; draft: boolean }>({ id: undefined, draft: false });
    // Another template opens on its published version.
    const showDraft = shown.id === template?.id && shown.draft && Boolean(detail.data?.draft);
    const preview = usePdfTemplatePreview(detail.data, showDraft);
    const blob = preview.data;
    const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
    useEffect(() => () => {
        if (url) URL.revokeObjectURL(url);
    }, [url]);

    const failed = detail.error ?? preview.error;
    const loading = !failed && !url;
    const builderHref = template ? ROUTES.PDF_TEMPLATE_EDIT(template.id) : '';

    return (
        <Drawer
            anchor="right"
            open={Boolean(template)}
            onClose={onClose}
            slotProps={{
                paper: {
                    sx: {
                        width: { xs: '100%', sm: 600, md: 720 },
                        maxWidth: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        backgroundImage: 'none',
                    },
                },
            }}
        >
            {/* Header */}
            <Box
                sx={{
                    px: { xs: 2, sm: 2.5 },
                    py: 1.75,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 1.5,
                    borderBottom: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                }}
            >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {template ? (
                        <>
                            <Typography component="h2" sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)', wordBreak: 'break-word' }}>
                                {template.name}
                            </Typography>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mt: 0.5 }}>
                                <StatusChip tone="neutral">{PDF_MODULE_LABELS[template.module]}</StatusChip>
                                <StatusChip tone={template.isSystem ? 'system' : 'custom'}>{template.isSystem ? 'System' : 'Custom'}</StatusChip>
                                {template.isDefault && <StatusChip tone="default">Default</StatusChip>}
                                <StatusChip tone={template.isActive ? 'active' : 'inactive'}>{template.isActive ? 'Active' : 'Inactive'}</StatusChip>
                                <Typography component="span" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                    {template.pageSize} · {template.orientation === 'portrait' ? 'Portrait' : 'Landscape'} · Sample data
                                </Typography>
                            </Box>
                            {detail.data?.draft && (
                                <ToggleButtonGroup
                                    exclusive
                                    size="small"
                                    value={showDraft ? 'draft' : 'published'}
                                    onChange={(_e, value: 'draft' | 'published' | null) => value && setShown({ id: template.id, draft: value === 'draft' })}
                                    aria-label="Version to preview"
                                    sx={{ mt: 1, '& .MuiToggleButton-root': { textTransform: 'none', fontSize: '0.74rem', py: 0.4, px: 1.25 } }}
                                >
                                    <ToggleButton value="published">Published v{detail.data.publishedVersionNo}</ToggleButton>
                                    <ToggleButton value="draft">Unpublished draft</ToggleButton>
                                </ToggleButtonGroup>
                            )}
                        </>
                    ) : (
                        <Skeleton width="60%" height={26} />
                    )}
                </Box>
                <IconButton
                    size="small"
                    onClick={onClose}
                    aria-label="Close"
                    sx={{
                        width: 34,
                        height: 34,
                        color: 'var(--mui-palette-text-secondary)',
                        '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                    }}
                >
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </Box>

            {/* Preview */}
            <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', backgroundColor: 'var(--mui-palette-background-default)' }}>
                {failed && (
                    <Box sx={{ p: 2.5 }}>
                        <ErrorAlert error={errorMessage(failed, 'The preview could not be generated.')} />
                    </Box>
                )}
                {loading && (
                    <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, color: 'var(--mui-palette-text-secondary)', fontSize: '0.85rem' }}>
                        <CircularProgress size={22} /> Generating preview…
                    </Box>
                )}
                {url && <Box component="iframe" title={`${template?.name ?? 'Template'} preview`} src={pdfViewerUrl(url)} sx={{ flex: 1, minHeight: 0, border: 0, width: '100%' }} />}
            </Box>

            {/* Footer */}
            <Box
                sx={{
                    px: { xs: 2, sm: 2.5 },
                    py: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: 1,
                    flexWrap: 'wrap',
                    borderTop: '1px solid var(--mui-palette-border-main)',
                }}
            >
                <Tooltip title="Opens the PDF in a new tab">
                    <span>
                        <Button
                            variant="outlined"
                            size="small"
                            component="a"
                            href={url ?? undefined}
                            target="_blank"
                            rel="noopener"
                            disabled={!url}
                            startIcon={<OpenInNewRoundedIcon sx={{ fontSize: 16 }} />}
                            sx={{ ...secondaryButtonSx, height: 34 }}
                        >
                            Open PDF
                        </Button>
                    </span>
                </Tooltip>
                <Button
                    variant="contained"
                    size="small"
                    component={Link}
                    href={builderHref}
                    startIcon={template?.isSystem ? <VisibilityOutlinedIcon sx={{ fontSize: 16 }} /> : <EditOutlinedIcon sx={{ fontSize: 16 }} />}
                    sx={{ ...primaryButtonSx, height: 34 }}
                >
                    {template?.isSystem ? 'View in builder' : 'Edit template'}
                </Button>
            </Box>
        </Drawer>
    );
}
