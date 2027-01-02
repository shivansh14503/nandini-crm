'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, Button, FormControl, IconButton, InputLabel, MenuItem, Tooltip, Typography } from '@mui/material';
import { Select } from '@/components/common/Select';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import SmartButtonOutlinedIcon from '@mui/icons-material/SmartButtonOutlined';
import ToggleOnOutlinedIcon from '@mui/icons-material/ToggleOnOutlined';
import ToggleOffOutlinedIcon from '@mui/icons-material/ToggleOffOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import { ROUTES } from '@/config/constants';
import { AppToast } from '@/components/common/AppToast';
import { CommonActionModal } from '@/components/common/CommonActionModal';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { DataTable, TableRowActions, type DataTableColumn } from '@/components/common/DataTable';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import {
    useDeletePdfTemplate,
    useDuplicatePdfTemplate,
    usePdfTemplates,
    useSetPdfTemplateActive,
} from '@/hooks/queries/usePdfTemplates';
import { PDF_MODULE_LABELS, PDF_MODULES, type PdfModule, type PdfTemplateListItem } from '@/types/pdfTemplate.types';
import { NewTemplateDialog } from './NewTemplateDialog';
import { PdfTemplateHistoryDrawer } from './PdfTemplateHistoryDrawer';
import { PdfTemplatePreviewDrawer } from './PdfTemplatePreviewDrawer';
import { StatusChip } from './PdfTemplateChips';
import { PrintButtonsDialog } from './PrintButtonsDialog';
import { TemplateCompaniesPicker } from './TemplateCompaniesPicker';
import { ExportTemplateButton, ImportTemplateButton, importedMessage } from './TemplateFileButtons';

