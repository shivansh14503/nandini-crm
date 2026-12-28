import { createWriteStream } from 'node:fs';
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Response } from 'express';
import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { writeXlsx, type TableCell, type XlsxColumn } from '../../utils/xlsxWriter.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import { CSV_BOM, csvLine } from '../audit/auditExport.format.js';
import type { FormModuleKey } from '../form-configs/virtualForms.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import {
    exportColumnCatalog,
    exportExcelCell,
    exportExcelColumn,
    formatExportCell,
    optionLabelsOf,
    readColumnValue,
    resolveExportColumns,
    type ExportCellContext,
    type ExportColumn,
} from './exportColumns.js';
import { exportFieldSetsService, parseFieldKeys } from './exportFieldSets.service.js';

/**
 * Server-built list export files (DAT-05 PR B, Jira CRM-262): `POST /api/<module>/export/file` writes the list's
 * matching (or selected) records as CSV or Excel, with the columns of the module's Form Builder fields, picked by an
 * export field set. Rows are read and written in batches, so a large list never sits in memory as a whole; the file is
 * written to a temporary folder, sent, then removed. The row cap is the role's export limit and MAX_FILE_EXPORT_ROWS.
 *
 * What the browser reads from the answer's headers: `X-Export-Rows` (rows written), `X-Export-Total` (records that
 * matched) and `X-Export-Limited-By` (`role` / `system`, when the export was cut short).
 */

export const EXPORT_FILE_FORMATS = ['csv', 'xlsx'] as const;
export type ExportFileFormat = (typeof EXPORT_FILE_FORMATS)[number];

/** Most rows one server-built file holds (the browser-built CSV stopped at MAX_EXPORT_ROWS, 10,000). */
export const MAX_FILE_EXPORT_ROWS = 100_000;
/** Records read per batch. */
const BATCH_SIZE = 500;

export const EXPORT_HEADERS = { rows: 'X-Export-Rows', total: 'X-Export-Total', limitedBy: 'X-Export-Limited-By' } as const;

/** The file options on top of the list's export body. */
export const exportFileOptionsSchema = z.object({
    format: z.enum(EXPORT_FILE_FORMATS).default('csv'),
    /** An export field set of the module; absent / null = the module's default set, else every column. */
    fieldSetId: z.string().trim().min(1).max(50).nullish(),
    /** Every column even when the module has a default set. */
    allFields: z.boolean().optional(),
});

