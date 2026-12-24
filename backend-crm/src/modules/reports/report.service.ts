import type { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { numberCell, type TableCell } from '../../utils/xlsxWriter.js';
import { optionalLongText } from '../../validators/common.js';
import { businessToday } from '../../validators/notInPast.js';
import { excelColumn, exportColumnCatalog, formatExportCell, readColumnValue, type ExportColumn } from '../exports/exportColumns.js';
import {
    cellBatches,
    EXPORT_FILE_FORMATS,
    EXPORT_HEADERS,
    exportFileName,
    listExportTabular,
    loadCellContext,
    sendTabularFile,
    tabularFileBuffer,
    type ExportFileFormat,
    type PreparedListExport,
    type TabularFile,
} from '../exports/listExportFile.js';
import type { DisplayFormats } from '../company-formats/core/displayFormats.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { companySettingsService } from '../company-settings/companySettings.service.js';
import { formatCurrency, formatDateTime, formatNumber } from '../pdf/format.js';
import { ENV } from '../../config/env.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { noteListExport } from '../security-alerts/securityAlert.signals.js';
import { canDo, permissionDeniedMessage, type AccessAction } from '../shared/accessControl.js';
import type { ConditionRule } from '../conditions/core/conditions.js';
import { conditionTreeProblems } from '../shared/listQuery/conditionSql.js';
import type { ReportScope } from '../shared/listQuery/listEngine.js';
import { DATE_BUCKETS } from '../shared/listQuery/reportSql.js';
import { MAX_PATH_LINKS, pathAndAncestors, PATH_SEPARATOR, splitRelatedKey, type RelatedSource } from '../shared/listQuery/relatedSql.js';
import { MAX_PAGE_SIZE } from '../../utils/pagination.js';
import { columnType, reportCatalog, sortKeyOf, type ReportCatalog } from './report.catalog.js';
import { chartDrawn, chartSummary, OTHER_SERIES_KEY, stackedSeries } from './report.chart.js';
import { asChildTotal, attachChildTotals, reportChildren, reportTotals, totalColumn, type ReportChild, type ReportTotal } from './report.children.js';
import type { ReportPdfChart } from './report.chartSvg.js';
import {
    MAX_REPORT_COLUMNS,
    MAX_REPORT_GROUPS,
    moduleTitle,
    parseDefinition,
    reportDefinitionSchema,
    reportModuleSchema,
    tableDefinitionSchema,
    type ReportChart,
    type ReportDefinition,
    type ReportModule,
    type SummaryDefinition,
    type TableDefinition,
} from './report.definition.js';
import { REPORT_QUERIES } from './report.queries.js';
import { asRelatedLink, pathsShown, pathsUsed, reportLinkGraph, resolvePaths, type ReportPath } from './report.paths.js';
import { attachLinkedRecords, relatedColumn } from './report.related.js';
import { MAX_PDF_ROWS, renderReportPdf, type ReportPdfRow, type ReportPdfSection } from './report.pdf.js';
import { standardReports, type StandardReport } from './report.standard.js';
import {
    drillMarks,
    fieldOf,
    groupLabeler,
    MAX_SUMMARY_ROWS,
    measureCell,
    orderSummaryRows,
    summaryColumns,
    summaryFileRows,
    type SummaryGroupColumn,
    type SummaryMeasureColumn,
    type SummaryRow,
} from './report.run.js';
import { unchangedSince } from '../shared/unchangedSince.js';

/**
 * Reports (admin plan RPT-02, Jira CRM-314): run a table or summary report on one module, export it, and keep saved
 * reports. Every run goes through the module's list engine, so the reader only ever sees records their role lets them
 * view; running needs View on the module, exporting needs Export (and is audited and capped like a list export).
 * A report can also read the records around its module's, any number of links away and either way (RPT-06 and CRM-406,
 * report.paths.ts): only for a reader with View on every module on the way, and only the records their role lets them
 * view. The same goes for the records that link to its module, which a report can count and total per record (RPT-08,
 * report.children.ts).
 *
 * A report opens as its table, its chart or both (RPT-07, report.chart.ts); a run with `drill` lists the records behind
 * one mark of the chart.
 *
 * A saved report belongs to the user who saved it: only they change or delete it. The roles it is shared with may
 * open and run it (read only); a reader without View on its module doesn't see it.
 */

const nameSchema = z.string().trim().min(1, { message: 'Give the report a name.' }).max(120, { message: 'A report name cannot exceed 120 characters.' });
const roleIdsSchema = z.array(z.number().int().positive()).max(100).transform((ids) => [...new Set(ids)]);

export const reportRunSchema = z.object({
    module: reportModuleSchema,
    definition: reportDefinitionSchema,
    /** Table reports: the page. */
    page: z.coerce.number().int().min(1).catch(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).catch(25).default(25),
    /**
     * Table reports: only the records behind one mark of a chart (RPT-07): those whose grouping has `value`, as a
     * summary's row keys it ('' = the empty group). One entry per grouping of the chart.
     */
    drill: z
        .array(z.object({ fieldKey: z.string().trim().min(1).max(200), bucket: z.enum(DATE_BUCKETS).optional(), value: z.string().max(400) }))
        .max(MAX_REPORT_GROUPS)
        .default([]),
});
type DrillInput = z.infer<typeof reportRunSchema>['drill'][number];

/** CSV / Excel like a list export, or a PDF (CRM-336). */
export const REPORT_FILE_FORMATS = [...EXPORT_FILE_FORMATS, 'pdf'] as const;

export const reportExportSchema = z.object({
    module: reportModuleSchema,
    definition: reportDefinitionSchema,
    format: z.enum(REPORT_FILE_FORMATS).default('xlsx'),
    /** The file's name (the report's name); default the module. */
    name: z.string().trim().max(120).optional(),
});

export const reportCreateSchema = z.object({
    name: nameSchema,
    description: optionalLongText(),
    module: reportModuleSchema,
    definition: reportDefinitionSchema,
    sharedRoleIds: roleIdsSchema.default([]),
});

export const reportUpdateSchema = z.object({
    name: nameSchema.optional(),
    /** Long text, no limit; '' or null clears it. */
    description: z
        .string()
        .trim()
        .nullish()
        .transform((v) => (v === undefined ? undefined : v || null)),
    definition: reportDefinitionSchema.optional(),
    sharedRoleIds: roleIdsSchema.optional(),
    /** The `updatedAt` the client read: a report changed since then answers 409 STALE_WRITE. */
    updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the report’s last update time.' }),
});

export const reportIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
export const reportModuleParamSchema = z.object({ module: reportModuleSchema });
/** `?path=<token>` once per related module whose fields the builder lists. */
export const reportCatalogQuerySchema = z.object({
    path: z
        .union([z.string(), z.array(z.string())])
        .optional()
        .transform((v) => (v === undefined ? [] : [v].flat()))
        .pipe(z.array(z.string().trim().min(1).max(200).refine((token) => token.split(PATH_SEPARATOR).length <= MAX_PATH_LINKS, { message: `A path follows at most ${MAX_PATH_LINKS} links.` })).max(MAX_REPORT_COLUMNS)),
});

export interface ReportDto {
    id: string;
    name: string;
    description: string | null;
    module: ReportModule;
    /** Null when the saved definition no longer reads (the report can only be deleted). */
    definition: ReportDefinition | null;
    sharedRoleIds: number[];
    owner: string;
    ownerName: string;
    /** The reader saved it: they may change and delete it. */
    isOwner: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface TableReportResult {
    kind: 'table';
    columns: { key: string; label: string; type: string }[];
    rows: { id: string; cells: string[] }[];
    total: number;
    page: number;
    limit: number;
}

/** One column of a table report on one record. */
export interface ReportCell {
    key: string;
    label: string;
    type: string;
    /** As in an export file; '' = nothing. */
    text: string;
}

export interface SummaryReportResult {
    kind: 'summary';
    groups: SummaryGroupColumn[];
    measures: SummaryMeasureColumn[];
    rows: SummaryRow[];
    /** With two groups: each first-level value's own totals (exact for every measure, in the rows' order); else []. */
    subtotals: SummaryRow[];
    total: { count: number; values: (number | null)[] };
    /** More groups than MAX_SUMMARY_ROWS: the smallest were left out (the totals still count them). */
    truncated: boolean;
}

export type ReportResult = TableReportResult | SummaryReportResult;

interface ReportRow {
    id: string;
    name: string;
    description: string | null;
    module: string;
    definitionJson: string;
    sharedRoleIdsJson: string | null;
    owner: string;
    createdAt: Date;
    updatedAt: Date;
}

const sameUser = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function parseRoleIds(json: string | null): number[] {
    if (!json) return [];
    try {
        const value = JSON.parse(json) as unknown;
        return Array.isArray(value) ? value.filter((v): v is number => Number.isInteger(v)) : [];
    } catch {
        return [];
    }
}

const isReportModule = (module: string): module is ReportModule => reportModuleSchema.safeParse(module).success;

function assertCan(user: AuthUser, module: ReportModule, action: AccessAction): void {
    const permissionModule = REPORT_QUERIES[module].permissionModule;
    if (!canDo(user, permissionModule, action)) throw HttpError.forbidden(permissionDeniedMessage(permissionModule, action));
}

const notFound = () => HttpError.notFound('Report not found');
const stale = () => new HttpError('This report was changed since you opened it. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
const nameTaken = (name: string) =>
    new HttpError(`You already have a report named "${name}". Choose another name.`, StatusCodes.CONFLICT, {
        code: 'DUPLICATE_RECORD',
        errors: [{ path: ['name'], message: 'This name is already used.' }],
    });

/** Keys a definition names that the module doesn't offer (pure; for saving, which must name fields that exist). */
export function unknownDefinitionKeys(definition: ReportDefinition, catalog: ReportCatalog): string[] {
    const groups = new Set(catalog.groupBy.map((g) => g.key));
    const measures = new Set(catalog.measures.map((m) => m.key));
    if (definition.kind === 'table') {
        const columns = new Set(catalog.columns.map((c) => c.key));
        return [
            ...[...definition.columns, ...(definition.sortBy ? [definition.sortBy] : [])].filter((k) => !columns.has(k)),
            ...(definition.chartBy && !groups.has(definition.chartBy.fieldKey) ? [definition.chartBy.fieldKey] : []),
            ...(definition.chartMeasure && !measures.has(definition.chartMeasure.fieldKey) ? [definition.chartMeasure.fieldKey] : []),
        ];
    }
    return [...definition.groups.map((g) => g.fieldKey).filter((k) => !groups.has(k)), ...definition.measures.map((m) => m.fieldKey).filter((k) => !measures.has(k))];
}

/** The columns of a table definition the module still has, in its order (unknown ones skipped). */
function tableColumns(definition: TableDefinition, catalog: ExportColumn[]): ExportColumn[] {
    const byKey = new Map(catalog.map((c) => [c.key, c]));
    return definition.columns.flatMap((key) => byKey.get(key) ?? []);
}

/** Whether the user's role can view a module's records. */
const viewer = (user: AuthUser) => (module: ReportModule) => canDo(user, REPORT_QUERIES[module].permissionModule, 'list');

/** The modules whose records link to a module's, for the user: those their role can view. */
const childrenOf = (configs: FormConfigsPayload, module: ReportModule, user: AuthUser): ReportChild[] => reportChildren(configs, module, viewer(user));

/**
 * How one run of a definition reads other modules' records: the paths of related modules it names that the user can
 * follow, the definition's totals of child records they can work out, and what the list engine needs of both.
 */
interface ReportRun {
    links: ReportPath[];
    totals: ReportTotal[];
    scope: ReportScope;
}

/** What the module offers this run: its catalog with the related modules' fields and the definition's totals. */
const runCatalog = (configs: FormConfigsPayload, module: ReportModule, run: Pick<ReportRun, 'links' | 'totals'>): ReportCatalog => reportCatalog(configs, module, run.links, { totals: run.totals });

/** Every column a table report of this run can show: the module's and its related modules', then the definition's totals. */
const runColumns = (configs: FormConfigsPayload, module: ReportModule, run: Pick<ReportRun, 'links' | 'totals'>): ExportColumn[] => [
    ...exportColumnCatalog(configs, module),
    ...run.links.flatMap((path) => exportColumnCatalog(configs, path.module).map((c) => relatedColumn(path, c))),
    ...run.totals.map(totalColumn),
];

const noDrill = () => HttpError.badRequest('The records of this part of the chart can’t be listed: its grouping is no longer on the form.');

async function reportRun(
    module: ReportModule,
    definition: ReportDefinition,
    configs: FormConfigsPayload,
    user: AuthUser,
    drill: readonly DrillInput[] = [],
    narrow: readonly ConditionRule[] = [],
): Promise<ReportRun> {
    const used = pathsUsed(definition);
    const shown = pathsShown(definition);
    // The rows behind a chart's mark are the rows the chart counted: one per record of the mark's own path too.
    for (const mark of drill) {
        for (const path of pathAndAncestors(splitRelatedKey(mark.fieldKey)?.link ?? '').filter(Boolean)) {
            used.add(path);
            shown.add(path);
        }
    }
    const links = resolvePaths(configs, module, used, viewer(user));
    const totals = reportTotals(configs, definition.childTotals, childrenOf(configs, module, user));
    // One read of another module serves every path that ends at it (an opportunity's Organization and its contact's)
    // and every total of its records.
    const sources = new Map<ReportModule, Promise<RelatedSource>>();
    const sourceOf = (other: ReportModule) => sources.get(other) ?? sources.set(other, REPORT_QUERIES[other].relatedSource(user)).get(other)!;
    const [related, childTotals] = await Promise.all([
        Promise.all(links.map(async (path) => asRelatedLink(path, await sourceOf(path.module)))),
        Promise.all(totals.map(async (total) => asChildTotal(total, module, await sourceOf(total.child.module)))),
    ]);
    const scope: ReportScope = {
        conditions: definition.conditions,
        ...(narrow.length ? { narrow } : {}),
        links: related,
        shown: links.filter((path) => shown.has(path.key)).map((path) => path.key),
        totals: childTotals,
    };
    if (drill.length === 0) return { links, totals, scope };
    const marks = drillMarks(drill, runCatalog(configs, module, { links, totals }));
    if (!marks) throw noDrill();
    return { links, totals, scope: { ...scope, drill: marks } };
}

/** The rows with what `columns` read besides the record itself: the linked records the user may view, and the totals of child records. */
async function withOtherRecords<Row>(rows: Row[], columns: readonly ExportColumn[], module: ReportModule, run: ReportRun, user: AuthUser): Promise<Row[]> {
    const linked = await attachLinkedRecords(rows, columns, (other, ids) => REPORT_QUERIES[other].fullRows({ ids }, user));
    return attachChildTotals(linked, columns, (ids, wanted) =>
        REPORT_QUERIES[module].childTotalValues({ ids, totals: (run.scope.totals ?? []).filter((total) => wanted.has(total.id)) }, user),
    );
}

/** A prepared export whose rows carry what `columns` read besides the record itself. */
const withOtherRows = (prepared: PreparedListExport, columns: readonly ExportColumn[], module: ReportModule, run: ReportRun, user: AuthUser): PreparedListExport => ({
    ...prepared,
    rowsFor: async (ids) => withOtherRecords(await prepared.rowsFor(ids), columns, module, run, user),
});

/** A grouping's form field and its key on that field's module: the linked module's for a related grouping. */
function groupField(configs: FormConfigsPayload, module: ReportModule, links: readonly ReportPath[], fieldKey: string) {
    const rel = splitRelatedKey(fieldKey);
    if (!rel) return { field: fieldOf(configs, module, fieldKey), fieldKey };
    const link = links.find((l) => l.key === rel.link);
    return { field: link ? fieldOf(configs, link.module, rel.key) : undefined, fieldKey: rel.key };
}

function sortOf(definition: TableDefinition, catalog: ExportColumn[], module: ReportModule): { sortBy?: string; sortOrder: 'asc' | 'desc' } {
    const column = definition.sortBy ? catalog.find((c) => c.key === definition.sortBy) : undefined;
    const sortBy = column ? sortKeyOf(column, module) : null;
    return { ...(sortBy ? { sortBy } : {}), sortOrder: definition.sortOrder };
}

async function runSummary(module: ReportModule, definition: SummaryDefinition, configs: FormConfigsPayload, user: AuthUser, narrow: readonly ConditionRule[] = []): Promise<SummaryReportResult> {
    const run = await reportRun(module, definition, configs, user, [], narrow);
    const { links, scope } = run;
    const { groups, measures } = summaryColumns(definition, runCatalog(configs, module, run));
    const queries = REPORT_QUERIES[module];
    const [result, firstLevel, ctx] = await Promise.all([
        queries.aggregate({ ...scope, groups, measures, maxRows: MAX_SUMMARY_ROWS }, user),
        // Averages, lowest and highest don't add up from the rows, so the first level's totals are a query of their own.
        groups.length > 1 ? queries.aggregate({ ...scope, groups: groups.slice(0, 1), measures, maxRows: MAX_SUMMARY_ROWS }, user) : null,
        loadCellContext(configs),
    ]);
    const own = groups.map((g) => groupField(configs, module, links, g.fieldKey));
    const fields = own.map((o) => o.field);
    const labelers = groups.map((g, i) => groupLabeler({ ...g, fieldKey: own[i].fieldKey }, fields[i], ctx));
    return {
        kind: 'summary',
        groups,
        measures,
        rows: orderSummaryRows(result, groups, fields, labelers, configs),
        subtotals: firstLevel ? orderSummaryRows(firstLevel, groups.slice(0, 1), fields.slice(0, 1), labelers.slice(0, 1), configs) : [],
        total: result.total,
        truncated: result.truncated || Boolean(firstLevel?.truncated),
    };
}

const NUMERIC_TYPES = new Set(['number', 'amount', 'percentage']);

/** What a PDF section needs besides the report: the field setup, labels, company formats, who reads it. */
export interface ReportPdfKit {
    configs: FormConfigsPayload;
    ctx: Awaited<ReturnType<typeof loadCellContext>>;
    formats: DisplayFormats;
    user: AuthUser;
}

export async function reportPdfKit(user: AuthUser, configs?: FormConfigsPayload): Promise<ReportPdfKit> {
    const cfg = configs ?? (await formConfigService.getAllConfigs(true));
    const [ctx, formats] = await Promise.all([loadCellContext(cfg), companyFormatsService.load()]);
    return { configs: cfg, ctx, formats, user };
}

/** The title block of a report PDF: the module and kind, who it was made for and when. */
export function reportPdfSubtitle(kit: ReportPdfKit, what: string): string[] {
    const name = kit.ctx.userNames.get(kit.user.username.toLowerCase()) ?? kit.user.username;
    return [what, `Made for ${name} on ${formatDateTime(new Date(), ENV.BUSINESS_TIMEZONE, kit.formats)}. Only records ${name} can see are included.`];
}

/** A summary's chart for the PDF, in the type its data lets it draw (bars, or the one figure, when the chosen type doesn't fit). */
function pdfChart(summary: SummaryReportResult, chart: ReportChart, display: (value: number, money: boolean) => string, count: (value: number) => string): ReportPdfChart {
    const { groups, measures } = summary;
    const measure = measures[0];
    const what = measure ? measure.label : 'Records';
    const shown = (value: number) => (measure ? display(value, measure.money) : count(value));
    const type = chartDrawn(chart, { groups: groups.length, fn: measure?.fn ?? null });
    if (type === 'number') {
        const value = measure ? summary.total.values[0] : summary.total.count;
        return { type, title: what, points: [{ label: what, value: value ?? 0, display: value === null ? '–' : shown(value) }] };
    }
    const first = groups.length > 1 ? summary.subtotals : summary.rows;
    const valueOf = (row: SummaryRow) => (measure ? (row.values[0] ?? 0) : row.count);
    const stack =
        type === 'stacked'
            ? stackedSeries(
                  summary.rows.map((row) => ({ first: row.keys[0].value, second: row.keys[1].value, label: row.keys[1].label, value: valueOf(row) })),
                  first.map((row) => row.keys[0].value),
              )
            : null;
    return {
        type,
        title: `${what} by ${groups[0].label}${stack ? ` and ${groups[1].label}` : ''}`,
        points: first.map((row) => ({ label: row.keys[0]?.label ?? '', value: valueOf(row), display: shown(valueOf(row)) })),
        series: stack ? { labels: stack.series.map((s) => s.label), values: stack.values, other: stack.series.at(-1)?.key === OTHER_SERIES_KEY } : null,
    };
}

/**
 * One report as a PDF section (CRM-336), showing what the report's view shows (RPT-07) unless `chart` / `table` say
 * otherwise: its chart in the report's chart type, and its table: a table report's first `maxRows` records (within the
 * role's export limit) with numbers in the company formats, or a summary's rows, subtotals and Total. `rows` / `total`
 * count records for a table report and lines for a summary, as the CSV / Excel export does. `narrow`: as in `run`.
 */
export async function reportPdfSection(
    module: ReportModule,
    definition: ReportDefinition,
    kit: ReportPdfKit,
    opts: { maxRows?: number; chart?: boolean; table?: boolean; narrow?: readonly ConditionRule[] } = {},
): Promise<{ section: ReportPdfSection; rows: number; total: number; limitedBy: 'role' | 'system' | null; summary: SummaryReportResult | null }> {
    const { configs, ctx, formats, user } = kit;
    const maxRows = opts.maxRows ?? MAX_PDF_ROWS;
    const number = (value: number | null, money: boolean) =>
        value === null || !Number.isFinite(value) ? '' : money ? formatCurrency(value, 'INR', formats) : formatNumber(value, 2, formats);
    const count = (value: number) => formatNumber(value, 0, formats);
    const plotted = (opts.chart ?? definition.view !== 'table') ? chartSummary(definition) : null;
    // A report that opens as its chart but has nothing to plot shows its table.
    const table = opts.table ?? (definition.view !== 'chart' || !plotted);

    if (definition.kind === 'table') {
        const charted = plotted ? await runSummary(module, plotted, configs, user, opts.narrow) : null;
        const chart = charted && plotted ? pdfChart(charted, plotted.chart, number, count) : null;
        if (charted && !table) return { section: { chart, columns: [], rows: [] }, rows: charted.total.count, total: charted.total.count, limitedBy: null, summary: null };
        const { columns, prepared } = await tableExport(module, definition, configs, user, 'xlsx', opts.narrow);
        const cut = prepared.ids.length > maxRows;
        const numeric = columns.map((c) => NUMERIC_TYPES.has(columnType(c)));
        const rows: ReportPdfRow[] = [];
        if (table) {
            for await (const batch of cellBatches({ ...prepared, ids: prepared.ids.slice(0, maxRows) }, columns, ctx, formatExportCell)) {
                for (const cells of batch) {
                    rows.push({
                        cells: cells.map((cell, i) => {
                            if (!numeric[i] || cell === '') return cell;
                            const n = Number(cell);
                            return Number.isFinite(n) ? formatNumber(n, columnType(columns[i]) === 'amount' ? 2 : 4, formats) : cell;
                        }),
                    });
                }
            }
        }
        const limitedBy = cut ? 'system' : prepared.limitedBy;
        const note =
            table && rows.length < prepared.total
                ? `Only the first ${count(rows.length)} of ${count(prepared.total)} matching records are here${
                      limitedBy === 'role' && !cut ? ': the role can export at most that many at a time.' : '. Open the report in the CRM for all of them.'
                  }`
                : null;
        return {
            section: { note, chart, columns: table ? columns.map((c, i) => ({ header: c.label, numeric: numeric[i] })) : [], rows },
            rows: rows.length,
            total: prepared.total,
            limitedBy,
            summary: null,
        };
    }

    const summary = await runSummary(module, definition, configs, user, opts.narrow);
    const { groups, measures } = summary;
    const line = (labels: string[], records: number, values: (number | null)[], kind?: ReportPdfRow['kind']): ReportPdfRow => ({
        cells: [...labels, count(records), ...values.map((v, i) => number(v, measures[i].money))],
        ...(kind ? { kind } : {}),
    });
    const rows = [
        ...summaryFileRows(summary).map((row) => line(row.labels, row.count, row.values, row.subtotal ? 'subtotal' : undefined)),
        line(groups.length ? ['Total', ...groups.slice(1).map(() => '')] : [], summary.total.count, summary.total.values, 'total'),
    ];
    return {
        section: {
            note: summary.truncated ? `The report has more groups than fit; only the first ${count(MAX_SUMMARY_ROWS)} are shown. Narrow the filter.` : null,
            chart: plotted ? pdfChart(summary, definition.chart, number, count) : null,
            columns: table ? [...groups.map((g) => ({ header: g.label, numeric: false })), { header: 'Records', numeric: true }, ...measures.map((m) => ({ header: m.label, numeric: true }))] : [],
            rows: table ? rows : [],
        },
        rows: rows.length,
        total: rows.length,
        limitedBy: null,
        summary,
    };
}

/** A report as a file in memory: what an export download or a scheduled email (RPT-04) carries. */
export interface ReportFile {
    data: Buffer;
    fileName: string;
    mimeType: string;
    /** Records (table) or lines (summary) written. */
    rows: number;
    total: number;
    limitedBy: 'role' | 'system' | null;
    /** No record matched (a scheduled email can skip it). */
    empty: boolean;
}

export type ReportFileFormat = (typeof REPORT_FILE_FORMATS)[number];

/** Builds a report's CSV, Excel or PDF file as `user` sees it (their records only, their export limit). `narrow`: as in `run`. */
export async function buildReportFile(module: ReportModule, definition: ReportDefinition, name: string | null, format: ReportFileFormat, user: AuthUser, narrow: readonly ConditionRule[] = []): Promise<ReportFile> {
    const configs = await formConfigService.getAllConfigs(true);
    const stem = name || module;
    if (format === 'pdf') {
        const [kit, logo] = await Promise.all([reportPdfKit(user, configs), companySettingsService.logoDataUri()]);
        const part = await reportPdfSection(module, definition, kit, { narrow });
        const data = await renderReportPdf({
            title: name || `${moduleTitle(module)} report`,
            subtitle: reportPdfSubtitle(kit, `${moduleTitle(module)} · ${definition.kind === 'table' ? 'table' : 'summary'} report`),
            sections: [part.section],
            logoDataUri: logo.dataUri,
        });
        return {
            data,
            fileName: exportFileName(stem, 'pdf'),
            mimeType: 'application/pdf',
            rows: part.rows,
            total: part.total,
            limitedBy: part.limitedBy,
            empty: part.summary ? part.summary.total.count === 0 : part.total === 0,
        };
    }
    const tabular = await reportTabular(module, definition, configs, user, format, stem, narrow);
    const file = await tabularFileBuffer(tabular.file);
    return {
        data: file.data,
        fileName: file.fileName,
        mimeType: file.mimeType,
        rows: file.rows,
        total: tabular.total ?? file.rows,
        limitedBy: tabular.limitedBy,
        empty: tabular.empty,
    };
}

const noColumns = () => HttpError.badRequest('None of the report’s columns are on the form any more. Pick the columns again.');

/** A table report's columns and the records an export file of it writes, their rows carrying the linked records the columns read. */
async function tableExport(module: ReportModule, definition: TableDefinition, configs: FormConfigsPayload, user: AuthUser, format: ExportFileFormat, narrow: readonly ConditionRule[] = []) {
    const run = await reportRun(module, definition, configs, user, [], narrow);
    const catalog = runColumns(configs, module, run);
    const columns = tableColumns(definition, catalog);
    if (columns.length === 0) throw noColumns();
    const prepared = await REPORT_QUERIES[module].prepareExportFile({ ...sortOf(definition, catalog, module), format, allFields: true }, user, run.scope);
    if (!prepared) throw HttpError.badRequest('This module has no form to export.');
    return { columns, prepared: withOtherRows(prepared, columns, module, run, user) };
}

/** A report's CSV / Excel columns and rows: a table report through the list export, a summary's lines and Total. */
async function reportTabular(
    module: ReportModule,
    definition: ReportDefinition,
    configs: FormConfigsPayload,
    user: AuthUser,
    format: ExportFileFormat,
    stem: string,
    narrow: readonly ConditionRule[] = [],
): Promise<{ file: Omit<TabularFile, 'headers'>; total: number | null; limitedBy: 'role' | 'system' | null; truncated: boolean; empty: boolean }> {
    if (definition.kind === 'table') {
        const { columns, prepared } = await tableExport(module, definition, configs, user, format, narrow);
        const { file } = await listExportTabular({ ...prepared, columns, fileStem: stem });
        return { file, total: prepared.total, limitedBy: prepared.limitedBy, truncated: prepared.total > prepared.ids.length, empty: prepared.total === 0 };
    }
    const summary = await runSummary(module, definition, configs, user, narrow);
    // Real numbers in an Excel file; a CSV keeps an amount's two decimals.
    const measure = (value: number | null, money: boolean): TableCell => {
        const text = measureCell(value, money);
        return format === 'xlsx' ? numberCell(text) : text;
    };
    const line = (labels: string[], count: number, values: (number | null)[]): TableCell[] => [...labels, count, ...values.map((v, i) => measure(v, summary.measures[i].money))];
    const cells = [
        ...summaryFileRows(summary).map((row) => line(row.labels, row.count, row.values)),
        line(summary.groups.length ? ['Total', ...summary.groups.slice(1).map(() => '')] : [], summary.total.count, summary.total.values),
    ];
    return {
        file: {
            format,
            stem,
            columns: [...summary.groups.map((g) => excelColumn(g.label, false)), excelColumn('Records', false), ...summary.measures.map((m) => excelColumn(m.label, m.money))],
            batches: (async function* () {
                yield cells;
            })(),
        },
        total: null,
        limitedBy: null,
        truncated: summary.truncated,
        empty: summary.total.count === 0,
    };
}

export const reportService = {
    /**
     * What a module's reports can show (the builder's pickers): its own fields, then those of the related modules at
     * the end of `paths` (tokens, report.paths.ts) the user can follow.
     */
    async catalog(module: ReportModule, paths: readonly string[], user: AuthUser): Promise<ReportCatalog> {
        assertCan(user, module, 'list');
        const configs = await formConfigService.getAllConfigs(true);
        return reportCatalog(configs, module, resolvePaths(configs, module, paths, viewer(user)), { children: childrenOf(configs, module, user) });
    },

    /** Every module's links to other modules the user can view: what the builder's module tree is drawn from. */
    async links(user: AuthUser) {
        return reportLinkGraph(await formConfigService.getAllConfigs(true), viewer(user));
    },

    /**
     * Runs a definition: a page of a table report, or a whole summary report. `narrow` are tests the reader adds on top
     * of the report's own conditions (a dashboard's people and period): only records that pass them all are read.
     */
    async run(body: unknown, user: AuthUser, narrow: readonly ConditionRule[] = []): Promise<ReportResult> {
        const input = reportRunSchema.parse(body);
        assertCan(user, input.module, 'list');
        const configs = await formConfigService.getAllConfigs(true);
        const { definition, module } = input;
        if (definition.kind === 'summary') {
            if (input.drill.length) throw HttpError.badRequest('Only a table report can list the records of a chart’s part.');
            return runSummary(module, definition, configs, user, narrow);
        }

        const run = await reportRun(module, definition, configs, user, input.drill, narrow);
        const catalog = runColumns(configs, module, run);
        const columns = tableColumns(definition, catalog);
        if (columns.length === 0) throw noColumns();
        const [page, ctx] = await Promise.all([
            REPORT_QUERIES[module].fullPage({ ...run.scope, ...sortOf(definition, catalog, module), page: input.page, limit: input.limit }, user),
            loadCellContext(configs),
        ]);
        const records = await withOtherRecords(page.data, columns, module, run, user);
        return {
            kind: 'table',
            columns: columns.map((c) => ({ key: c.key, label: c.label, type: columnType(c) })),
            rows: records.map((record) => {
                const row = (record ?? {}) as Record<string, unknown>;
                return { id: String(row.id ?? ''), cells: columns.map((c) => formatExportCell(c, readColumnValue(row, c, module), ctx)) };
            }),
            total: page.total,
            page: page.page,
            limit: page.limit,
        };
    },

    /**
     * Sends a definition as a CSV or Excel file: a table report's every matching record (at most the role's export
     * limit and the file limit), or a summary report's rows with a Total row. Audited as a list export of the module.
     * `narrow`: as in `run`.
     */
    async export(res: Response, body: unknown, user: AuthUser, narrow: readonly ConditionRule[] = []): Promise<void> {
        const input = reportExportSchema.parse(body);
        const { definition, module, format } = input;
        assertCan(user, module, 'export');
        const queries = REPORT_QUERIES[module];
        const stem = input.name || module;
        const note = (rows: number, total: number, limitedBy: 'role' | 'system' | null, truncated: boolean) =>
            void noteListExport({
                username: user.username,
                module: queries.permissionModule,
                rows,
                total,
                truncated,
                selection: 'view',
                ...(limitedBy ? { limitedBy } : {}),
                format,
                report: input.name ?? null,
            });

        if (format === 'pdf') {
            const pdf = await buildReportFile(module, definition, input.name ?? null, 'pdf', user, narrow);
            res.setHeader(EXPORT_HEADERS.rows, String(pdf.rows));
            res.setHeader(EXPORT_HEADERS.total, String(pdf.total));
            if (pdf.limitedBy) res.setHeader(EXPORT_HEADERS.limitedBy, pdf.limitedBy);
            res.setHeader('Cache-Control', 'no-store');
            res.attachment(pdf.fileName);
            res.type(pdf.mimeType).send(pdf.data);
            note(pdf.rows, pdf.total, pdf.limitedBy, pdf.total > pdf.rows);
            return;
        }

        const tabular = await reportTabular(module, definition, await formConfigService.getAllConfigs(true), user, format, stem, narrow);
        const rows = await sendTabularFile(res, {
            ...tabular.file,
            headers: (written) => ({
                [EXPORT_HEADERS.rows]: String(written),
                [EXPORT_HEADERS.total]: String(tabular.total ?? written),
                ...(tabular.limitedBy ? { [EXPORT_HEADERS.limitedBy]: tabular.limitedBy } : {}),
            }),
        });
        note(rows, tabular.total ?? rows, tabular.limitedBy, tabular.truncated);
    },

    /**
     * What a table report with `columns` writes about each of the records `ids`, by id in lower case: the fields a dashlet
     * adds to rows it has found itself. Only what the user may view is in it. A column the module doesn't have is left out,
     * and so is one of a module of which many records link to one: a report has a row for each of them, and here a record is
     * one row.
     */
    async cells(module: ReportModule, columns: readonly string[], ids: readonly string[], user: AuthUser): Promise<Map<string, ReportCell[]>> {
        if (columns.length === 0 || ids.length === 0) return new Map();
        const configs = await formConfigService.getAllConfigs(true);
        const definition = tableDefinitionSchema.parse({ kind: 'table', columns });
        const run = await reportRun(module, definition, configs, user);
        const many = new Set(run.links.filter((path) => path.many).map((path) => path.key));
        const single = (path: string) => !pathAndAncestors(path).some((token) => many.has(token));
        const shown = tableColumns(definition, runColumns(configs, module, run)).filter((column) => !column.related || single(column.related.link));
        if (shown.length === 0) return new Map();
        const scope = { ...run.scope, shown: run.scope.shown?.filter(single), ids };
        const [page, ctx] = await Promise.all([REPORT_QUERIES[module].fullPage({ ...scope, sortOrder: 'asc', page: 1, limit: ids.length }, user), loadCellContext(configs)]);
        const records = await withOtherRecords(page.data, shown, module, run, user);
        return new Map(
            records.map((record) => {
                const row = (record ?? {}) as Record<string, unknown>;
                return [
                    String(row.id ?? '').toLowerCase(),
                    shown.map((c): ReportCell => ({ key: c.key, label: c.label, type: columnType(c), text: formatExportCell(c, readColumnValue(row, c, module), ctx) })),
                ];
            }),
        );
    },

    /** Refuses a definition that can't run as written, as a save of a report does (a dashlet with a report of its own). */
    async check(module: ReportModule, definition: ReportDefinition, user: AuthUser): Promise<void> {
        assertCan(user, module, 'list');
        await assertKnown(module, definition, user);
    },

    /** The saved reports the user may open: their own and those shared with their role, on modules they can view. */
    async list(user: AuthUser): Promise<ReportDto[]> {
        const [rows, roleId] = await Promise.all([prisma.report.findMany({ orderBy: { name: 'asc' } }), roleIdOf(user)]);
        const visible = rows.filter((row) => mayOpen(row, user, roleId));
        return toDtos(visible, user);
    },

    /** Those of `ids` the user may open (dashboard widgets, RPT-01); the others are left out. */
    async openable(ids: string[], user: AuthUser): Promise<ReportDto[]> {
        if (ids.length === 0) return [];
        const [rows, roleId] = await Promise.all([prisma.report.findMany({ where: { id: { in: [...new Set(ids)] } } }), roleIdOf(user)]);
        return toDtos(
            rows.filter((row) => mayOpen(row, user, roleId)),
            user,
        );
    },

    async get(id: string, user: AuthUser): Promise<ReportDto> {
        const row = await prisma.report.findUnique({ where: { id } });
        if (!row || !mayOpen(row, user, await roleIdOf(user))) throw notFound();
        return (await toDtos([row], user))[0];
    },

    async create(body: unknown, user: AuthUser): Promise<ReportDto> {
        const input = reportCreateSchema.parse(body);
        assertCan(user, input.module, 'list');
        await assertKnown(input.module, input.definition, user);
        await assertRoles(input.sharedRoleIds);
        try {
            const row = await prisma.report.create({
                data: {
                    name: input.name,
                    description: input.description ?? null,
                    module: input.module,
                    definitionJson: JSON.stringify(input.definition),
                    sharedRoleIdsJson: input.sharedRoleIds.length ? JSON.stringify(input.sharedRoleIds) : null,
                    owner: user.username,
                },
            });
            return (await toDtos([row], user))[0];
        } catch (err) {
            if (isUniqueViolation(err)) throw nameTaken(input.name);
            throw err;
        }
    },

    async update(id: string, body: unknown, user: AuthUser): Promise<ReportDto> {
        const input = reportUpdateSchema.parse(body);
        const before = await ownReport(id, user);
        if (before.updatedAt.toISOString() !== new Date(input.updatedAt).toISOString()) throw stale();
        const module = before.module as ReportModule;
        if (input.definition) await assertKnown(module, input.definition, user);
        if (input.sharedRoleIds) await assertRoles(input.sharedRoleIds);
        try {
            const result = await prisma.report.updateMany({
                where: { id, updatedAt: unchangedSince(before.updatedAt) },
                data: {
                    ...(input.name !== undefined ? { name: input.name } : {}),
                    ...(input.description !== undefined ? { description: input.description } : {}),
                    ...(input.definition ? { definitionJson: JSON.stringify(input.definition) } : {}),
                    ...(input.sharedRoleIds ? { sharedRoleIdsJson: input.sharedRoleIds.length ? JSON.stringify(input.sharedRoleIds) : null } : {}),
                    updatedAt: new Date(),
                },
            });
            if (result.count === 0) throw stale();
        } catch (err) {
            if (isUniqueViolation(err)) throw nameTaken(input.name ?? before.name);
            throw err;
        }
        return this.get(id, user);
    },

    async remove(id: string, user: AuthUser): Promise<{ id: string }> {
        await ownReport(id, user);
        await prisma.report.delete({ where: { id } });
        return { id };
    },

    /** The standard reports (RPT-03) on modules the user can view, their date windows ending or starting today. */
    standard(user: AuthUser): StandardReport[] {
        return standardReports(businessToday()).filter((r) => canDo(user, REPORT_QUERIES[r.module].permissionModule, 'list'));
    },

    standardOne(id: string, user: AuthUser): StandardReport {
        const report = this.standard(user).find((r) => r.id === id);
        if (!report) throw notFound();
        return report;
    },

    /** Roles a report can be shared with. */
    async shareRoles(): Promise<{ id: number; name: string }[]> {
        return prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
    },
};

/** The id of the user's role (null when the role no longer exists). */
export async function roleIdOf(user: AuthUser): Promise<number | null> {
    const role = await prisma.role.findUnique({ where: { name: user.role }, select: { id: true } });
    return role?.id ?? null;
}

function mayOpen(row: ReportRow, user: AuthUser, roleId: number | null): boolean {
    if (!isReportModule(row.module) || !canDo(user, REPORT_QUERIES[row.module].permissionModule, 'list')) return false;
    return sameUser(row.owner, user.username) || (roleId !== null && parseRoleIds(row.sharedRoleIdsJson).includes(roleId));
}

/** The user's own report (404 for anyone else's, even one shared with them: they can't change it). */
async function ownReport(id: string, user: AuthUser): Promise<ReportRow> {
    const row = await prisma.report.findUnique({ where: { id } });
    if (!row || !sameUser(row.owner, user.username)) throw notFound();
    return row;
}

const conditionPath = (path: readonly number[]) => path.flatMap((i) => ['conditions', String(i)]);

/**
 * A save names fields that exist, its totals of child records can be worked out, and its condition groups (the
 * report's and each total's) can run as written (each problem with its path in the tree).
 */
async function assertKnown(module: ReportModule, definition: ReportDefinition, user: AuthUser): Promise<void> {
    const configs = await formConfigService.getAllConfigs(true);
    const run = await reportRun(module, definition, configs, user);
    const { scope } = run;
    const lost = definition.childTotals.findIndex((total) => !run.totals.some((t) => t.definition.id === total.id));
    if (lost >= 0) {
        const message = `The total of ${moduleTitle(definition.childTotals[lost].module)} can’t be worked out: its link or its number field is no longer on the form, or your role can’t view those records.`;
        throw new HttpError(message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors: [{ path: ['definition', 'childTotals', String(lost)], message }] });
    }
    const ctx = { today: businessToday(), timeZone: ENV.BUSINESS_TIMEZONE };
    for (const total of scope.totals ?? []) {
        const problems = conditionTreeProblems(total.conditions, total.source.fields, ctx, total.source.labels);
        if (problems.length === 0) continue;
        const index = definition.childTotals.findIndex((t) => t.id === total.id);
        throw new HttpError(`${total.label}: ${problems[0].message}`, StatusCodes.BAD_REQUEST, {
            code: 'VALIDATION_ERROR',
            errors: problems.map((p) => ({ path: ['definition', 'childTotals', String(index), 'conditions', ...conditionPath(p.path)], message: p.message })),
        });
    }
    const bad = unknownDefinitionKeys(definition, runCatalog(configs, module, run));
    if (bad.length) {
        throw new HttpError(`This report can't use these fields any more: ${bad.slice(0, 5).join(', ')}.`, StatusCodes.BAD_REQUEST, {
            code: 'VALIDATION_ERROR',
            errors: [{ path: ['definition'], message: 'Some fields can’t be used here any more. Pick others or remove them.' }],
        });
    }
    const problems = await REPORT_QUERIES[module].conditionProblems(scope, user);
    if (problems.length) {
        throw new HttpError(problems[0].message, StatusCodes.BAD_REQUEST, {
            code: 'VALIDATION_ERROR',
            errors: problems.map((p) => ({ path: ['definition', 'conditions', ...conditionPath(p.path)], message: p.message })),
        });
    }
}

async function assertRoles(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const found = await prisma.role.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw HttpError.badRequest('Some of the roles no longer exist.', [{ path: ['sharedRoleIds'], message: 'Pick the roles again.' }]);
}

async function toDtos(rows: ReportRow[], user: AuthUser): Promise<ReportDto[]> {
    const owners = [...new Set(rows.map((r) => r.owner))];
    const users = owners.length ? await prisma.user.findMany({ where: { username: { in: owners } }, select: { username: true, fullName: true } }) : [];
    const names = new Map(users.map((u) => [u.username.toLowerCase(), u.fullName.trim() || u.username]));
    return rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        module: row.module as ReportModule,
        definition: parseDefinition(row.definitionJson),
        sharedRoleIds: parseRoleIds(row.sharedRoleIdsJson),
        owner: row.owner,
        ownerName: names.get(row.owner.toLowerCase()) ?? row.owner,
        isOwner: sameUser(row.owner, user.username),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    }));
}
