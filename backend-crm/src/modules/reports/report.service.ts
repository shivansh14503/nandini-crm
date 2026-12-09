import type { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { optionalLongText } from '../../validators/common.js';
import { businessToday } from '../../validators/notInPast.js';
import { exportColumnCatalog, formatExportCell, readColumnValue, type ExportColumn } from '../exports/exportColumns.js';
import { cellBatches, EXPORT_FILE_FORMATS, EXPORT_HEADERS, exportFileName, loadCellContext, sendListExportFile, sendTabularFile } from '../exports/listExportFile.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { companySettingsService } from '../company-settings/companySettings.service.js';
import { formatCurrency, formatDateTime, formatNumber } from '../pdf/format.js';
import { ENV } from '../../config/env.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { noteListExport } from '../security-alerts/securityAlert.signals.js';
import { canDo, permissionDeniedMessage, type PermissionAction } from '../shared/accessControl.js';
import { MAX_PAGE_SIZE } from '../../utils/pagination.js';
import { reportCatalog, sortKeyOf, type ReportCatalog } from './report.catalog.js';
import {
    parseDefinition,
    reportDefinitionSchema,
    reportModuleSchema,
    type ReportDefinition,
    type ReportModule,
    type SummaryDefinition,
    type TableDefinition,
} from './report.definition.js';
import { REPORT_QUERIES } from './report.queries.js';
import { MAX_PDF_ROWS, renderReportPdf, type ReportPdfChart, type ReportPdfInput, type ReportPdfRow } from './report.pdf.js';
import { standardReports, type StandardReport } from './report.standard.js';
import {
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

/**
 * Reports (admin plan RPT-02, Jira CRM-314): run a table or summary report on one module, export it, and keep saved
 * reports. Every run goes through the module's list engine, so the reader only ever sees records their role lets them
 * view; running needs View on the module, exporting needs Export (and is audited and capped like a list export).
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
});

export const reportExportSchema = z.object({
    module: reportModuleSchema,
    definition: reportDefinitionSchema,
    format: z.enum([...EXPORT_FILE_FORMATS, 'pdf']).default('xlsx'),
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

function assertCan(user: AuthUser, module: ReportModule, action: PermissionAction): void {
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
    if (definition.kind === 'table') {
        const columns = new Set(catalog.columns.map((c) => c.key));
        return [...definition.columns, ...(definition.sortBy ? [definition.sortBy] : [])].filter((k) => !columns.has(k));
    }
    const groups = new Set(catalog.groupBy.map((g) => g.key));
    const measures = new Set(catalog.measures.map((m) => m.key));
    return [...definition.groups.map((g) => g.fieldKey).filter((k) => !groups.has(k)), ...definition.measures.map((m) => m.fieldKey).filter((k) => !measures.has(k))];
}

/** The columns of a table definition the module still has, in its order (unknown ones skipped). */
function tableColumns(definition: TableDefinition, catalog: ExportColumn[]): ExportColumn[] {
    const byKey = new Map(catalog.map((c) => [c.key, c]));
    return definition.columns.flatMap((key) => byKey.get(key) ?? []);
}

const typeOf = (c: ExportColumn) => c.field?.fieldType ?? (c.record === 'createdAt' || c.record === 'updatedAt' ? 'datetime' : c.record === 'createdBy' || c.record === 'updatedBy' ? 'user' : 'text');

function sortOf(definition: TableDefinition, catalog: ExportColumn[], module: ReportModule): { sortBy?: string; sortOrder: 'asc' | 'desc' } {
    const column = definition.sortBy ? catalog.find((c) => c.key === definition.sortBy) : undefined;
    const sortBy = column ? sortKeyOf(column, module) : null;
    return { ...(sortBy ? { sortBy } : {}), sortOrder: definition.sortOrder };
}

async function runSummary(module: ReportModule, definition: SummaryDefinition, configs: FormConfigsPayload, user: AuthUser): Promise<SummaryReportResult> {
    const { groups, measures } = summaryColumns(definition, reportCatalog(configs, module));
    const queries = REPORT_QUERIES[module];
    const [result, firstLevel, ctx] = await Promise.all([
        queries.aggregate({ criteria: definition.criteria, groups, measures, maxRows: MAX_SUMMARY_ROWS }, user),
        // Averages, lowest and highest don't add up from the rows, so the first level's totals are a query of their own.
        groups.length > 1 ? queries.aggregate({ criteria: definition.criteria, groups: groups.slice(0, 1), measures, maxRows: MAX_SUMMARY_ROWS }, user) : null,
        loadCellContext(configs),
    ]);
    const fields = groups.map((g) => fieldOf(configs, module, g.fieldKey));
    const labelers = groups.map((g, i) => groupLabeler(g, fields[i], ctx));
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

/** "Development Projects" from `development-projects`. */
const moduleTitle = (module: ReportModule) => module.replace(/(^|-)(\w)/g, (_m, dash: string, c: string) => `${dash ? ' ' : ''}${c.toUpperCase()}`);

/**
 * A report as a PDF (CRM-336): a table report's first MAX_PDF_ROWS records (within the role's export limit) with
 * numbers in the company formats, or a summary's rows, subtotals and Total with its chart as bars. `rows` / `total`
 * count records for a table report and lines for a summary, as the CSV / Excel export does.
 */
export async function reportPdf(
    module: ReportModule,
    definition: ReportDefinition,
    name: string | null,
    configs: FormConfigsPayload,
    user: AuthUser,
): Promise<{ file: Buffer; rows: number; total: number; limitedBy: 'role' | 'system' | null }> {
    const [formats, logo, ctx] = await Promise.all([companyFormatsService.load(), companySettingsService.logoDataUri(), loadCellContext(configs)]);
    const by = ctx.userNames.get(user.username.toLowerCase()) ?? user.username;
    const subtitle = [
        `${moduleTitle(module)} · ${definition.kind === 'table' ? 'table' : 'summary'} report`,
        `Made by ${by} on ${formatDateTime(new Date(), ENV.BUSINESS_TIMEZONE, formats)}. Only records ${by} can see are included.`,
    ];
    const number = (value: number | null, money: boolean) =>
        value === null || !Number.isFinite(value) ? '' : money ? formatCurrency(value, 'INR', formats) : formatNumber(value, 2, formats);
    const base: Pick<ReportPdfInput, 'title' | 'subtitle' | 'logoDataUri'> = { title: name || `${moduleTitle(module)} report`, subtitle, logoDataUri: logo.dataUri };

    if (definition.kind === 'table') {
        const catalog = exportColumnCatalog(configs, module);
        const columns = tableColumns(definition, catalog);
        if (columns.length === 0) throw HttpError.badRequest('None of the report’s columns are on the form any more. Pick the columns again.');
        const prepared = await REPORT_QUERIES[module].prepareExportFile({ criteria: definition.criteria, ...sortOf(definition, catalog, module), format: 'xlsx', allFields: true }, user);
        if (!prepared) throw HttpError.badRequest('This module has no form to export.');
        const cut = prepared.ids.length > MAX_PDF_ROWS;
        const numeric = columns.map((c) => NUMERIC_TYPES.has(typeOf(c)));
        const rows: ReportPdfRow[] = [];
        for await (const batch of cellBatches({ ...prepared, ids: prepared.ids.slice(0, MAX_PDF_ROWS) }, columns, ctx)) {
            for (const cells of batch) {
                rows.push({
                    cells: cells.map((cell, i) => {
                        if (!numeric[i] || cell === '') return cell;
                        const n = Number(cell);
                        return Number.isFinite(n) ? formatNumber(n, typeOf(columns[i]) === 'amount' ? 2 : 4, formats) : cell;
                    }),
                });
            }
        }
        const limitedBy = cut ? 'system' : prepared.limitedBy;
        const note =
            rows.length < prepared.total
                ? `Only the first ${formatNumber(rows.length, 0, formats)} of ${formatNumber(prepared.total, 0, formats)} matching records are in this PDF${
                      limitedBy === 'role' && !cut ? ': your role can export at most that many at a time.' : '. Export to Excel for all of them, or narrow the filter.'
                  }`
                : null;
        const file = await renderReportPdf({ ...base, note, columns: columns.map((c, i) => ({ header: c.label, numeric: numeric[i] })), rows });
        return { file, rows: rows.length, total: prepared.total, limitedBy };
    }

    const summary = await runSummary(module, definition, configs, user);
    const { groups, measures } = summary;
    const line = (labels: string[], count: number, values: (number | null)[], kind?: ReportPdfRow['kind']): ReportPdfRow => ({
        cells: [...labels, formatNumber(count, 0, formats), ...values.map((v, i) => number(v, measures[i].money))],
        ...(kind ? { kind } : {}),
    });
    const rows = [
        ...summaryFileRows(summary).map((row) => line(row.labels, row.count, row.values, row.subtotal ? 'subtotal' : undefined)),
        line(groups.length ? ['Total', ...groups.slice(1).map(() => '')] : [], summary.total.count, summary.total.values, 'total'),
    ];
    const measure = measures[0];
    const chart: ReportPdfChart | null =
        definition.chart !== 'none' && groups.length > 0
            ? {
                  title: `${measure ? measure.label : 'Records'} by ${groups[0].label}`,
                  bars: (groups.length > 1 ? summary.subtotals : summary.rows).map((row) => {
                      const value = measure ? (row.values[0] ?? 0) : row.count;
                      return { label: row.keys[0]?.label ?? '', value, display: measure ? number(value, measure.money) : formatNumber(value, 0, formats) };
                  }),
              }
            : null;
    const file = await renderReportPdf({
        ...base,
        note: summary.truncated ? `The report has more groups than fit; only the first ${formatNumber(MAX_SUMMARY_ROWS, 0, formats)} are shown. Narrow the filter.` : null,
        chart,
        columns: [...groups.map((g) => ({ header: g.label, numeric: false })), { header: 'Records', numeric: true }, ...measures.map((m) => ({ header: m.label, numeric: true }))],
        rows,
    });
    return { file, rows: rows.length, total: rows.length, limitedBy: null };
}

export const reportService = {
    /** What a module's reports can show (the builder's pickers). */
    async catalog(module: ReportModule, user: AuthUser): Promise<ReportCatalog> {
        assertCan(user, module, 'view');
        return reportCatalog(await formConfigService.getAllConfigs(true), module);
    },

    /** Runs a definition: a page of a table report, or a whole summary report. */
    async run(body: unknown, user: AuthUser): Promise<ReportResult> {
        const input = reportRunSchema.parse(body);
        assertCan(user, input.module, 'view');
        const configs = await formConfigService.getAllConfigs(true);
        const { definition, module } = input;
        if (definition.kind === 'summary') return runSummary(module, definition, configs, user);

        const catalog = exportColumnCatalog(configs, module);
        const columns = tableColumns(definition, catalog);
        if (columns.length === 0) throw HttpError.badRequest('None of the report’s columns are on the form any more. Pick the columns again.');
        const [page, ctx] = await Promise.all([
            REPORT_QUERIES[module].fullPage({ criteria: definition.criteria, ...sortOf(definition, catalog, module), page: input.page, limit: input.limit }, user),
            loadCellContext(configs),
        ]);
        return {
            kind: 'table',
            columns: columns.map((c) => ({ key: c.key, label: c.label, type: typeOf(c) })),
            rows: page.data.map((record) => {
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
     */
    async export(res: Response, body: unknown, user: AuthUser): Promise<void> {
        const input = reportExportSchema.parse(body);
        const { definition, module, format } = input;
        assertCan(user, module, 'export');
        const queries = REPORT_QUERIES[module];
        const stem = input.name || module;
        const configs = await formConfigService.getAllConfigs(true);

        if (format === 'pdf') {
            const pdf = await reportPdf(module, definition, input.name ?? null, configs, user);
            res.setHeader(EXPORT_HEADERS.rows, String(pdf.rows));
            res.setHeader(EXPORT_HEADERS.total, String(pdf.total));
            if (pdf.limitedBy) res.setHeader(EXPORT_HEADERS.limitedBy, pdf.limitedBy);
            res.setHeader('Cache-Control', 'no-store');
            res.attachment(exportFileName(stem, 'pdf'));
            res.type('application/pdf').send(pdf.file);
            void noteListExport({
                username: user.username,
                module: queries.permissionModule,
                rows: pdf.rows,
                total: pdf.total,
                truncated: pdf.total > pdf.rows,
                selection: 'view',
                ...(pdf.limitedBy ? { limitedBy: pdf.limitedBy } : {}),
                format,
                report: input.name ?? null,
            });
            return;
        }

        if (definition.kind === 'table') {
            const columns = tableColumns(definition, exportColumnCatalog(configs, module));
            if (columns.length === 0) throw HttpError.badRequest('None of the report’s columns are on the form any more. Pick the columns again.');
            const prepared = await queries.prepareExportFile(
                { criteria: definition.criteria, ...sortOf(definition, exportColumnCatalog(configs, module), module), format, allFields: true },
                user,
            );
            if (!prepared) throw HttpError.badRequest('This module has no form to export.');
            const sent = await sendListExportFile(res, { ...prepared, columnKeys: columns.map((c) => c.key), fileStem: stem });
            void noteListExport({
                username: user.username,
                module: queries.permissionModule,
                rows: sent.rows,
                total: prepared.total,
                truncated: prepared.total > sent.rows,
                selection: 'view',
                limitedBy: prepared.limitedBy,
                format,
                report: input.name ?? null,
            });
            return;
        }

        const summary = await runSummary(module, definition, configs, user);
        const headers = [...summary.groups.map((g) => g.label), 'Records', ...summary.measures.map((m) => m.label)];
        const line = (labels: string[], count: number, values: (number | null)[]) => [
            ...labels,
            String(count),
            ...values.map((v, i) => measureCell(v, summary.measures[i].money)),
        ];
        const cells = [
            ...summaryFileRows(summary).map((row) => line(row.labels, row.count, row.values)),
            line(summary.groups.length ? ['Total', ...summary.groups.slice(1).map(() => '')] : [], summary.total.count, summary.total.values),
        ];
        const rows = await sendTabularFile(res, {
            format,
            stem,
            columns: headers.map((header) => ({ header, width: Math.min(40, Math.max(12, header.length + 4)) })),
            batches: (async function* () {
                yield cells;
            })(),
            headers: (written) => ({ [EXPORT_HEADERS.rows]: String(written), [EXPORT_HEADERS.total]: String(written) }),
        });
        void noteListExport({
            username: user.username,
            module: queries.permissionModule,
            rows,
            total: rows,
            truncated: summary.truncated,
            selection: 'view',
            format,
            report: input.name ?? null,
        });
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
        assertCan(user, input.module, 'view');
        await assertKnown(input.module, input.definition);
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
        if (input.definition) await assertKnown(module, input.definition);
        if (input.sharedRoleIds) await assertRoles(input.sharedRoleIds);
        try {
            const result = await prisma.report.updateMany({
                where: { id, updatedAt: before.updatedAt },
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
        return standardReports(businessToday()).filter((r) => canDo(user, REPORT_QUERIES[r.module].permissionModule, 'view'));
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
    if (!isReportModule(row.module) || !canDo(user, REPORT_QUERIES[row.module].permissionModule, 'view')) return false;
    return sameUser(row.owner, user.username) || (roleId !== null && parseRoleIds(row.sharedRoleIdsJson).includes(roleId));
}

/** The user's own report (404 for anyone else's, even one shared with them: they can't change it). */
async function ownReport(id: string, user: AuthUser): Promise<ReportRow> {
    const row = await prisma.report.findUnique({ where: { id } });
    if (!row || !sameUser(row.owner, user.username)) throw notFound();
    return row;
}

async function assertKnown(module: ReportModule, definition: ReportDefinition): Promise<void> {
    const bad = unknownDefinitionKeys(definition, reportCatalog(await formConfigService.getAllConfigs(true), module));
    if (bad.length) {
        throw new HttpError(`These fields are not on the form: ${bad.slice(0, 5).join(', ')}.`, StatusCodes.BAD_REQUEST, {
            code: 'VALIDATION_ERROR',
            errors: [{ path: ['definition'], message: 'Some fields are no longer on the form. Pick them again.' }],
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
