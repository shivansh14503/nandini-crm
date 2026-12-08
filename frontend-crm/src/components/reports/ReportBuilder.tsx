'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, CircularProgress, Menu, MenuItem, TextField, Typography } from '@mui/material';
import FilterListIcon from '@mui/icons-material/FilterList';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import { AppToast } from '@/components/common/AppToast';
import { ClampedText } from '@/components/common/ClampedText';
import { ActiveFilterChips, TableFilterModal, useTableFilter } from '@/components/common/TableFilter';
import { SectionCard } from '@/components/forms';
import { Badge, ConfirmDeleteDialog, errorMessage, inputSx, PillTabs, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useMassFilterColumns } from '@/components/settings/mass-update/useMassFilterColumns';
import { ROUTES } from '@/config/constants';
import { listEngineApi } from '@/hooks/queries/listEngine';
import { useFormConfigsQuery } from '@/hooks/queries/useFormConfigs';
import { useReportCatalog, useReportMutations, useReportRun } from '@/hooks/queries/useReports';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePermissions } from '@/hooks/usePermissions';
import { exportCutNote, type ExportFileFormat } from '@/services/listQuery.service';
import { reportService } from '@/services/report.service';
import { CRM_MODULE_KEYS, moduleNavLabel } from '@/types/formConfig.types';
import type { ReportDefinition, ReportDto, ReportKind, ReportModule, SummaryDefinition, SummaryReportResult, TableDefinition } from '@/types/report.types';
import { saveBlob } from '@/utils/csvExport';
import { fmtCount } from '@/utils/formats';
import { ReportChart, type ChartPoint } from './ReportChart';
import { SummaryTableView, TableResultView } from './ReportResults';
import { SummarySetup, TableSetup } from './ReportSetupPanel';
import { SaveReportDialog, type SaveReportValues } from './SaveReportDialog';
import { defaultDefinition, definitionKey, fieldLabelSx, formatMeasure, hintSx, withCriteria } from './reportUi';

/**
 * The report builder (RPT-02, Jira CRM-314): pick a module, a table (columns, sort) or a summary (groups, totals,
 * chart), narrow the records with the module's own Filter dialog, and see the result as you go. Save it (shared with
 * roles, read only for them), save a copy, export it to CSV / Excel, or delete it. Runs and exports go through the
 * server, so a reader only ever sees the records their role lets them view.
 */

const RUN_DEBOUNCE_MS = 400;

type Dialog = { kind: 'create' } | { kind: 'copy' } | { kind: 'details' } | { kind: 'delete' } | null;
interface Toast {
    message: string;
    severity: 'success' | 'error' | 'warning';
}

/** The modules the user may report on (View on the module). */
export function useReportModules(): ReportModule[] {
    const { can } = usePermissions();
    return CRM_MODULE_KEYS.filter((m) => can(m, 'view'));
}

export function ReportBuilder({ report, initialModule }: { report?: ReportDto; initialModule?: ReportModule }) {
    const modules = useReportModules();
    const [module, setModule] = useState<ReportModule | null>(report?.module ?? (initialModule && modules.includes(initialModule) ? initialModule : (modules[0] ?? null)));

    if (report && !report.definition) {
        return <BrokenReport report={report} />;
    }
    if (!module) {
        return (
            <Box sx={{ ...surfaceSx, p: 3 }}>
                <Typography sx={hintSx}>Your role can&apos;t view any module, so there is nothing to report on.</Typography>
            </Box>
        );
    }
    // Keyed by module: another module starts afresh (its own filter, columns and totals).
    return <ReportEditor key={module} module={module} modules={modules} onModuleChange={setModule} report={report} />;
}

