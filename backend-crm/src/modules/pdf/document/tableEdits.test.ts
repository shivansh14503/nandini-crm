import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blockSchema, createBlock, editTable, tableCellNeighbour, tableCellPlaces, tableIssues, type BlockOf, type TableEdit, type TableGridProps, type TablePart, type TableRow } from './index.js';

/** Builds rows from cell texts: '' = empty, '<' = covered by a merge (left as an empty cell). */
const look = { placement: 'below' as const, sizePct: 100, bold: false, italic: false };
const text = (value: string): TablePart => ({ id: `p-${value.replace(/\W/g, '_')}`, kind: 'text', text: value, ...look });
const row = (id: string, cells: (string | { text?: string; id?: string; colSpan?: number; rowSpan?: number; parts?: TablePart[] })[], extra: Partial<TableRow> = {}): TableRow => ({
    id,
    cells: cells.map((c, i) => {
        if (typeof c === 'string') return { id: `${id}${i}`, parts: c && c !== '<' ? [text(c)] : [] };
        return { id: c.id ?? `${id}${i}`, parts: c.parts ?? (c.text ? [text(c.text)] : []), ...(c.colSpan ? { colSpan: c.colSpan } : {}), ...(c.rowSpan ? { rowSpan: c.rowSpan } : {}) };
    }),
    ...extra,
});

/** 3 columns; heading "GST" merged down over two rows and "Tax" merged across two columns; two body rows; no footer. */
function grid(): TableGridProps {
    return {
        columns: [{ id: 'k0' }, { id: 'k1' }, { id: 'k2' }],
        head: [row('h', [{ text: 'GST', rowSpan: 2 }, { text: 'Tax', colSpan: 2 }, '<']), row('g', ['<', 'CGST', 'SGST'])],
        body: [row('a', ['a0', 'a1', 'a2']), row('b', ['b0', 'b1', 'b2'])],
        foot: [],
    };
}

/** Texts of a part of the table, row by row ('' for empty cells), with spans as `text[colSpan x rowSpan]`. */
const texts = (props: TableGridProps, zone: 'head' | 'body' | 'foot') =>
    props[zone].map((r) =>
        r.cells.map((c) => {
            const value = c.parts.map((p) => (p.kind === 'text' ? p.text : `{${p.kind}}`)).join('+');
            return c.colSpan || c.rowSpan ? `${value}[${c.colSpan ?? 1}x${c.rowSpan ?? 1}]` : value;
        }),
    );

/** Applies an edit and checks that a change leaves a sound grid and a selectable cell. */
function apply(props: TableGridProps, edit: TableEdit) {
    const result = editTable(props, edit);
    if (result.changed) {
        assert.deepEqual(tableIssues(props), []);
        if (result.focusCellId) assert.ok(tableCellPlaces(props).has(result.focusCellId), 'the cell to select prints');
    }
    return result;
}

