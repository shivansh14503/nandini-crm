import ExcelJS from 'exceljs';

/** A cell's value as plain data: text, number, boolean or Date; '' for an empty cell. */
export type SheetValue = string | number | boolean | Date;

/** A cell's value without exceljs' wrappers (rich text, formulas, hyperlinks, errors). */
export function plainCellValue(value: ExcelJS.CellValue): SheetValue {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('error' in value) return '';
    if ('formula' in value || 'sharedFormula' in value) {
        const result = (value as ExcelJS.CellFormulaValue).result;
        return result === undefined || (typeof result === 'object' && !(result instanceof Date)) ? '' : result;
    }
    if ('text' in value) return plainCellValue(value.text as ExcelJS.CellValue);
    return '';
}

/**
 * A sheet's rows as records keyed by its first (header) row, empty cells as ''. Rows with no value are skipped.
 * Used by the seed and scripts/buildCityMaster.ts to read prisma/seed-data/CRM_Address_Master.xlsx.
 */
export function sheetRecords(sheet: ExcelJS.Worksheet): Record<string, SheetValue>[] {
    const headers: string[] = [];
    sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
        headers[col] = String(plainCellValue(cell.value)).trim();
    });
    const records: Record<string, SheetValue>[] = [];
    sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const record: Record<string, SheetValue> = {};
        for (const [col, header] of headers.entries()) if (header) record[header] = '';
        let hasValue = false;
        row.eachCell((cell, col) => {
            const header = headers[col];
            const value = plainCellValue(cell.value);
            if (!header || value === '') return;
            record[header] = value;
            hasValue = true;
        });
        if (hasValue) records.push(record);
    });
    return records;
}

/** Reads an .xlsx file and returns the named sheet's records (see sheetRecords); throws when the sheet is missing. */
export async function readSheets<Name extends string>(
    file: string,
    names: readonly Name[],
): Promise<Record<Name, Record<string, SheetValue>[]>> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(file);
    const out = {} as Record<Name, Record<string, SheetValue>[]>;
    for (const name of names) {
        const sheet = workbook.getWorksheet(name);
        if (!sheet) throw new Error(`${file} has no sheet named ${name}`);
        out[name] = sheetRecords(sheet);
    }
    return out;
}
