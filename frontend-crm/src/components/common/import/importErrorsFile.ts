import type { Workbook } from 'exceljs';
import { MODULE_NOUNS, targetFieldLabel } from '@/lib/duplicates/catalog';
import type { ImportSkippedRow } from '@/services/import.service';
import type { TrackedImport } from '@/services/importTracker';
import type { DuplicateMatch } from '@/types/duplicates.types';

/**
 * Header of the reasons column in the downloaded error file. A file re-uploaded with this as its last column has it
 * dropped on read (`parseFile`), so the rows can be fixed and imported again from the same file.
 */
export const IMPORT_ERRORS_HEADER = 'Errors';

/**
 * Header of the matches column of the "Skipped" sheet (rows skipped as possible duplicates). Dropped on read like
 * `IMPORT_ERRORS_HEADER`, so the sheet can be imported again with "Create it anyway".
 */
export const IMPORT_DUPLICATES_HEADER = 'Possible duplicates';

/** Last columns `parseFile` drops from a re-uploaded download. */
export const IMPORT_REASON_HEADERS: readonly string[] = [IMPORT_ERRORS_HEADER, IMPORT_DUPLICATES_HEADER];

/** Rows the import didn't create: the server's failures plus the rows the preview skipped, in file order. */
export function importProblemRows(item: TrackedImport): { rowNumber: number; errors: string[] }[] {
    const failed = item.result?.failed ?? [];
    return [...failed, ...item.skipped].sort((a, b) => a.rowNumber - b.rowNumber);
}

/** Rows the server skipped because they look like existing records (duplicate rules set to Warn), in file order. */
export function importDuplicateRows(item: TrackedImport): ImportSkippedRow[] {
    return [...(item.result?.skipped ?? [])].sort((a, b) => a.rowNumber - b.rowNumber);
}

/**
 * One match as a sentence, e.g. "Mobile +919811234567 is already on contact CON-12 · Ravi Kumar (Acme), in Office
 * phone". A record the user can't open is never described: "… is already on a record you can't open".
 */
export function importDuplicateMatchText(match: DuplicateMatch): string {
    const what = `${match.fieldLabel} ${match.value}`;
    const verb = match.matchKind === 'fuzzy' ? 'is similar to' : 'is already on';
    if (!match.visible || !match.name) return `${what} ${verb} a record you can't open`;
    const who = [match.code, match.name].filter(Boolean).join(' · ');
    const org = match.organizationName ? ` (${match.organizationName})` : '';
    const deleted = match.deleted ? ', deleted' : '';
    const column = targetFieldLabel(match.module, match.matchedField);
    const where = column && column !== match.fieldLabel ? `, in ${column}` : '';
    return `${what} ${verb} ${MODULE_NOUNS[match.module].noun} ${who}${org}${deleted}${where}`;
}

// Fixed colors on purpose: a spreadsheet file has no light / dark theme.
const HEADER_FILL = 'FFF1F5F9';
const ERROR_COLORS = { fill: 'FFFEE2E2', text: 'FF991B1B', headerFill: 'FFFCA5A5' }; // reds
const DUPLICATE_COLORS = { fill: 'FFFEF3C7', text: 'FF92400E', headerFill: 'FFFCD34D' }; // ambers

interface SheetSpec {
    name: string;
    reasonHeader: string;
    colors: typeof ERROR_COLORS;
    rows: { rowNumber: number; reason: string }[];
}

/** One sheet: the file's own columns (or a Row number column without the file) plus the colored reasons column. */
function addSheet(workbook: Workbook, item: TrackedImport, spec: SheetSpec) {
    const source = item.source;
    const headers = source ? source.headers : ['Row'];
    const data = spec.rows.map(({ rowNumber, reason }) => {
        const values = source ? headers.map((h) => source.rowsByNumber.get(rowNumber)?.[h] ?? '') : [String(rowNumber)];
        return [...values, reason];
    });

    const sheet = workbook.addWorksheet(spec.name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.addRow([...headers, spec.reasonHeader]);
    data.forEach((row) => sheet.addRow(row));

    const reasonCol = headers.length + 1;
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    });
    sheet.getColumn(reasonCol).eachCell((cell, rowNumber) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowNumber === 1 ? spec.colors.headerFill : spec.colors.fill } };
        cell.font = { bold: rowNumber === 1, color: { argb: spec.colors.text } };
        cell.alignment = { wrapText: true, vertical: 'top' };
    });
    headers.forEach((h, i) => {
        const longest = Math.max(h.length, ...data.map((row) => String(row[i]).length));
        sheet.getColumn(i + 1).width = Math.min(Math.max(longest + 2, 10), 40);
    });
    sheet.getColumn(reasonCol).width = 60;
}

/**
 * Downloads the rows that weren't imported as an .xlsx, one sheet per kind:
 * - "Not imported": the failed rows and the rows the preview skipped, with an Errors column filled red;
 * - "Skipped": the rows skipped as possible duplicates, with each row's matches in an amber column.
 * Each sheet has exactly the file's own columns (so it can be fixed and imported again; the upload reads the first
 * sheet, hence `first`) plus its reasons column. A CSV can't carry cell colors, hence a spreadsheet. Without the
 * original file (an import resumed after a reload) a sheet holds a Row number column and the reasons only.
 */
export async function downloadImportErrors(item: TrackedImport, first: 'notImported' | 'skipped' = 'notImported'): Promise<void> {
    const problems = importProblemRows(item);
    const duplicates = importDuplicateRows(item);
    const sheets: SheetSpec[] = [];
    if (problems.length) {
        sheets.push({
            name: 'Not imported',
            reasonHeader: IMPORT_ERRORS_HEADER,
            colors: ERROR_COLORS,
            rows: problems.map(({ rowNumber, errors }) => ({ rowNumber, reason: errors.join('; ') })),
        });
    }
    if (duplicates.length) {
        const skippedSheet: SheetSpec = {
            name: 'Skipped',
            reasonHeader: IMPORT_DUPLICATES_HEADER,
            colors: DUPLICATE_COLORS,
            rows: duplicates.map(({ rowNumber, matches }) => ({
                rowNumber,
                reason: matches.length ? matches.map(importDuplicateMatchText).join('\n') : 'Looks like an existing record',
            })),
        };
        if (first === 'skipped') sheets.unshift(skippedSheet);
        else sheets.push(skippedSheet);
    }
    if (sheets.length === 0) return;

    // Loaded lazily so the spreadsheet library is only fetched when someone downloads.
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    sheets.forEach((spec) => addSheet(workbook, item, spec));

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const base = (item.source?.fileName ?? item.entity).replace(/\.[^.]+$/, '');
    link.href = url;
    link.download = `${base}-${sheets[0].name === 'Skipped' ? 'possible-duplicates' : 'not-imported'}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