describe('table editing on the page (CRM-372)', () => {
    it('knows where every printed cell is, leaving out covered ones', () => {
        const places = tableCellPlaces(grid());
        assert.deepEqual(places.get('h0'), { zone: 'head', row: 0, col: 0, colSpan: 1, rowSpan: 2 });
        assert.deepEqual(places.get('h1'), { zone: 'head', row: 0, col: 1, colSpan: 2, rowSpan: 1 });
        assert.equal(places.has('h2'), false);
        assert.equal(places.has('g0'), false);
        assert.equal(places.size, 2 + 2 + 6);
    });

    it('moves between printed cells with the arrow keys, across heading, body and footer', () => {
        const props = grid();
        assert.equal(tableCellNeighbour(props, 'h1', 'right'), null);
        assert.equal(tableCellNeighbour(props, 'h1', 'down'), 'g1');
        assert.equal(tableCellNeighbour(props, 'g2', 'up'), 'h1', 'a covered slot leads to the merged cell');
        assert.equal(tableCellNeighbour(props, 'h0', 'down'), 'a0', 'a cell merged down skips the rows it covers');
        assert.equal(tableCellNeighbour(props, 'a1', 'up'), 'g1');
        assert.equal(tableCellNeighbour(props, 'g1', 'left'), 'h0');
        assert.equal(tableCellNeighbour(props, 'b2', 'down'), null);
        assert.equal(tableCellNeighbour(props, 'a0', 'left'), null);
    });

    it('adds rows, reaching merged cells over a new heading row', () => {
        const props = grid();
        const result = apply(props, { kind: 'insertRow', zone: 'body', at: 1, col: 2 });
        assert.equal(result.changed, true);
        assert.deepEqual(texts(props, 'body'), [['a0', 'a1', 'a2'], ['', '', ''], ['b0', 'b1', 'b2']]);
        assert.equal(result.focusCellId, props.body[1].cells[2].id);
        apply(props, { kind: 'insertRow', zone: 'head', at: 1 });
        assert.deepEqual(texts(props, 'head'), [['GST[1x3]', 'Tax[2x1]', ''], ['', '', ''], ['', 'CGST', 'SGST']]);
        const foot = apply(props, { kind: 'insertRow', zone: 'foot', at: 0 });
        assert.equal(props.foot.length, 1);
        assert.equal(foot.focusCellId, props.foot[0].cells[0].id);
        const full: TableGridProps = { ...grid(), foot: Array.from({ length: 10 }, (_, i) => row(`f${i}`, ['', '', ''])) };
        assert.deepEqual(apply(full, { kind: 'insertRow', zone: 'foot', at: 10 }), { changed: false, message: "The table's footer has at most 10 rows." });
    });

    it('removes rows: merges that reached it get shorter, a merge starting on it carries on below', () => {
        const props = grid();
        apply(props, { kind: 'deleteRow', zone: 'head', row: 1 });
        assert.deepEqual(texts(props, 'head'), [['GST', 'Tax[2x1]', '']]);
        const top = grid();
        const result = apply(top, { kind: 'deleteRow', zone: 'head', row: 0, col: 0 });
        assert.deepEqual(texts(top, 'head'), [['GST', 'CGST', 'SGST']]);
        assert.equal(result.focusCellId, 'h0', 'the merged cell kept its id');
        const one: TableGridProps = { columns: [{ id: 'k' }], head: [], body: [row('a', ['x'])], foot: [] };
        assert.deepEqual(apply(one, { kind: 'deleteRow', zone: 'body', row: 0 }), { changed: false, message: 'A table needs at least one row.' });
        const lastBody: TableGridProps = { columns: [{ id: 'k' }], head: [row('h', ['H'])], body: [row('a', ['x'])], foot: [] };
        assert.equal(apply(lastBody, { kind: 'deleteRow', zone: 'body', row: 0 }).focusCellId, 'h0', 'selection moves to a part that still has rows');
    });

    it("won't remove the repeating row while the footer adds it up", () => {
        const sum: TablePart = { id: 's', kind: 'aggregate', fn: 'sum', key: 'gstAmount', format: 'currency', label: '', ...look };
        const item: TablePart = { id: 'i', kind: 'item', key: 'gstAmount', label: '', ...look };
        const props: TableGridProps = { columns: [{ id: 'k' }], head: [], body: [row('a', [{ parts: [item] }], { repeat: { list: 'gstRates' } })], foot: [row('f', [{ parts: [sum] }])] };
        const copy = structuredClone(props);
        assert.deepEqual(editTable(copy, { kind: 'deleteRow', zone: 'body', row: 0 }), { changed: false, message: 'A sum needs a row that repeats over a list.' });
    });

    it('adds columns: merges across the place reach over them, set widths make room', () => {
        const props = grid();
        const result = apply(props, { kind: 'insertColumn', at: 2, row: { zone: 'body', row: 1 } });
        assert.deepEqual(texts(props, 'head'), [['GST[1x2]', 'Tax[3x1]', '', ''], ['', 'CGST', '', 'SGST']]);
        assert.deepEqual(texts(props, 'body')[0], ['a0', 'a1', '', 'a2']);
        assert.equal(result.focusCellId, props.body[1].cells[2].id);
        const sized: TableGridProps = { ...grid(), columns: [{ id: 'k0', widthPct: 20 }, { id: 'k1', widthPct: 40 }, { id: 'k2', widthPct: 40 }] };
        apply(sized, { kind: 'insertColumn', at: 0 });
        assert.deepEqual(
            sized.columns.map((c) => c.widthPct),
            [25, 15, 30, 30],
        );
        const loose: TableGridProps = { ...grid(), columns: [{ id: 'k0', widthPct: 20 }, { id: 'k1' }, { id: 'k2' }] };
        apply(loose, { kind: 'insertColumn', at: 3 });
        assert.deepEqual(
            loose.columns.map((c) => c.widthPct),
            [20, undefined, undefined, undefined],
            'a share of the rest',
        );
        const wide: TableGridProps = { columns: Array.from({ length: 20 }, (_, i) => ({ id: `k${i}` })), head: [], body: [row('a', Array.from({ length: 20 }, () => ''))], foot: [] };
        assert.deepEqual(apply(wide, { kind: 'insertColumn', at: 0 }), { changed: false, message: 'A table has at most 20 columns.' });
    });

    it('removes columns: merges get narrower, a merge starting there carries on, widths add up again', () => {
        const props = { ...grid(), columns: [{ id: 'k0', widthPct: 20 }, { id: 'k1', widthPct: 40 }, { id: 'k2', widthPct: 40 }] };
        apply(props, { kind: 'deleteColumn', col: 2 });
        assert.deepEqual(texts(props, 'head'), [['GST[1x2]', 'Tax'], ['', 'CGST']]);
        assert.deepEqual(
            props.columns.map((c) => c.widthPct),
            [33.5, 66.5],
        );
        const start = grid();
        const result = apply(start, { kind: 'deleteColumn', col: 1, row: { zone: 'head', row: 0 } });
        assert.deepEqual(texts(start, 'head'), [['GST[1x2]', 'Tax'], ['', 'SGST']]);
        assert.equal(result.focusCellId, 'h1', 'the merged cell kept its id');
        const one: TableGridProps = { columns: [{ id: 'k' }], head: [], body: [row('a', ['x'])], foot: [] };
        assert.deepEqual(apply(one, { kind: 'deleteColumn', col: 0 }), { changed: false, message: 'A table needs at least one column.' });
    });

    it('moves columns with their cells, but not out of or into merged cells', () => {
        const props: TableGridProps = { ...grid(), head: [row('h', ['GST', 'CGST', 'SGST'])], columns: [{ id: 'k0', widthPct: 10 }, { id: 'k1' }, { id: 'k2' }] };
        apply(props, { kind: 'moveColumn', col: 0, to: 2 });
        assert.deepEqual(texts(props, 'head'), [['CGST', 'SGST', 'GST']]);
        assert.deepEqual(texts(props, 'body')[1], ['b1', 'b2', 'b0']);
        assert.deepEqual(
            props.columns.map((c) => c.id),
            ['k1', 'k2', 'k0'],
        );
        assert.deepEqual(apply(grid(), { kind: 'moveColumn', col: 2, to: 0 }), { changed: false, message: 'Split the merged cells in this column before moving it.' });
        const merged: TableGridProps = { ...grid(), head: [row('h', ['GST', { text: 'Tax', colSpan: 2 }, '<'])] };
        assert.deepEqual(apply(merged, { kind: 'moveColumn', col: 0, to: 1 }), { changed: false, message: "A column can't be moved into merged cells." });
        assert.equal(apply(merged, { kind: 'moveColumn', col: 0, to: 2 }).changed, true, 'past the merged cells is fine');
        assert.deepEqual(texts(merged, 'head'), [['Tax[2x1]', '', 'GST']]);
    });

    it('moves rows within and between parts, keeping the table sound', () => {
        const props = grid();
        apply(props, { kind: 'moveRow', zone: 'body', row: 1, toZone: 'body', to: 0 });
        assert.deepEqual(texts(props, 'body'), [['b0', 'b1', 'b2'], ['a0', 'a1', 'a2']]);
        apply(props, { kind: 'moveRow', zone: 'body', row: 1, toZone: 'foot', to: 0 });
        assert.deepEqual(texts(props, 'foot'), [['a0', 'a1', 'a2']]);
        assert.deepEqual(apply(grid(), { kind: 'moveRow', zone: 'head', row: 1, toZone: 'body', to: 0 }), { changed: false, message: 'Split the merged cells in this row before moving it.' });
        assert.deepEqual(apply(grid(), { kind: 'moveRow', zone: 'body', row: 0, toZone: 'head', to: 1 }), { changed: false, message: "A row can't be moved into merged cells." });
        assert.equal(apply(grid(), { kind: 'moveRow', zone: 'body', row: 0, toZone: 'head', to: 2 }).changed, true);
        const repeating = grid();
        repeating.body[0].repeat = { list: 'lineItems' };
        assert.deepEqual(editTable(structuredClone(repeating), { kind: 'moveRow', zone: 'body', row: 0, toZone: 'foot', to: 0 }), { changed: false, message: 'A row that repeats over a list stays in the body: turn its Repeat off first.' });
    });

    it('merges right and down, joining what the cells print, and splits them again', () => {
        const props = grid();
        const right = apply(props, { kind: 'merge', cellId: 'a0', direction: 'right' });
        assert.deepEqual(right, { changed: true, focusCellId: 'a0' });
        assert.deepEqual(texts(props, 'body')[0], ['a0+a1[2x1]', '', 'a2']);
        apply(props, { kind: 'merge', cellId: 'g1', direction: 'right' });
        assert.deepEqual(texts(props, 'head')[1], ['', 'CGST+SGST[2x1]', '']);
        apply(props, { kind: 'merge', cellId: 'h1', direction: 'down' });
        assert.deepEqual(texts(props, 'head'), [['GST[1x2]', 'Tax+CGST+SGST[2x2]', ''], ['', '', '']]);
        apply(props, { kind: 'split', cellId: 'h1' });
        assert.deepEqual(texts(props, 'head'), [['GST[1x2]', 'Tax+CGST+SGST', ''], ['', '', '']]);
        assert.deepEqual(apply(props, { kind: 'split', cellId: 'h1' }), { changed: false, message: "This cell isn't merged." });
    });

    it('explains merges it refuses', () => {
        const props = grid();
        assert.deepEqual(apply(props, { kind: 'merge', cellId: 'a2', direction: 'right' }), { changed: false, message: "There's no cell to the right to merge with." });
        assert.deepEqual(apply(props, { kind: 'merge', cellId: 'a0', direction: 'down' }), { changed: false, message: 'Cells can be merged down in heading and footer rows only.' });
        assert.deepEqual(apply(props, { kind: 'merge', cellId: 'g1', direction: 'down' }), { changed: false, message: "There's no cell below it in the table's heading to merge with." });
        assert.deepEqual(apply(props, { kind: 'merge', cellId: 'h0', direction: 'right' }), { changed: false, message: "Cells of different heights can't be merged." });
        assert.deepEqual(apply(props, { kind: 'merge', cellId: 'h1', direction: 'down' }), { changed: false, message: "Cells of different widths can't be merged." });
        const crowded = grid();
        crowded.body[0].cells[0].parts = Array.from({ length: 5 }, (_, i) => text(`x${i}`));
        crowded.body[0].cells[1].parts = Array.from({ length: 4 }, (_, i) => text(`y${i}`));
        assert.deepEqual(apply(crowded, { kind: 'merge', cellId: 'a0', direction: 'right' }), { changed: false, message: 'A cell holds at most 8 fields and texts.' });
    });

    it('types text into a cell of text, clears cells, and sets column widths', () => {
        const props = grid();
        assert.deepEqual(apply(props, { kind: 'text', cellId: 'a1', text: 'Line one\r\nLine two\n' }), { changed: true, focusCellId: 'a1' });
        assert.deepEqual(props.body[0].cells[1].parts, [{ ...text('a1'), text: 'Line one\nLine two' }], 'keeps the first text part and its look');
        assert.deepEqual(apply(props, { kind: 'text', cellId: 'a1', text: 'Line one\nLine two' }), { changed: false });
        apply(props, { kind: 'text', cellId: 'b0', text: '   ' });
        assert.deepEqual(props.body[1].cells[0].parts, []);
        apply(props, { kind: 'text', cellId: 'b0', text: 'New' });
        assert.equal(texts(props, 'body')[1][0], 'New');
        const field: TablePart = { id: 'f', kind: 'field', path: 'quotation.code', label: '', ...look };
        props.body[1].cells[1].parts = [field];
        assert.deepEqual(apply(props, { kind: 'text', cellId: 'b1', text: 'x' }), { changed: false, message: 'This cell prints fields: change it in the panel.' });
        props.body[1].cells[1].style = { bold: true };
        apply(props, { kind: 'clear', cellId: 'b1' });
        assert.deepEqual(props.body[1].cells[1], { id: 'b1', parts: [] });
        assert.deepEqual(apply(props, { kind: 'clear', cellId: 'b1' }), { changed: false });
        apply(props, { kind: 'columnWidths', widths: [1, 33.33, 99] });
        assert.deepEqual(
            props.columns.map((c) => c.widthPct),
            [2, 33.5, 95],
        );
        assert.deepEqual(apply(props, { kind: 'columnWidths', widths: [50, 50] }), { changed: false });
    });

    it('makes a body row repeat over a list, one row only, and stops it only once nothing needs the list (CRM-373)', () => {
        const props = grid();
        assert.deepEqual(apply(props, { kind: 'repeat', zone: 'body', row: 1, repeat: { list: 'gstRates', sortBy: undefined, emptyText: '' } }), { changed: true });
        assert.deepEqual(props.body[1].repeat, { list: 'gstRates' }, 'empty options are left out');
        assert.deepEqual(apply(props, { kind: 'repeat', zone: 'body', row: 1, repeat: { list: 'gstRates' } }), { changed: false });
        assert.equal(apply(props, { kind: 'repeat', zone: 'body', row: 0, repeat: { list: 'lineItems' } }).message, 'Only one row of a table can repeat over a list.');
        assert.equal(apply(props, { kind: 'repeat', zone: 'head', row: 1, repeat: { list: 'lineItems' } }).message, 'Only a body row can repeat over a list: move it to the body first.');
        assert.match(apply(props, { kind: 'moveRow', zone: 'body', row: 1, toZone: 'foot', to: 0 }).message ?? '', /stays in the body/);
        assert.deepEqual(apply(props, { kind: 'repeat', zone: 'body', row: 1, repeat: { list: 'gstRates', onlyWith: 'gstAmount', sortBy: 'taxableAmount', sortDir: 'desc', limit: 5, emptyText: 'No GST' } }), { changed: true });
        assert.equal(props.body[1].repeat?.onlyWith, 'gstAmount');

        const itemPart: TablePart = { id: 'i', kind: 'item', key: 'taxRate', label: '', ...look };
        props.body[1].cells[0].parts = [itemPart];
        assert.match(apply(props, { kind: 'repeat', zone: 'body', row: 1, repeat: null }).message ?? '', /prints fields of the list/);
        props.body[1].cells[0].parts = [];
        props.foot = [row('f', [{ parts: [{ id: 's', kind: 'aggregate', fn: 'count', format: 'number', label: '', ...look }] }, '', ''])];
        assert.match(apply(props, { kind: 'repeat', zone: 'body', row: 1, repeat: null }).message ?? '', /remove its sums/);
        props.foot = [];
        assert.deepEqual(apply(props, { kind: 'repeat', zone: 'body', row: 1, repeat: null }), { changed: true });
        assert.equal(props.body[1].repeat, undefined);
        assert.deepEqual(apply(props, { kind: 'repeat', zone: 'body', row: 1, repeat: null }), { changed: false });
    });

    it('edits a new Table block and the result still saves', () => {
        const block = createBlock('table', QUOTATION_FACTORY) as BlockOf<'table'>;
        const firstHeading = block.props.head[0].cells[0].id;
        apply(block.props, { kind: 'insertColumn', at: 3 });
        apply(block.props, { kind: 'merge', cellId: firstHeading, direction: 'right' });
        apply(block.props, { kind: 'insertRow', zone: 'foot', at: 0 });
        apply(block.props, { kind: 'moveRow', zone: 'body', row: 0, toZone: 'head', to: 1 });
        apply(block.props, { kind: 'merge', cellId: firstHeading, direction: 'down' });
        assert.equal(blockSchema.safeParse(block).success, true);
    });
});