const MIME: Record<ExportFileFormat, string> = {
    csv: 'text/csv; charset=utf-8',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** What the list engine hands over for one export file. */
export interface PreparedListExport {
    formModule: FormModuleKey;
    ids: string[];
    total: number;
    limitedBy: 'role' | 'system' | null;
    selection: 'ids' | 'view';
    options: z.infer<typeof exportFileOptionsSchema>;
    /** These columns in this order (a table report's, RPT-02) instead of a field set. */
    columns?: readonly ExportColumn[];
    /** File name before the day (default: the module key), e.g. a report's name. */
    fileStem?: string;
    /** Full list rows for a batch of ids, in that order. */
    rowsFor(ids: string[]): Promise<unknown[]>;
}

/** Usernames → display names, country codes → names, option labels. */
export async function loadCellContext(configs: FormConfigsPayload): Promise<ExportCellContext> {
    const [users, countries] = await Promise.all([
        prisma.user.findMany({ select: { username: true, fullName: true } }),
        prisma.country.findMany({ select: { iso2Code: true, countryName: true } }),
    ]);
    return {
        optionLabels: optionLabelsOf(configs),
        userNames: new Map(users.filter((u) => u.fullName.trim()).map((u) => [u.username.toLowerCase(), u.fullName.trim()])),
        countryNames: new Map(countries.map((c) => [c.iso2Code.toUpperCase(), c.countryName])),
        timeZone: ENV.BUSINESS_TIMEZONE,
    };
}

/** The columns and the field set name (null: every column) an export uses. */
export async function exportColumnsFor(
    module: FormModuleKey,
    options: Pick<PreparedListExport['options'], 'fieldSetId' | 'allFields'>,
    configs: FormConfigsPayload,
): Promise<{ columns: ExportColumn[]; fieldSet: string | null }> {
    const catalog = exportColumnCatalog(configs, module);
    if (options.allFields) return { columns: catalog, fieldSet: null };
    const set = options.fieldSetId ? await exportFieldSetsService.find(options.fieldSetId, module) : ((await exportFieldSetsService.list(module)).find((s) => s.isDefault) ?? null);
    if (!set) return { columns: catalog, fieldSet: null };
    const keys = 'fieldKeys' in set ? set.fieldKeys : parseFieldKeys(set.fieldKeysJson);
    return { columns: resolveExportColumns(catalog, keys), fieldSet: set.name };
}

/** Batches of cells for `ids`, made by `cellOf` and read `BATCH_SIZE` records at a time (also a report's PDF, CRM-336). */
export async function* cellBatches<Cell extends TableCell>(
    prepared: PreparedListExport,
    columns: ExportColumn[],
    ctx: ExportCellContext,
    cellOf: (column: ExportColumn, value: unknown, ctx: ExportCellContext) => Cell,
): AsyncGenerator<Cell[][]> {
    for (let i = 0; i < prepared.ids.length; i += BATCH_SIZE) {
        const rows = await prepared.rowsFor(prepared.ids.slice(i, i + BATCH_SIZE));
        yield rows.map((row) => columns.map((column) => cellOf(column, readColumnValue((row ?? {}) as Record<string, unknown>, column, prepared.formModule), ctx)));
    }
}

async function writeCsvFile(file: string, headers: readonly string[], batches: AsyncIterable<TableCell[][]>): Promise<number> {
    const out = createWriteStream(file, { encoding: 'utf8' });
    const finished = once(out, 'finish');
    let written = 0;
    try {
        out.write(CSV_BOM + csvLine(headers));
        for await (const batch of batches) {
            written += batch.length;
            if (!out.write(batch.map((cells) => csvLine(cells.map(String))).join(''))) await once(out, 'drain');
        }
        out.end();
        await finished;
        return written;
    } catch (err) {
        out.destroy();
        throw err;
    }
}

/** `leads-2026-12-05.xlsx` (the business day). A stem other than a module key loses the characters a file name can't hold. */
export const exportFileName = (stem: string, format: ExportFileFormat | 'pdf', now = new Date()) =>
    `${stem.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'export'}-${zonedDayOf(now, ENV.BUSINESS_TIMEZONE)}.${format}`;

/** Sheet name: at most 31 characters, without `[]:*?/\`. */
const sheetNameOf = (stem: string) => (stem.charAt(0).toUpperCase() + stem.slice(1).replace(/-/g, ' ')).replace(/[[\]:*?/\\]/g, '').slice(0, 31) || 'Export';

/** A file to send: its header row and its rows in batches. */
export interface TabularFile {
    format: ExportFileFormat;
    /** File name before the day; also the sheet name. */
    stem: string;
    columns: XlsxColumn[];
    batches: AsyncIterable<TableCell[][]>;
    /** Answer headers (`X-Export-*`) set once the file is written: gets the rows written. */
    headers?: (rows: number) => Record<string, string>;
}

/** The answer headers of an export of `total` records, cut short by `limitedBy`. */
export const exportHeaders =
    ({ total, limitedBy }: { total: number | null; limitedBy: 'role' | 'system' | null }): NonNullable<TabularFile['headers']> =>
    (written) => ({
        [EXPORT_HEADERS.rows]: String(written),
        [EXPORT_HEADERS.total]: String(total ?? written),
        ...(limitedBy ? { [EXPORT_HEADERS.limitedBy]: limitedBy } : {}),
    });

/** Writes `file.batches` to `target` as CSV or Excel. Returns the rows written. */
async function writeTabular(target: string, file: Pick<TabularFile, 'format' | 'stem' | 'columns' | 'batches'>): Promise<number> {
    if (file.format === 'csv') return writeCsvFile(target, file.columns.map((c) => c.header), file.batches);
    const handle = await open(target, 'w');
    try {
        return await writeXlsx(handle, sheetNameOf(file.stem), file.columns, file.batches);
    } finally {
        await handle.close();
    }
}

/** Runs `use` with a fresh temporary folder, removed afterwards. */
async function inTempDir<T>(use: (dir: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(path.join(tmpdir(), 'crm-export-'));
    try {
        return await use(dir);
    } finally {
        await rm(dir, { recursive: true, force: true }).catch((err: Error) => logger.warn({ err: err.message }, 'Export: temporary file not removed'));
    }
}

/**
 * Writes `file.batches` to a temporary CSV or Excel file and sends it as a download. Returns the rows written, or throws
 * before anything was sent.
 */
export async function sendTabularFile(res: Response, file: TabularFile): Promise<number> {
    return inTempDir(async (dir) => {
        const target = path.join(dir, `export.${file.format}`);
        const rows = await writeTabular(target, file);
        for (const [name, value] of Object.entries(file.headers?.(rows) ?? {})) res.setHeader(name, value);
        res.setHeader('Cache-Control', 'no-store');
        res.type(MIME[file.format]);
        await new Promise<void>((resolve) => {
            res.download(target, exportFileName(file.stem, file.format), { headers: { 'Content-Type': MIME[file.format] } }, (err) => {
                if (err) logger.warn({ err: err.message }, 'Export: sending the file failed');
                resolve();
            });
        });
        return rows;
    });
}

/** The CSV or Excel file in memory (an emailed report, RPT-04): its bytes, name, type and the rows written. */
export async function tabularFileBuffer(file: Omit<TabularFile, 'headers'>): Promise<{ data: Buffer; fileName: string; mimeType: string; rows: number }> {
    return inTempDir(async (dir) => {
        const target = path.join(dir, `export.${file.format}`);
        const rows = await writeTabular(target, file);
        return { data: await readFile(target), fileName: exportFileName(file.stem, file.format), mimeType: MIME[file.format], rows };
    });
}

/** A list export's columns and cell batches (the report's `columns`, else the field set). */
export async function listExportTabular(prepared: PreparedListExport): Promise<{ file: Omit<TabularFile, 'headers'>; fieldSet: string | null }> {
    const configs = await formConfigService.getAllConfigs(true);
    const pickColumns = prepared.columns ? Promise.resolve({ columns: [...prepared.columns], fieldSet: null }) : exportColumnsFor(prepared.formModule, prepared.options, configs);
    const [{ columns, fieldSet }, ctx] = await Promise.all([pickColumns, loadCellContext(configs)]);
    return {
        file: {
            format: prepared.options.format,
            stem: prepared.fileStem ?? prepared.formModule,
            columns: columns.map(exportExcelColumn),
            batches: cellBatches<TableCell>(prepared, columns, ctx, prepared.options.format === 'xlsx' ? exportExcelCell : formatExportCell),
        },
        fieldSet,
    };
}

/**
 * Writes the file and sends it. Returns what was written (for the audit entry), or throws before anything was sent.
 */
export async function sendListExportFile(res: Response, prepared: PreparedListExport): Promise<{ rows: number; fieldSet: string | null; format: ExportFileFormat }> {
    const { file, fieldSet } = await listExportTabular(prepared);
    const rows = await sendTabularFile(res, {
        ...file,
        headers: exportHeaders(prepared),
    });
    return { rows, fieldSet, format: file.format };
}
