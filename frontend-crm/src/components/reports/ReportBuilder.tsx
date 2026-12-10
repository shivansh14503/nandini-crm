'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, CircularProgress, Menu, MenuItem, TextField, Typography } from '@mui/material';
import FilterListIcon from '@mui/icons-material/FilterList';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import FunctionsRoundedIcon from '@mui/icons-material/FunctionsRounded';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import { AppToast } from '@/components/common/AppToast';
import { ClampedText } from '@/components/common/ClampedText';
import { SectionCard } from '@/components/forms';
import { Badge, ConfirmDeleteDialog, errorMessage, inputSx, PillTabs, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { countConditions, type ConditionBuilderField } from '@/components/settings/conditions/ConditionBuilder';
import { ROUTES } from '@/config/constants';
import { useReportCatalog, useReportLinks, useReportMutations, useReportRun } from '@/hooks/queries/useReports';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePermissions } from '@/hooks/usePermissions';
import { exportCutNote } from '@/services/listQuery.service';
import { reportService, type ReportExportFormat } from '@/services/report.service';
import { CRM_MODULE_KEYS, moduleNavLabel } from '@/types/formConfig.types';
import { validateConditions } from '@/lib/conditions/conditions';
import {
    childKey,
    MAX_REPORT_COLUMNS,
    REPORT_VIEWS,
    type ChildTotal,
    type ReportConditions,
    type ReportDefinition,
    type ReportDto,
    type ReportKind,
    type ReportModule,
    type SummaryDefinition,
    type TableDefinition,
} from '@/types/report.types';
import { saveBlob } from '@/utils/csvExport';
import { fmtCount } from '@/utils/formats';
import { ConditionSummary, ReportConditionsDialog, useReportConditionFields } from './ReportConditions';
import { ReportDrillDialog } from './ReportDrillDialog';
import { ReportModuleTree } from './ReportModuleTree';
import { SummaryChart, SummaryTableView, TableResultView, type ChartDrill } from './ReportResults';
import { ChartSetup, SummarySetup, TableSetup } from './ReportSetupPanel';
import { newTotal, ReportTotalDialog, TotalsSetup } from './ReportTotals';
import { SaveReportDialog, type SaveReportValues } from './SaveReportDialog';
import { ScheduleButton } from './schedules/ScheduleButton';
import { chartSummary, dataDefinition, reportParts } from './reportChart';
import { conditionPaths, pathsShown } from './reportPaths';
import { catalogWithTotals, CHILD_TOTALS_GROUP, conditionsWithout, resolveTotals, setupWithout } from './reportTotals';
import { defaultDefinition, definitionKey, fieldLabelSx, hintSx, withRecords } from './reportUi';

/**
 * The report builder (RPT-02, Jira CRM-314): pick a module, bring in the modules related to it from the module tree
 * (CRM-406), pick a table (columns, sort) or a summary (groups, totals),
 * narrow the records with condition groups (AND / OR, RPT-05), count or add up the records linked to each record
 * (related totals, RPT-08), and see the result as you go: its table, its chart or both (RPT-07), where a mark of the
 * chart opens the records behind it. Save it (shared with
 * roles, read only for them), save a copy, export it to CSV / Excel, or delete it. Runs and exports go through the
 * server, so a reader only ever sees the records their role lets them view.
 */

const RUN_DEBOUNCE_MS = 400;

