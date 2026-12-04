import Papa from 'papaparse';
import type { CellValue } from 'exceljs';
import type { ParsedFile, RawRow } from './types';
import { IMPORT_REASON_HEADERS } from './importErrorsFile';

export const ACCEPTED_EXTENSIONS = ['.csv', '.xlsx'];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * A spreadsheet date cell as `YYYY-MM-DD`. exceljs gives the written date and time as if it were UTC, so the UTC day
 * is the day the user typed, in every browser time zone.
 */
const dateCellToDay = (value: Date): string =>
    `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}-${pad2(value.getUTCDate())}`;

const cellToString = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : dateCellToDay(value);
    return String(value).trim();
};

function buildParsed(fileName: string, matrix: unknown[][]): ParsedFile {
    const nonEmpty = matrix.filter((r) => r.some((c) => cellToString(c) !== ''));
    if (nonEmpty.length === 0) throw new Error('The file is empty.');

    let rawHeaders = nonEmpty[0].map(cellToString);
    // A downloaded error file (`downloadImportErrors`) re-uploaded after fixing: its last "Errors" (or, on the Skipped
    // sheet, "Possible duplicates") column is dropped.
    if (rawHeaders.length > 1 && IMPORT_REASON_HEADERS.includes(rawHeaders[rawHeaders.length - 1])) rawHeaders = rawHeaders.slice(0, -1);
    const seen = new Map<string, number>();
    const headers = rawHeaders.map((h, i) => {
        const base = h || `Column ${i + 1}`;
        const count = seen.get(base) ?? 0;
        seen.set(base, count + 1);
        return count === 0 ? base : `${base} (${count + 1})`;
    });

    const rows: RawRow[] = nonEmpty.slice(1).map((r) => {
        const row: RawRow = {};
        headers.forEach((h, i) => {
            row[h] = cellToString(r[i]);
        });
        return row;
    });

    if (rows.length === 0) throw new Error('The file has headers but no data rows.');
    return { fileName, headers, rows };
}

function parseCsv(file: File): Promise<unknown[][]> {
    return new Promise((resolve, reject) => {
        Papa.parse<string[]>(file, {
            skipEmptyLines: 'greedy',
            complete: (res) => resolve(res.data),
            error: (err: Error) => reject(new Error(`Could not read CSV: ${err.message}`)),
        });
    });
}

/** The plain value of an exceljs cell: formulas give their result, rich text and hyperlinks their text. */
function plainCellValue(value: CellValue): unknown {
    if (value === null || value === undefined) return '';
    if (value instanceof Date || typeof value !== 'object') return value;
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('formula' in value || 'sharedFormula' in value) {
        const { result } = value as { result?: unknown };
        if (result && typeof result === 'object' && !(result instanceof Date)) return ''; // an error result (#N/A…)
        return result ?? '';
    }
    if ('hyperlink' in value) return plainCellValue(value.text as CellValue);
    return ''; // an error cell (#REF!…)
}

async function parseSpreadsheet(file: File): Promise<unknown[][]> {
    // Loaded lazily so the spreadsheet library is only fetched when needed (it is shared with importErrorsFile).
    const { default: ExcelJS } = await import('exceljs');
    try {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await file.arrayBuffer());
        const sheet = workbook.worksheets[0];
        if (!sheet) throw new Error('No sheets found');
        const matrix: unknown[][] = [];
        sheet.eachRow((row) => {
            const cells: unknown[] = [];
            row.eachCell({ includeEmpty: true }, (cell, col) => {
                // A merged range keeps its value in the top-left cell only, as the file stores it.
                const merged = cell.isMerged && cell.master.address !== cell.address;
                cells[col - 1] = merged ? '' : plainCellValue(cell.value);
            });
            matrix.push(Array.from(cells, (c) => c ?? ''));
        });
        return matrix;
    } catch {
        throw new Error('Could not read this spreadsheet. It may be corrupted or password protected.');
    }
}

/** Parses a .csv / .xlsx file. Throws an Error with a user-friendly message on failure. */
export async function parseFile(file: File): Promise<ParsedFile> {
    const name = file.name.toLowerCase();
    const ext = ACCEPTED_EXTENSIONS.find((e) => name.endsWith(e));
    if (!ext) throw new Error('Unsupported file type. Please upload a .csv or .xlsx file (re-save an old .xls file as .xlsx first).');
    if (file.size === 0) throw new Error('The file is empty.');
    if (file.size > MAX_FILE_BYTES) throw new Error('The file is too large (max 10 MB).');

    const matrix = ext === '.csv' ? await parseCsv(file) : await parseSpreadsheet(file);
    return buildParsed(file.name, matrix);
}
