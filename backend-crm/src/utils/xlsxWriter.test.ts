import assert from 'node:assert/strict';
import { mkdtemp, open, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import { columnName, numberCell, writeXlsx, xmlEscape } from './xlsxWriter.js';
import { plainCellValue } from './xlsxReader.js';

/** Reads a file back with exceljs: the sheet names and the named sheet's rows as text, empty cells as ''. */
async function readBack(file: string, name: string): Promise<{ names: string[]; sheet: ExcelJS.Worksheet; data: string[][] }> {
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(file);
    const sheet = book.getWorksheet(name);
    assert.ok(sheet, `sheet ${name}`);
    const data: string[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
        const cells: string[] = [];
        for (let col = 1; col <= sheet.columnCount; col++) cells.push(String(plainCellValue(row.getCell(col).value)));
        data[rowNumber - 1] = cells;
    });
    return { names: book.worksheets.map((w) => w.name), sheet, data };
}

async function* batches(rows: string[][], size = 2): AsyncGenerator<string[][]> {
    for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size);
}

describe('xlsxWriter', () => {
    it('names columns like Excel', () => {
        assert.deepEqual([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnName), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
    });

    it('escapes XML and drops characters XML cannot hold', () => {
        assert.equal(xmlEscape('a < b & "c" > d\u0001\u0008'), 'a &lt; b &amp; &quot;c&quot; &gt; d');
        assert.equal(xmlEscape('tab\tline\nend'), 'tab\tline\nend');
    });

    it('writes a workbook Excel readers open, with every value intact', async () => {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'xlsx-writer-'));
        try {
            const file = path.join(dir, 'out.xlsx');
            const rows = [
                ['1', 'Asha & Sons <Pvt>', '=SUM(A1:A2)'],
                ['2', 'Line one\nLine two', '  padded  '],
                ['3', 'हिन्दी · 😀', ''],
                ['4', 'x'.repeat(40_000), 'it\'s "quoted"'],
                ['5', 'ctrl\u0007char', 'last'],
            ];
            const handle = await open(file, 'w');
            const written = await writeXlsx(handle, 'Audit log', [{ header: 'ID', width: 8 }, { header: 'Name', width: 30 }, { header: 'Note', width: 20 }], batches(rows));
            await handle.close();
            assert.equal(written, 5);

            const { names, sheet, data } = await readBack(file, 'Audit log');
            assert.deepEqual(names, ['Audit log']);
            assert.deepEqual(data[0], ['ID', 'Name', 'Note']);
            assert.deepEqual(data[1], ['1', 'Asha & Sons <Pvt>', '=SUM(A1:A2)']);
            assert.equal(sheet.getCell('C2').type, ExcelJS.ValueType.String, 'a formula-like text stays text');
            assert.deepEqual(data[2], ['2', 'Line one\nLine two', '  padded  ']);
            assert.deepEqual(data[3], ['3', 'हिन्दी · 😀', '']);
            assert.equal(data[4][1].length, 32_767);
            assert.deepEqual(data[5], ['5', 'ctrlchar', 'last']);
            assert.equal(data.length, 6);
            assert.equal(String(sheet.autoFilter), 'A1:C6');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('writes a number as a number, and digits in a text as text', async () => {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'xlsx-writer-'));
        try {
            const file = path.join(dir, 'numbers.xlsx');
            const handle = await open(file, 'w');
            const rows = async function* () {
                yield [[4.25, '4.25']];
            };
            await writeXlsx(handle, 'Pulse team', [{ header: 'Hours', width: 8 }, { header: 'Code', width: 8 }], rows());
            await handle.close();
            const { sheet } = await readBack(file, 'Pulse team');
            assert.equal(sheet.getCell('A2').value, 4.25);
            assert.equal(sheet.getCell('B2').value, '4.25');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('makes a number of a text that holds one, and leaves any other text alone', () => {
        assert.deepEqual(['1234.50', '-0.4', '0', '18'].map(numberCell), [1234.5, -0.4, 0, 18]);
        assert.deepEqual(['', ' ', '12; 15', 'Yes', '1234567890123456'].map(numberCell), ['', ' ', '12; 15', 'Yes', '1234567890123456']);
    });

    it('shows an amount with two decimals and a whole number in full', async () => {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'xlsx-writer-'));
        try {
            const file = path.join(dir, 'formats.xlsx');
            const handle = await open(file, 'w');
            const rows = async function* () {
                yield [[1234.5, 123456789012, 12.5], ['', 'none', 7]];
            };
            await writeXlsx(handle, 'Report', [{ header: 'Grand Total', width: 16, amount: true }, { header: 'Visits', width: 16 }, { header: 'Discount (%)', width: 16 }], rows());
            await handle.close();
            const { sheet } = await readBack(file, 'Report');
            assert.deepEqual(['A2', 'B2', 'C2', 'C3'].map((ref) => sheet.getCell(ref).value), [1234.5, 123456789012, 12.5, 7]);
            assert.deepEqual(['A2', 'B2', 'C2', 'C3'].map((ref) => sheet.getCell(ref).numFmt), ['0.00', '0', undefined, '0']);
            assert.equal(sheet.getCell('B3').value, 'none');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('writes an empty sheet with its header row', async () => {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'xlsx-writer-'));
        try {
            const file = path.join(dir, 'empty.xlsx');
            const handle = await open(file, 'w');
            assert.equal(await writeXlsx(handle, 'Audit log', [{ header: 'ID', width: 8 }], batches([])), 0);
            await handle.close();
            assert.deepEqual((await readBack(file, 'Audit log')).data, [['ID']]);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});