function ReportEditor({ module, modules, onModuleChange, report }: { module: ReportModule; modules: ReportModule[]; onModuleChange: (m: ReportModule) => void; report?: ReportDto }) {
    const router = useRouter();
    const { can } = usePermissions();
    const catalog = useReportCatalog(module);
    const mutations = useReportMutations();
    const [toast, setToast] = useState<Toast | null>(null);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
    const [exporting, setExporting] = useState(false);
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(25);

    // ── Records (the module's own Filter dialog; criteria only) ─────────────────────
    const filterColumns = useMassFilterColumns(module);
    const filter = useTableFilter<unknown>({ module, columns: filterColumns, serverCount: listEngineApi(module).count, persist: false });
    const formConfigs = useFormConfigsQuery();
    const appliedSaved = useRef(false);
    useEffect(() => {
        // The saved filter goes in once the form is known (applying cleans out conditions on unknown fields).
        if (appliedSaved.current || !formConfigs.isSuccess) return;
        appliedSaved.current = true;
        const conditions = report?.definition?.criteria?.conditions;
        if (conditions && Object.keys(conditions).length) filter.apply({ conditions }, { remember: false });
    }, [formConfigs.isSuccess, report, filter]);

    // ── Setup: both kinds are kept, so switching between them loses nothing ──────────
    const [kind, setKind] = useState<ReportKind>(report?.definition?.kind ?? 'table');
    const [tableDef, setTableDef] = useState<TableDefinition | null>(report?.definition?.kind === 'table' ? report.definition : null);
    const [summaryDef, setSummaryDef] = useState<SummaryDefinition | null>(report?.definition?.kind === 'summary' ? report.definition : null);
    const table = tableDef ?? (catalog.data ? (defaultDefinition('table', catalog.data) as TableDefinition) : null);
    const summary = summaryDef ?? (catalog.data ? (defaultDefinition('summary', catalog.data) as SummaryDefinition) : null);

    const criteria = filter.criteria;
    const definition: ReportDefinition | null = useMemo(() => {
        const base = kind === 'table' ? table : summary;
        return base ? withCriteria(base, criteria) : null;
    }, [kind, table, summary, criteria]);
    const key = definitionKey(definition);
    const runnable = definition && (definition.kind === 'summary' || definition.columns.length > 0) ? definition : null;
    const debounced = useDebouncedValue(runnable, RUN_DEBOUNCE_MS);
    const [runKey, setRunKey] = useState(key);
    if (runKey !== key) {
        // A changed report starts again at its first page.
        setRunKey(key);
        setPage(1);
    }
    const run = useReportRun(module, debounced, page, limit);
    const result = run.data && run.data.kind === debounced?.kind ? run.data : undefined;

    const isOwner = !report || report.isOwner;
    const dirty = Boolean(report) && key !== definitionKey(report?.definition);
    const canExport = can(module, 'export');

    // ── Actions ─────────────────────────────────────────────────────────────────────
    const create = async (values: SaveReportValues) => {
        if (!definition) return;
        const saved = await mutations.create.mutateAsync({ ...values, module, definition });
        setDialog(null);
        router.replace(ROUTES.REPORT_DETAIL(saved.id));
    };
    const saveChanges = async () => {
        if (!report || !definition) return;
        try {
            await mutations.update.mutateAsync({ id: report.id, definition, updatedAt: report.updatedAt });
            setToast({ message: 'Report saved.', severity: 'success' });
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not save the report. Try again.'), severity: 'error' });
        }
    };
    const saveDetails = async (values: SaveReportValues) => {
        if (!report) return;
        await mutations.update.mutateAsync({ id: report.id, ...values, updatedAt: report.updatedAt });
        setDialog(null);
        setToast({ message: 'Report details saved.', severity: 'success' });
    };
    const remove = async () => {
        if (!report) return;
        try {
            await mutations.remove.mutateAsync(report.id);
            router.push(ROUTES.REPORTS);
        } catch (err) {
            setDialog(null);
            setToast({ message: errorMessage(err, 'Could not delete the report. Try again.'), severity: 'error' });
        }
    };
    const exportAs = async (format: ExportFileFormat) => {
        setExportAnchor(null);
        if (!definition) return;
        setExporting(true);
        try {
            const file = await reportService.export({ module, definition, format, ...(report ? { name: report.name } : {}) });
            if (file.rows === 0) {
                setToast({ message: 'No records match this report, so there is nothing to export.', severity: 'success' });
                return;
            }
            saveBlob(file.blob, file.fileName);
            const note = definition.kind === 'table' ? exportCutNote({ truncated: file.total > file.rows, total: file.total, limitedBy: file.limitedBy, data: { length: file.rows } as unknown[] }, 'records') : null;
            const done = definition.kind === 'table' ? `Exported ${fmtCount(file.rows)} ${file.rows === 1 ? 'record' : 'records'}.` : 'Exported the summary.';
            setToast({ message: note ? `${done} ${note}` : done, severity: note ? 'warning' : 'success' });
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not export the report. Try again.'), severity: 'error' });
        } finally {
            setExporting(false);
        }
    };

    // ── Layout ──────────────────────────────────────────────────────────────────────
    const title = report?.name ?? 'New report';
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 1.75, sm: 2 }, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 1.5, alignItems: { md: 'flex-start' }, minWidth: 0 }}>
                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                            {title}
                        </Typography>
                        {dirty && report?.isOwner && <Badge tone="unsaved">Unsaved changes</Badge>}
                        {report?.standard && <Badge tone="system">Standard report</Badge>}
                        {report && !report.isOwner && !report.standard && <Badge tone="shared">Shared by {report.ownerName}</Badge>}
                        {report?.isOwner && report.sharedRoleIds.length > 0 && <Badge tone="shared">Shared with {report.sharedRoleIds.length === 1 ? '1 role' : `${report.sharedRoleIds.length} roles`}</Badge>}
                    </Box>
                    {report?.description ? (
                        <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{report.description}</ClampedText>
                    ) : (
                        <Typography sx={hintSx}>
                            {report
                                ? report.standard
                                    ? 'A ready-made report. Change the setup to explore, and save a copy to keep your changes.'
                                    : report.isOwner
                                    ? 'Change the setup and save, or save a copy under another name.'
                                    : 'You can change the setup and run it, but only its owner can save it. Save a copy to keep your changes.'
                                : 'Pick what to report on; the result updates as you go. Save it to come back to it.'}
                        </Typography>
                    )}
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    {canExport && (
                        <>
                            <Button
                                variant="outlined"
                                startIcon={exporting ? <CircularProgress size={14} /> : <FileDownloadOutlinedIcon />}
                                disabled={!runnable || exporting}
                                onClick={(e) => setExportAnchor(e.currentTarget)}
                                sx={{ ...secondaryButtonSx, minHeight: 36 }}
                            >
                                Export
                            </Button>
                            <Menu anchorEl={exportAnchor} open={Boolean(exportAnchor)} onClose={() => setExportAnchor(null)}>
                                <MenuItem onClick={() => void exportAs('xlsx')}>Excel (.xlsx)</MenuItem>
                                <MenuItem onClick={() => void exportAs('csv')}>CSV (.csv)</MenuItem>
                            </Menu>
                        </>
                    )}
                    {report?.isOwner && (
                        <>
                            <Button variant="outlined" onClick={() => setDialog({ kind: 'delete' })} sx={{ ...secondaryButtonSx, minHeight: 36, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' } }}>
                                Delete
                            </Button>
                            <Button variant="outlined" onClick={() => setDialog({ kind: 'details' })} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                                Details
                            </Button>
                        </>
                    )}
                    {report && (
                        <Button variant="outlined" disabled={!runnable} onClick={() => setDialog({ kind: 'copy' })} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                            {report.standard ? 'Save a copy' : 'Save as'}
                        </Button>
                    )}
                    {isOwner && (
                        <Button
                            variant="contained"
                            disabled={!runnable || (Boolean(report) && !dirty) || mutations.update.isPending}
                            onClick={() => (report ? void saveChanges() : setDialog({ kind: 'create' }))}
                            sx={{ ...primaryButtonSx, minHeight: 36 }}
                        >
                            {mutations.update.isPending ? 'Saving…' : 'Save'}
                        </Button>
                    )}
                </Box>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 380px) minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <SectionCard label="Report" icon={<TuneRoundedIcon />} noGap>
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <Box>
                                <Typography sx={fieldLabelSx}>Module</Typography>
                                <TextField
                                    select
                                    fullWidth
                                    size="small"
                                    value={module}
                                    disabled={Boolean(report)}
                                    onChange={(e) => onModuleChange(e.target.value as ReportModule)}
                                    sx={inputSx}
                                    helperText={report ? `A ${report.standard ? 'standard' : 'saved'} report keeps its module. Start a new report for another module.` : undefined}
                                    slotProps={{ htmlInput: { 'aria-label': 'Module' } }}
                                >
                                    {modules.map((m) => (
                                        <MenuItem key={m} value={m}>
                                            {moduleNavLabel(m)}
                                        </MenuItem>
                                    ))}
                                </TextField>
                            </Box>
                            <Box>
                                <Typography sx={fieldLabelSx}>Report Type</Typography>
                                <PillTabs
                                    items={[
                                        { key: 'table', label: 'Table', icon: <TableChartOutlinedIcon sx={{ fontSize: 16 }} /> },
                                        { key: 'summary', label: 'Summary', icon: <InsightsOutlinedIcon sx={{ fontSize: 16 }} /> },
                                    ]}
                                    value={kind}
                                    onChange={setKind}
                                />
                                <Typography sx={{ ...hintSx, mt: 0.75 }}>
                                    {kind === 'table' ? 'One line per record, with the columns you pick.' : 'Records counted and totalled by up to two fields, with a chart.'}
                                </Typography>
                            </Box>
                        </Box>
                    </SectionCard>

                    <SectionCard
                        label="Records"
                        icon={<FilterListIcon />}
                        noGap
                        action={
                            <Button size="small" variant="outlined" startIcon={<FilterListIcon />} onClick={filter.open} sx={{ ...secondaryButtonSx, minHeight: 32 }}>
                                Filter{filter.activeCount ? ` (${filter.activeCount})` : ''}
                            </Button>
                        }
                    >
                        {filter.activeCount ? (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                <ActiveFilterChips controller={filter} />
                            </Box>
                        ) : (
                            <Typography sx={hintSx}>Every {moduleNavLabel(module).toLowerCase()} record your role can view. Use Filter to narrow it down.</Typography>
                        )}
                    </SectionCard>

                    <SectionCard label={kind === 'table' ? 'Columns' : 'Summary'} noGap>
                        {catalog.isLoading && <CircularProgress size={20} />}
                        {catalog.isError && <Alert severity="error">{errorMessage(catalog.error, 'Could not load the fields of this module.')}</Alert>}
                        {catalog.data && kind === 'table' && table && <TableSetup catalog={catalog.data} definition={table} onChange={setTableDef} />}
                        {catalog.data && kind === 'summary' && summary && <SummarySetup catalog={catalog.data} definition={summary} onChange={setSummaryDef} />}
                    </SectionCard>
                </Box>

                <SectionCard
                    label="Result"
                    noGap
                    action={
                        run.isFetching ? (
                            <CircularProgress size={16} aria-label="Running the report" />
                        ) : result?.kind === 'table' ? (
                            <Typography sx={hintSx}>{fmtCount(result.total)} records</Typography>
                        ) : result?.kind === 'summary' ? (
                            <Typography sx={hintSx}>{fmtCount(result.total.count)} records</Typography>
                        ) : null
                    }
                    contentSx={{ minWidth: 0 }}
                >
                    {!runnable && <Typography sx={hintSx}>Pick at least one column.</Typography>}
                    {runnable && run.isError && <Alert severity="error">{errorMessage(run.error, 'Could not run the report. Try again.')}</Alert>}
                    {runnable && !result && run.isLoading && (
                        <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                            <CircularProgress size={24} />
                        </Box>
                    )}
                    {runnable && result?.kind === 'table' && (
                        <TableResultView
                            result={result}
                            module={module}
                            onPageChange={setPage}
                            onLimitChange={(next) => {
                                setLimit(next);
                                setPage(1);
                            }}
                        />
                    )}
                    {runnable && result?.kind === 'summary' && debounced?.kind === 'summary' && <SummaryResult result={result} chart={debounced.chart} />}
                </SectionCard>
            </Box>

            <TableFilterModal controller={filter} sortOptions={[]} />
            {dialog?.kind === 'create' && (
                <SaveReportDialog title="Save report" confirmLabel="Save" initial={{ name: '', description: null, sharedRoleIds: [] }} onSave={create} onClose={() => setDialog(null)} />
            )}
            {dialog?.kind === 'copy' && report && (
                <SaveReportDialog
                    title="Save a copy"
                    confirmLabel="Save copy"
                    initial={{ name: (report.standard ? report.name : `${report.name} (copy)`).slice(0, 120), description: report.description, sharedRoleIds: [] }}
                    onSave={create}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'details' && report && (
                <SaveReportDialog
                    title="Report details"
                    confirmLabel="Save"
                    initial={{ name: report.name, description: report.description, sharedRoleIds: report.sharedRoleIds }}
                    onSave={saveDetails}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'delete' && report && (
                <ConfirmDeleteDialog open title="Delete report?" confirmDisabled={mutations.remove.isPending} onConfirm={() => void remove()} onClose={() => setDialog(null)}>
                    <Typography sx={{ fontSize: '0.85rem' }}>
                        &quot;{report.name}&quot; will be deleted{report.sharedRoleIds.length ? ', also for the roles it is shared with' : ''}. The records it reports on are not touched.
                    </Typography>
                </ConfirmDeleteDialog>
            )}
            <AppToast open={Boolean(toast)} message={toast?.message ?? ''} severity={toast?.severity} onClose={() => setToast(null)} />
        </Box>
    );
}

/** A summary's chart (first grouping, by the first total or the record count) above its table. */
function SummaryResult({ result, chart }: { result: SummaryReportResult; chart: SummaryDefinition['chart'] }) {
    const measure = result.measures[0];
    const levelRows = result.groups.length > 1 ? result.subtotals : result.rows;
    const points: ChartPoint[] = levelRows.map((row) => {
        const value = measure ? (row.values[0] ?? 0) : row.count;
        return { key: row.keys[0]?.value ?? '', label: row.keys[0]?.label ?? '', value, display: measure ? formatMeasure(row.values[0] ?? null, measure) : fmtCount(row.count) };
    });
    const showChart = chart !== 'none' && result.groups.length > 0;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
            {showChart && (
                <Box component="figure" sx={{ m: 0, display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                    <Typography component="figcaption" sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                        {measure ? measure.label : 'Records'} by {result.groups[0].label}
                    </Typography>
                    <ReportChart
                        chart={chart}
                        points={points}
                        valueLabel={measure ? measure.label : 'Records'}
                        byPeriod={Boolean(result.groups[0].bucket)}
                        additive={!measure || measure.fn === 'sum'}
                        formatValue={(v) => (measure ? formatMeasure(v, measure) : fmtCount(v))}
                    />
                </Box>
            )}
            <SummaryTableView result={result} />
        </Box>
    );
}

/** A saved report whose setup no longer reads: it can only be deleted. */
function BrokenReport({ report }: { report: ReportDto }) {
    const router = useRouter();
    const { remove } = useReportMutations();
    return (
        <Box sx={{ ...surfaceSx, p: { xs: 2, sm: 3 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                {report.name}
            </Typography>
            <Alert severity="warning">This report&apos;s setup can no longer be read, so it can&apos;t run. {report.isOwner ? 'Delete it and build it again.' : 'Ask its owner to rebuild it.'}</Alert>
            {report.isOwner && (
                <Box>
                    <Button
                        variant="outlined"
                        disabled={remove.isPending}
                        onClick={() => void remove.mutateAsync(report.id).then(() => router.push(ROUTES.REPORTS))}
                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    >
                        Delete report
                    </Button>
                </Box>
            )}
        </Box>
    );
}