const actionIconSx = {
    width: 28,
    height: 28,
    borderRadius: '6px',
    color: 'var(--mui-palette-text-secondary)',
    '&:hover': { color: 'var(--crm-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
} as const;

type ModuleFilter = PdfModule | 'ALL';

/**
 * Admin list of PDF templates with activate / duplicate / export / delete actions, Import, and the modules' Print
 * buttons. No template is a module default (CRM-451): users pick one in the Print / PDF menu.
 */
export function PdfTemplatesListView() {
    const router = useRouter();
    const [moduleFilter, setModuleFilter] = useState<ModuleFilter>('ALL');
    const [newOpen, setNewOpen] = useState(false);
    const [buttonsOpen, setButtonsOpen] = useState(false);
    const [toDelete, setToDelete] = useState<PdfTemplateListItem | null>(null);
    const [previewId, setPreviewId] = useState<string | null>(null);
    const [historyOf, setHistoryOf] = useState<PdfTemplateListItem | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'warning' | 'error' }>({ open: false, message: '', severity: 'success' });

    const query = usePdfTemplates({ includeInactive: true });
    const duplicate = useDuplicatePdfTemplate();
    const setActive = useSetPdfTemplateActive();
    const remove = useDeletePdfTemplate();
    const busy = duplicate.isPending || setActive.isPending || remove.isPending;

    const rows = useMemo(() => (query.data ?? []).filter((t) => moduleFilter === 'ALL' || t.module === moduleFilter), [query.data, moduleFilter]);

    // Read from the list so the drawer follows edits (activate, deactivate) made while it is open.
    const previewing = (query.data ?? []).find((t) => t.id === previewId) ?? null;

    const notify = (message: string, severity: 'success' | 'warning' | 'error' = 'success') => setToast({ open: true, message, severity });
    const run = async (action: () => Promise<unknown>, success: string) => {
        try {
            await action();
            notify(success);
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    const columns: DataTableColumn<PdfTemplateListItem>[] = [
        {
            id: 'name',
            label: 'Name',
            locked: true,
            minWidth: 220,
            render: (t) => (
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{t.name}</Typography>
                    {t.description && (
                        <Typography noWrap sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 420 }}>
                            {t.description}
                        </Typography>
                    )}
                </Box>
            ),
        },
        { id: 'module', label: 'Module', render: (t) => PDF_MODULE_LABELS[t.module] },
        {
            id: 'companies',
            label: 'Companies',
            minWidth: 240,
            // The issuing companies whose quotations print with this template (many to many, CRM-359).
            interactive: true,
            render: (t) =>
                t.module === 'QUOTATION' ? (
                    <TemplateCompaniesPicker template={t} onSaved={(message) => notify(message)} onError={(err) => notify(errorMessage(err), 'error')} />
                ) : null,
        },
        { id: 'status', label: 'Status', align: 'center', render: (t) => <StatusChip tone={t.isActive ? 'active' : 'inactive'}>{t.isActive ? 'Active' : 'Inactive'}</StatusChip> },
        {
            id: 'version',
            label: 'Version',
            align: 'center',
            // The version that prints, and whether unpublished changes are waiting (Draft and Publish, CRM-366).
            render: (t) => (
                <Box sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                    <StatusChip tone="neutral">v{t.publishedVersionNo}</StatusChip>
                    {t.hasDraft && (
                        <Tooltip title={`Unpublished changes${t.draftSavedBy ? ` saved by ${t.draftSavedBy}` : ''}. PDFs print v${t.publishedVersionNo} until they are published.`}>
                            <span>
                                <StatusChip tone="custom">Draft</StatusChip>
                            </span>
                        </Tooltip>
                    )}
                </Box>
            ),
        },
        { id: 'type', label: 'Type', align: 'center', render: (t) => <StatusChip tone={t.isSystem ? 'system' : 'custom'}>{t.isSystem ? 'System' : 'Custom'}</StatusChip> },
        { id: 'page', label: 'Page', render: (t) => `${t.pageSize} · ${t.orientation === 'portrait' ? 'Portrait' : 'Landscape'}` },
    ];

    const renderActions = (t: PdfTemplateListItem) => (
        <TableRowActions
            // System templates are read-only: no Edit action (the row's preview drawer links to the builder).
            editHref={t.isSystem ? undefined : ROUTES.PDF_TEMPLATE_EDIT(t.id)}
            editTooltip="Edit"
            onDelete={() => setToDelete(t)}
            deleteTooltip="Delete"
        >
            <Tooltip title="History">
                <IconButton
                    size="small"
                    aria-label={`History of ${t.name}`}
                    onClick={(e) => {
                        e.stopPropagation();
                        setHistoryOf(t);
                    }}
                    sx={actionIconSx}
                >
                    <InfoOutlinedIcon sx={{ fontSize: 17 }} />
                </IconButton>
            </Tooltip>
            <Tooltip title="Duplicate">
                <span>
                    <IconButton
                        size="small"
                        aria-label={`Duplicate ${t.name}`}
                        disabled={busy}
                        onClick={(e) => {
                            e.stopPropagation();
                            void run(async () => {
                                const copy = await duplicate.mutateAsync({ id: t.id });
                                router.push(ROUTES.PDF_TEMPLATE_EDIT(copy.id));
                            }, `"${t.name}" duplicated`);
                        }}
                        sx={actionIconSx}
                    >
                        <ContentCopyOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                </span>
            </Tooltip>
            <ExportTemplateButton template={t} disabled={busy} sx={actionIconSx} onError={(err) => notify(errorMessage(err), 'error')} />
            <Tooltip title={t.isActive ? 'Deactivate' : 'Activate'}>
                <span>
                    <IconButton
                        size="small"
                        aria-label={`${t.isActive ? 'Deactivate' : 'Activate'} ${t.name}`}
                        disabled={busy}
                        onClick={(e) => {
                            e.stopPropagation();
                            void run(() => setActive.mutateAsync({ id: t.id, isActive: !t.isActive }), `"${t.name}" ${t.isActive ? 'deactivated' : 'activated'}`);
                        }}
                        sx={actionIconSx}
                    >
                        {t.isActive ? <ToggleOnOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-emerald-600)' }} /> : <ToggleOffOutlinedIcon sx={{ fontSize: 18 }} />}
                    </IconButton>
                </span>
            </Tooltip>
        </TableRowActions>
    );

    return (
        <>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, mb: 2, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ width: 40, height: 40, borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--mui-palette-primary-soft)', border: '1px solid var(--mui-palette-primary-softBorder)', color: 'var(--crm-text-blue-600)' }}>
                    <PictureAsPdfOutlinedIcon />
                </Box>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                        PDF Templates
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                        System templates are read-only; duplicate one to customise it. Users pick from a module&apos;s active templates in its Print / PDF menu; a module with no active template shows no button. Print buttons sets each button&apos;s text and tooltip.
                    </Typography>
                </Box>
                <FormControl size="small" sx={{ ...inputSx, minWidth: 170 }}>
                    <InputLabel id="pdf-module-filter">Module</InputLabel>
                    <Select labelId="pdf-module-filter" label="Module" value={moduleFilter} clearTo="ALL" onChange={(e) => setModuleFilter(e.target.value as ModuleFilter)}>
                        <MenuItem value="ALL">All modules</MenuItem>
                        {PDF_MODULES.map((m) => (
                            <MenuItem key={m} value={m}>
                                {PDF_MODULE_LABELS[m]}
                            </MenuItem>
                        ))}
                    </Select>
                </FormControl>
                <ImportTemplateButton
                    onImported={(result) => {
                        const { message, severity } = importedMessage(result);
                        notify(message, severity);
                        // The preview drawer shows the imported design straight away.
                        setPreviewId(result.template.id);
                    }}
                    onError={(err) => notify(errorMessage(err), 'error')}
                />
                <Button startIcon={<SmartButtonOutlinedIcon />} onClick={() => setButtonsOpen(true)} sx={{ ...secondaryButtonSx, height: 36 }}>
                    Print buttons
                </Button>
                <Button variant="contained" startIcon={<AddIcon />} onClick={() => setNewOpen(true)} sx={{ ...primaryButtonSx, height: 36 }}>
                    New template
                </Button>
            </Box>

            <ErrorAlert error={query.isError ? errorMessage(query.error, 'PDF templates could not be loaded.') : null} />

            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <DataTable<PdfTemplateListItem>
                    data={rows}
                    columns={columns}
                    selectable={false}
                    keyExtractor={(t) => t.id}
                    renderActions={renderActions}
                    actionsWidth={220}
                    onRowClick={(t) => setPreviewId(t.id)}
                    activeRowId={previewId}
                    getRowHref={(t) => ROUTES.PDF_TEMPLATE_EDIT(t.id)}
                    emptyTitle="No PDF templates"
                    emptyDescription="Create a template, or import one from a file."
                    minHeight={260}
                    loading={query.isLoading}
                />
            </Box>

            <PdfTemplateHistoryDrawer template={historyOf} onClose={() => setHistoryOf(null)} />

            <PdfTemplatePreviewDrawer template={previewing} onClose={() => setPreviewId(null)} />

            <PrintButtonsDialog open={buttonsOpen} templates={query.data ?? []} onClose={() => setButtonsOpen(false)} onSaved={(message) => notify(message)} />

            <NewTemplateDialog
                open={newOpen}
                templates={query.data ?? []}
                onClose={() => setNewOpen(false)}
                onContinue={(module, source) => {
                    setNewOpen(false);
                    const qs = new URLSearchParams({ module });
                    if (source.kind === 'template') qs.set('from', source.id);
                    if (source.kind === 'starter') qs.set('starter', source.key);
                    router.push(`${ROUTES.PDF_TEMPLATE_NEW}?${qs.toString()}`);
                }}
            />

            <CommonActionModal
                open={Boolean(toDelete)}
                title={`Delete "${toDelete?.name ?? ''}"?`}
                description={
                    toDelete?.isSystem
                        ? 'This built-in template is removed for everyone and can\'t be restored or duplicated afterwards. PDFs already downloaded are not affected.'
                        : 'The template is removed for everyone. PDFs already downloaded are not affected.'
                }
                reasonLabel="Reason (optional)"
                confirmLabel="Delete template"
                confirmColor="error"
                loading={remove.isPending}
                onClose={() => setToDelete(null)}
                onConfirm={async () => {
                    if (!toDelete) return;
                    const target = toDelete;
                    await run(() => remove.mutateAsync(target.id), `"${target.name}" deleted`);
                    setToDelete(null);
                }}
            />

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </>
    );
}
