import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { createBlock, dropOnLineItems, MAX_CELL_PARTS, newCellPart, type BlockOf, type CellPart } from './index.js';

const registry = QUOTATION_FACTORY.lineItemColumns;
type Columns = BlockOf<'lineItems'>['props']['columns'];

/** A new table's columns (Item Name carries the Description part). */
const columns = (): Columns => createBlock('lineItems', QUOTATION_FACTORY).props.columns;
const keys = (cols: Columns) => cols.map((c) => c.key);
const visibleKeys = (cols: Columns) => cols.filter((c) => c.visible).map((c) => c.key);
const partKeys = (cols: Columns, key: string) => cols.find((c) => c.key === key)?.parts?.map((p) => p.key) ?? [];

describe('dragging on a Line items table (CRM-370)', () => {
    it('moves a column by its heading before or after another', () => {
        const cols = columns();
        assert.deepEqual(dropOnLineItems(cols, { kind: 'column', key: 'quantity' }, { zone: 'column', key: 'productName', side: 'before' }, registry), { changed: true, focusKey: 'quantity' });
        assert.equal(keys(cols)[keys(cols).indexOf('productName') - 1], 'quantity');
        dropOnLineItems(cols, { kind: 'column', key: 'quantity' }, { zone: 'column', key: 'taxableAmount', side: 'after' }, registry);
        assert.equal(keys(cols).indexOf('quantity'), keys(cols).indexOf('taxableAmount') + 1);
        const before = keys(cols);
        assert.equal(dropOnLineItems(cols, { kind: 'column', key: 'quantity' }, { zone: 'column', key: 'quantity', side: 'before' }, registry).changed, false);
        assert.deepEqual(keys(cols), before);
    });

    it('adds a field next to a heading as a new column, or moves and shows the column it already has', () => {
        const cols = columns();
        assert.equal(dropOnLineItems(cols, { kind: 'field', key: 'hsnCode' }, { zone: 'column', key: 'quantity', side: 'before' }, registry).changed, true);
        assert.equal(keys(cols)[keys(cols).indexOf('quantity') - 1], 'hsnCode');
        assert.equal(cols.find((c) => c.key === 'hsnCode')?.visible, true);
        // Description is a hidden column of a new table: dropping the field shows it where it lands, without a copy.
        dropOnLineItems(cols, { kind: 'field', key: 'description' }, { zone: 'column', key: 'productName', side: 'after' }, registry);
        assert.equal(keys(cols).filter((k) => k === 'description').length, 1);
        assert.equal(keys(cols)[keys(cols).indexOf('productName') + 1], 'description');
        assert.ok(visibleKeys(cols).includes('description'));
        // Next to its own column: shown, left where it is.
        const order = keys(cols);
        dropOnLineItems(cols, { kind: 'field', key: 'description' }, { zone: 'column', key: 'description', side: 'after' }, registry);
        assert.deepEqual(keys(cols), order);
    });

    it('adds a field to a column’s cells, once', () => {
        const cols = columns();
        assert.deepEqual(dropOnLineItems(cols, { kind: 'field', key: 'hsnCode' }, { zone: 'cell', key: 'productName' }, registry), { changed: true, focusKey: 'productName' });
        assert.deepEqual(partKeys(cols, 'productName'), ['description', 'hsnCode']);
        const again = dropOnLineItems(cols, { kind: 'field', key: 'hsnCode' }, { zone: 'cell', key: 'productName' }, registry);
        assert.equal(again.changed, false);
        assert.match(again.message ?? '', /HSN Code is already in the/);
        assert.equal(dropOnLineItems(cols, { kind: 'field', key: 'productName' }, { zone: 'cell', key: 'productName' }, registry).changed, false, 'the column’s own value');
    });

    it('moves a field from one cell to another, keeping its look; next to a heading it becomes a column', () => {
        const cols = columns();
        const styled: CellPart = { ...newCellPart('hsnCode', 'HSN: '), bold: true, color: 'accent' };
        cols.find((c) => c.key === 'productName')!.parts!.push(styled);
        dropOnLineItems(cols, { kind: 'part', columnKey: 'productName', partId: styled.id }, { zone: 'cell', key: 'quantity' }, registry);
        assert.deepEqual(partKeys(cols, 'productName'), ['description']);
        assert.deepEqual(cols.find((c) => c.key === 'quantity')?.parts, [styled]);
        dropOnLineItems(cols, { kind: 'part', columnKey: 'quantity', partId: styled.id }, { zone: 'column', key: 'quantity', side: 'after' }, registry);
        assert.equal(cols.find((c) => c.key === 'quantity')?.parts, undefined, 'its last part gone: no parts list left');
        assert.equal(keys(cols)[keys(cols).indexOf('quantity') + 1], 'hsnCode');
        // Description's own column already exists (hidden): the part leaves the cell and that column shows instead.
        const description = cols.find((c) => c.key === 'productName')!.parts![0];
        dropOnLineItems(cols, { kind: 'part', columnKey: 'productName', partId: description.id }, { zone: 'column', key: 'productName', side: 'after' }, registry);
        assert.equal(cols.find((c) => c.key === 'productName')?.parts, undefined);
        assert.equal(keys(cols).filter((k) => k === 'description').length, 1);
        assert.ok(visibleKeys(cols).includes('description'));
    });

    it('folds a column into another column’s cells: its heading becomes the label, its fields come along', () => {
        const cols = columns();
        dropOnLineItems(cols, { kind: 'field', key: 'hsnCode' }, { zone: 'column', key: 'quantity', side: 'before' }, registry);
        dropOnLineItems(cols, { kind: 'field', key: 'manufacturer' }, { zone: 'cell', key: 'hsnCode' }, registry);
        dropOnLineItems(cols, { kind: 'field', key: 'description' }, { zone: 'cell', key: 'hsnCode' }, registry);
        const result = dropOnLineItems(cols, { kind: 'column', key: 'hsnCode' }, { zone: 'cell', key: 'productName' }, registry);
        assert.deepEqual(result, { changed: true, focusKey: 'productName' });
        assert.equal(keys(cols).includes('hsnCode'), false);
        const parts = cols.find((c) => c.key === 'productName')?.parts ?? [];
        assert.deepEqual(
            parts.map((p) => [p.key, p.label]),
            [
                ['description', ''],
                ['hsnCode', 'HSN Code: '],
                ['manufacturer', ''],
            ],
            'Description was in both cells: printed once',
        );
    });

    it('refuses an unknown field as a column and a ninth field in a cell, changing nothing', () => {
        const cols = columns();
        const name = cols.find((c) => c.key === 'productName')!;
        name.parts = [newCellPart('productCustom.gone')];
        const before = JSON.stringify(cols);
        const unknown = dropOnLineItems(cols, { kind: 'part', columnKey: 'productName', partId: name.parts[0].id }, { zone: 'column', key: 'quantity', side: 'before' }, registry);
        assert.equal(unknown.changed, false);
        assert.match(unknown.message ?? '', /not a line-item field any more/);
        assert.equal(JSON.stringify(cols), before);

        name.parts = Array.from({ length: MAX_CELL_PARTS }, (_, i) => newCellPart(['description', 'note', 'hsnCode', 'productCode', 'manufacturer', 'productType', 'productCategory', 'discount'][i]));
        const full = dropOnLineItems(cols, { kind: 'field', key: 'taxRate' }, { zone: 'cell', key: 'productName' }, registry);
        assert.equal(full.changed, false);
        assert.match(full.message ?? '', /up to 8 more fields/);
        assert.equal(dropOnLineItems(cols, { kind: 'column', key: 'quantity' }, { zone: 'cell', key: 'productName' }, registry).changed, false);
        assert.ok(keys(cols).includes('quantity'), 'a refused fold keeps the column');
    });

    it('ignores a drop on a column the table no longer has', () => {
        const cols = columns();
        assert.deepEqual(dropOnLineItems(cols, { kind: 'field', key: 'hsnCode' }, { zone: 'cell', key: 'gone' }, registry), { changed: false });
    });
});
