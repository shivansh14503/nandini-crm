import { createWriteStream } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Response } from 'express';
import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { writeXlsx } from '../../utils/xlsxWriter.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import { CSV_BOM, csvLine } from '../audit/auditExport.format.js';
import type { CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import {
    columnWidth,
    exportColumnCatalog,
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
    formModule: CrmModuleKey;
    ids: string[];
    total: number;
    limitedBy: 'role' | 'system' | null;
    selection: 'ids' | 'view';
    options: z.infer<typeof exportFileOptionsSchema>;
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
    module: CrmModuleKey,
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

/** Batches of cells for `ids`, read `BATCH_SIZE` records at a time. */
async function* cellBatches(prepared: PreparedListExport, columns: ExportColumn[], ctx: ExportCellContext): AsyncGenerator<string[][]> {
    for (let i = 0; i < prepared.ids.length; i += BATCH_SIZE) {
        const rows = await prepared.rowsFor(prepared.ids.slice(i, i + BATCH_SIZE));
        yield rows.map((row) => columns.map((column) => formatExportCell(column, readColumnValue((row ?? {}) as Record<string, unknown>, column, prepared.formModule), ctx)));
    }
}

async function writeCsvFile(file: string, columns: ExportColumn[], batches: AsyncIterable<string[][]>): Promise<number> {
    const out = createWriteStream(file, { encoding: 'utf8' });
    const finished = once(out, 'finish');
    let written = 0;
    try {
        out.write(CSV_BOM + csvLine(columns.map((c) => c.label)));
        for await (const batch of batches) {
            written += batch.length;
            if (!out.write(batch.map(csvLine).join(''))) await once(out, 'drain');
        }
        out.end();
        await finished;
        return written;
    } catch (err) {
        out.destroy();
        throw err;
    }
}

/** `leads-2026-12-05.xlsx` (the business day). */
export const exportFileName = (module: string, format: ExportFileFormat, now = new Date()) => `${module}-${zonedDayOf(now, ENV.BUSINESS_TIMEZONE)}.${format}`;

/** Sheet name: at most 31 characters, without `[]:*?/\`. */
const sheetNameOf = (module: string) => (module.charAt(0).toUpperCase() + module.slice(1).replace(/-/g, ' ')).replace(/[[\]:*?/\\]/g, '').slice(0, 31) || 'Export';

/**
 * Writes the file and sends it. Returns what was written (for the audit entry), or throws before anything was sent.
 */
export async function sendListExportFile(res: Response, prepared: PreparedListExport): Promise<{ rows: number; fieldSet: string | null; format: ExportFileFormat }> {
    const { format } = prepared.options;
    const configs = await formConfigService.getAllConfigs(true);
    const [{ columns, fieldSet }, ctx] = await Promise.all([exportColumnsFor(prepared.formModule, prepared.options, configs), loadCellContext(configs)]);
    const dir = await mkdtemp(path.join(tmpdir(), 'crm-export-'));
    const file = path.join(dir, `export.${format}`);
    const cleanup = () => rm(dir, { recursive: true, force: true }).catch((err: Error) => logger.warn({ err: err.message }, 'List export: temporary file not removed'));
    let rows: number;
    try {
        if (format === 'csv') {
            rows = await writeCsvFile(file, columns, cellBatches(prepared, columns, ctx));
        } else {
            const handle = await open(file, 'w');
            try {
                rows = await writeXlsx(
                    handle,
                    sheetNameOf(prepared.formModule),
                    columns.map((c) => ({ header: c.label, width: columnWidth(c) })),
                    cellBatches(prepared, columns, ctx),
                );
            } finally {
                await handle.close();
            }
        }
    } catch (err) {
        await cleanup();
        throw err;
    }
    res.setHeader(EXPORT_HEADERS.rows, String(rows));
    res.setHeader(EXPORT_HEADERS.total, String(prepared.total));
    if (prepared.limitedBy) res.setHeader(EXPORT_HEADERS.limitedBy, prepared.limitedBy);
    res.setHeader('Cache-Control', 'no-store');
    res.type(MIME[format]);
    await new Promise<void>((resolve) => {
        res.download(file, exportFileName(prepared.formModule, format), { headers: { 'Content-Type': MIME[format] } }, (err) => {
            if (err) logger.warn({ err: err.message }, 'List export: sending the file failed');
            resolve();
        });
    });
    await cleanup();
    return { rows, fieldSet, format };
}
