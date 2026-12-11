import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, cloneSection, createBlock, createSection, rich } from './defaults.js';
import { diffDocuments } from './diff.js';
import { documentSchema, savedItemContentSchema, type Block, type PdfDocument, type SavedItemContent } from './schema.js';
import { applySyncedItem, itemContentOf, sameAsItem, syncedCopy, usesSyncedItem, withoutSyncLinks } from './synced.js';

/** Synced library items (CRM-431). */

const title = (text: string): Block => {
    const block = createBlock('title', QUOTATION_FACTORY);
    block.props.content = rich([text]);
    return block;
};
/** As the library stores it (read through its schema, like the document). */
const item = (text: string): SavedItemContent => savedItemContentSchema.parse({ kind: 'block', block: title(text) });

/** A body with a copy of item "i1" at the top level and one inside a Columns block. */
function sample(): PdfDocument {
    const doc = blankDocument(QUOTATION_FACTORY);
    const top = { ...title('Old'), synced: { itemId: 'i1', revision: 1 } };
    const nested = { ...title('Old'), synced: { itemId: 'i1', revision: 1 }, locked: true as const };
    const columns = createBlock('columns', QUOTATION_FACTORY);
    columns.props.columns[0].blocks.push(nested);
    doc.body = [createSection([100], [[top, columns, title('Plain')]])];
    return documentSchema.parse(doc);
}

describe('synced library items (CRM-431)', () => {
    it('keeps the link in the schema and copies of sections keep everything but ids', () => {
        const doc = sample();
        assert.deepEqual(doc.body[0].columns[0].blocks[0].synced, { itemId: 'i1', revision: 1 });
        const section = { ...doc.body[0], synced: { itemId: 's1', revision: 2 }, locked: true as const, pages: undefined };
        const copy = cloneSection(section);
        assert.notEqual(copy.id, section.id);
        assert.deepEqual([copy.synced, copy.locked], [{ itemId: 's1', revision: 2 }, true]);
    });

    it('puts new content into every copy, keeping each copy’s id and lock', () => {
        const doc = sample();
        const before = doc.body[0].columns[0].blocks;
        const { doc: next, count } = applySyncedItem(doc, 'i1', { content: item('New'), revision: 2 });
        assert.equal(count, 2);
        const [top, columns, plain] = next.body[0].columns[0].blocks;
        assert.equal(top.id, before[0].id);
        assert.deepEqual(top.synced, { itemId: 'i1', revision: 2 });
        assert.ok(sameAsItem(top, item('New')));
        assert.equal(columns.type === 'columns' && columns.props.columns[0].blocks[0].locked, true);
        assert.ok(columns.type === 'columns' && sameAsItem(columns.props.columns[0].blocks[0], item('New')));
        assert.equal(plain, before[2], 'other blocks untouched');
        assert.ok(sameAsItem(doc.body[0].columns[0].blocks[0], item('Old')), 'the original is untouched');
        assert.equal(applySyncedItem(doc, 'other', { content: item('New'), revision: 2 }).doc, doc);
        assert.deepEqual([usesSyncedItem(doc, 'i1'), usesSyncedItem(doc, 'other')], [true, false]);
    });

    it('compares with the library apart from ids, lock and link', () => {
        const part = syncedCopy(item('Same'), { id: 'b_x', locked: true }, { itemId: 'i1', revision: 3 });
        assert.equal(part.id, 'b_x');
        assert.ok(sameAsItem(part, item('Same')));
        assert.ok(!sameAsItem(part, item('Other')));
        const content = itemContentOf(part, 'block');
        assert.equal(content.kind === 'block' && 'synced' in content.block, false);
        assert.equal(content.kind === 'block' && 'locked' in content.block, false);
    });

    it('a library item never holds links', () => {
        const doc = sample();
        const stripped = withoutSyncLinks(doc.body[0]);
        assert.ok(!JSON.stringify(stripped).includes('itemId'));
    });

    it('version comparisons say when a part was linked or detached', () => {
        const before = sample();
        const after = structuredClone(before);
        delete after.body[0].columns[0].blocks[0].synced;
        assert.ok(diffDocuments(before, after).some((c) => (c.detail ?? '').includes('detached from the library')));
    });
});