type Dialog =
    | { kind: 'create' }
    | { kind: 'copy' }
    | { kind: 'details' }
    | { kind: 'delete' }
    | { kind: 'conditions' }
    | { kind: 'total'; total: ChildTotal }
    | { kind: 'drill'; drill: ChartDrill }
    | null;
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
    const mutations = useReportMutations();
    const [toast, setToast] = useState<Toast | null>(null);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
    const [exporting, setExporting] = useState(false);
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(25);

    // ── What the report is made of. Both kinds of setup are kept, so switching between them loses nothing ──────────
    const [totals, setTotals] = useState<ChildTotal[]>(report?.definition?.childTotals ?? []);
    const [conditions, setConditions] = useState<ReportConditions>(report?.definition?.conditions ?? null);
    const [kind, setKind] = useState<ReportKind>(report?.definition?.kind ?? 'table');
    const [tableDef, setTableDef] = useState<TableDefinition | null>(report?.definition?.kind === 'table' ? report.definition : null);
    const [summaryDef, setSummaryDef] = useState<SummaryDefinition | null>(report?.definition?.kind === 'summary' ? report.definition : null);

    // ── Related modules (the module tree): the fields of every module the report names or the tree has opened ──────────
    const links = useReportLinks();
    const [opened, setOpened] = useState<string[]>([]);
    const usedPaths = useMemo(
        () => new Set([...(tableDef ? pathsShown(tableDef) : []), ...(summaryDef ? pathsShown(summaryDef) : []), ...conditionPaths(conditions)]),
        [tableDef, summaryDef, conditions],
    );
    const paths = useMemo(() => [...new Set([...usedPaths, ...opened])].sort(), [usedPaths, opened]);
    const catalog = useReportCatalog(module, paths);
    const settledCatalog = !catalog.isLoading && !catalog.isPlaceholderData;

    // ── Related totals (counts and totals of the records that link to each record) ──────────
    // What the pickers offer: the module's own fields, its linked records', and the report's totals.
    const offered = useMemo(() => (catalog.data ? catalogWithTotals(catalog.data, totals) : undefined), [catalog.data, totals]);
    const totalFields = useMemo(
        () => (catalog.data ? resolveTotals(catalog.data, totals).map((t): ConditionBuilderField => ({ key: t.key, label: t.label, kind: 'number', group: CHILD_TOTALS_GROUP })) : []),
        [catalog.data, totals],
    );

    // ── Records (condition groups over the module's Filter dialog fields, its linked records' fields and its totals) ──
    const related = catalog.data?.related;
    const conditionFields = useReportConditionFields(module, conditions, related, totalFields);
    const conditionCount = conditions ? countConditions(conditions) : 0;
    // A condition on a field the form no longer has (or one left incomplete) keeps no record: say so. Not before the
    // catalog has said which related records' fields there are.
    const brokenConditions = useMemo(
        () => (conditions && conditionFields.length > 0 && settledCatalog ? validateConditions(conditions, conditionFields).length : 0),
        [conditions, conditionFields, settledCatalog],
    );

    // ── Setup ──────────
    const table = tableDef ?? (catalog.data ? (defaultDefinition('table', catalog.data) as TableDefinition) : null);
    const summary = summaryDef ?? (catalog.data ? (defaultDefinition('summary', catalog.data) as SummaryDefinition) : null);

    const definition: ReportDefinition | null = useMemo(() => {
        const base = kind === 'table' ? table : summary;
        return base ? withRecords(base, conditions, totals) : null;
    }, [kind, table, summary, conditions, totals]);
    const key = definitionKey(definition);
    const runnable = definition && (definition.kind === 'summary' || definition.columns.length > 0) ? definition : null;
    const debounced = useDebouncedValue(runnable, RUN_DEBOUNCE_MS);
    const [runKey, setRunKey] = useState(key);
    if (runKey !== key) {
        // A changed report starts again at its first page.
        setRunKey(key);
        setPage(1);
    }
    // How the report is shown (its view and chart type) changes at once; what it reads is run after a pause, and
    // without the view, so switching it asks the server nothing new.
    const parts = runnable ? reportParts(runnable) : null;
    const settled = debounced && debounced.kind === runnable?.kind ? debounced : null;
    const data = useMemo(() => (settled ? dataDefinition(settled) : null), [settled]);
    const plotted = useMemo(() => {
        const summary = settled ? chartSummary(settled) : null;
        return summary ? dataDefinition(summary) : null;
    }, [settled]);
    // A summary's one run feeds its chart and its table; a table report runs its page and, for a chart, its "Chart by".
    const run = useReportRun(module, data && (data.kind === 'summary' || parts?.table) ? data : null, page, limit);
    const chartRun = useReportRun(module, data?.kind === 'table' && parts?.chart ? plotted : null, 1, limit);
    const result = run.data && run.data.kind === data?.kind ? run.data : undefined;
    const charted = result?.kind === 'summary' ? result : data?.kind === 'table' && chartRun.data?.kind === 'summary' ? chartRun.data : undefined;
    const runError = run.error ?? chartRun.error;
    const records = result?.kind === 'table' ? result.total : (result?.total.count ?? charted?.total.count);
    const changeDefinition = (next: ReportDefinition) => (next.kind === 'table' ? setTableDef(next) : setSummaryDef(next));
    // The records behind a chart's mark are listed with a table report's own columns, or the module's usual ones.
    const drillDefinition = useMemo((): TableDefinition | null => {
        if (!runnable) return null;
        if (runnable.kind === 'table') return dataDefinition(runnable);
        // The rows behind a summary's mark are the rows it counted: one per related record its groupings and totals show.
        return catalog.data
            ? { ...(defaultDefinition('table', catalog.data) as TableDefinition), conditions: runnable.conditions, childTotals: runnable.childTotals, rowPaths: [...pathsShown(runnable)] }
            : null;
    }, [runnable, catalog.data]);

    const applyTotal = (next: ChildTotal) => {
        const isNew = !totals.some((t) => t.id === next.id);
        setTotals(isNew ? [...totals, next] : totals.map((t) => (t.id === next.id ? next : t)));
        // A new total shows at once in a table report: as its last column.
        if (isNew && table && table.columns.length < MAX_REPORT_COLUMNS) setTableDef({ ...table, columns: [...table.columns, childKey(next.id)] });
        setDialog(null);
    };
    const removeTotal = (total: ChildTotal) => {
        const key = childKey(total.id);
        setTotals(totals.filter((t) => t.id !== total.id));
        // Nothing may go on naming it: its column, the sort, the totals and the conditions on it go with it.
        if (tableDef) setTableDef(setupWithout(tableDef, key));
        if (summaryDef) setSummaryDef(setupWithout(summaryDef, key));
        setConditions(conditionsWithout(conditions, key));
    };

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
    const exportAs = async (format: ReportExportFormat) => {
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
            const cut = file.total > file.rows;
            const note =
                definition.kind !== 'table' || !cut
                    ? null
                    : format === 'pdf' && file.limitedBy === 'system'
                      ? `Only the first ${fmtCount(file.rows)} of ${fmtCount(file.total)} matching records fit in a PDF. Export to Excel for all of them.`
                      : exportCutNote({ truncated: cut, total: file.total, limitedBy: file.limitedBy, data: { length: file.rows } as unknown[] }, 'records');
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
                                <MenuItem onClick={() => void exportAs('pdf')}>PDF (.pdf)</MenuItem>
                            </Menu>
                        </>
                    )}
                    {report && <ScheduleButton preset={{ targetKind: 'report', reportSource: report.standard ? 'standard' : 'saved', targetId: report.id, name: report.name }} />}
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
                                    {kind === 'table' ? 'One line per record, with the columns you pick.' : 'Records counted and totalled by up to two fields.'}
                                </Typography>
                            </Box>
                        </Box>
                    </SectionCard>

                    <SectionCard
                        label="Records"
                        icon={<FilterListIcon />}
                        noGap
                        action={
                            <Button size="small" variant="outlined" startIcon={<FilterListIcon />} onClick={() => setDialog({ kind: 'conditions' })} sx={{ ...secondaryButtonSx, minHeight: 32 }}>
                                Conditions{conditionCount ? ` (${conditionCount})` : ''}
                            </Button>
                        }
                    >
                        {conditions ? (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                                {brokenConditions > 0 && (
                                    <Alert severity="warning">
                                        {brokenConditions === 1 ? 'One condition can no longer be tested' : `${brokenConditions} conditions can no longer be tested`} (its field may have left the form, or it
                                        reads a linked record your role can&apos;t view), so it keeps no record. Open Conditions to fix or remove it.
                                    </Alert>
                                )}
                                <ConditionSummary group={conditions} fields={conditionFields} />
                            </Box>
                        ) : (
                            <Typography sx={hintSx}>Every {moduleNavLabel(module).toLowerCase()} record your role can view. Use Conditions to narrow it down, with AND and OR.</Typography>
                        )}
                    </SectionCard>

                    {catalog.data && links.data && table && summary && (
                        <SectionCard label="Modules and Fields" icon={<AccountTreeOutlinedIcon />} noGap>
                            <ReportModuleTree
                                module={module}
                                graph={links.data}
                                catalog={catalog.data}
                                loading={catalog.isFetching}
                                definition={kind === 'table' ? table : summary}
                                used={usedPaths}
                                onOpen={(path) => setOpened((before) => (before.includes(path) ? before : [...before, path]))}
                                onChange={changeDefinition}
                            />
                        </SectionCard>
                    )}

                    <SectionCard label={kind === 'table' ? 'Columns' : 'Summary'} noGap>
                        {catalog.isLoading && <CircularProgress size={20} />}
                        {catalog.isError && <Alert severity="error">{errorMessage(catalog.error, 'Could not load the fields of this module.')}</Alert>}
                        {offered && kind === 'table' && table && <TableSetup catalog={offered} definition={table} onChange={setTableDef} />}
                        {offered && kind === 'summary' && summary && <SummarySetup catalog={offered} definition={summary} onChange={setSummaryDef} />}
                        {related && related.some((l) => l.many && definition && pathsShown(definition).has(l.key)) && (
                            <Typography sx={{ ...hintSx, mt: 1.25 }}>
                                This report lists one line per related record of{' '}
                                {related
                                    .filter((l) => l.many && definition && pathsShown(definition).has(l.key))
                                    .map((l) => l.label)
                                    .join(', ')}
                                : a record with several of them appears once for each, and one with none appears once with those fields blank.
                            </Typography>
                        )}
                    </SectionCard>

                    {catalog.data && (
                        <SectionCard label="Related Totals" icon={<FunctionsRoundedIcon />} noGap>
                            <TotalsSetup
                                catalog={catalog.data}
                                totals={totals}
                                recordsLabel={moduleNavLabel(module).toLowerCase()}
                                onAdd={() => {
                                    const total = newTotal(catalog.data, totals);
                                    if (total) setDialog({ kind: 'total', total });
                                }}
                                onEdit={(total) => setDialog({ kind: 'total', total })}
                                onRemove={removeTotal}
                            />
                        </SectionCard>
                    )}

                    {offered && definition && (
                        <SectionCard label="Chart" icon={<BarChartRoundedIcon />} noGap>
                            <ChartSetup catalog={offered} definition={definition} onChange={changeDefinition} />
                        </SectionCard>
                    )}
                </Box>

                <SectionCard
                    label="Result"
                    noGap
                    action={
                        run.isFetching || chartRun.isFetching ? (
                            <CircularProgress size={16} aria-label="Running the report" />
                        ) : records !== undefined ? (
                            <Typography sx={hintSx}>{fmtCount(records)} records</Typography>
                        ) : null
                    }
                    contentSx={{ minWidth: 0 }}
                >
                    {!runnable && <Typography sx={hintSx}>Pick at least one column.</Typography>}
                    {runnable && parts && (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', minWidth: 0 }}>
                                <Typography sx={{ ...fieldLabelSx, mb: 0 }}>Show</Typography>
                                <PillTabs items={REPORT_VIEWS.map((v) => ({ key: v.value, label: v.label }))} value={runnable.view} onChange={(view) => changeDefinition({ ...runnable, view })} />
                                {runnable.view !== 'table' && !parts.chart && <Typography sx={hintSx}>Pick a Chart By field under Chart to draw a chart of these records.</Typography>}
                            </Box>
                            {runError && <Alert severity="error">{errorMessage(runError, 'Could not run the report. Try again.')}</Alert>}
                            {((parts.table && !result && run.isLoading) || (parts.chart && !charted && (run.isLoading || chartRun.isLoading))) && (
                                <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                                    <CircularProgress size={24} />
                                </Box>
                            )}
                            {parts.chart && charted && (
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                                    <SummaryChart result={charted} chart={runnable.chart} onDrill={drillDefinition ? (drill) => setDialog({ kind: 'drill', drill }) : undefined} />
                                    {charted.groups.length > 0 && charted.total.count > 0 && <Typography sx={hintSx}>Click a part of the chart to see its records.</Typography>}
                                </Box>
                            )}
                            {parts.table && result?.kind === 'table' && (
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
                            {parts.table && result?.kind === 'summary' && <SummaryTableView result={result} />}
                        </Box>
                    )}
                </SectionCard>
            </Box>

            {dialog?.kind === 'drill' && drillDefinition && <ReportDrillDialog module={module} definition={drillDefinition} drill={dialog.drill} onClose={() => setDialog(null)} />}

            {dialog?.kind === 'conditions' && (
                <ReportConditionsDialog
                    value={conditions}
                    fields={conditionFields}
                    recordsLabel={moduleNavLabel(module).toLowerCase()}
                    onApply={(next) => {
                        setConditions(next);
                        setDialog(null);
                    }}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'total' && catalog.data && (
                <ReportTotalDialog catalog={catalog.data} value={dialog.total} recordsLabel={moduleNavLabel(module).toLowerCase()} onApply={applyTotal} onClose={() => setDialog(null)} />
            )}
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
