import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, createBlock, createSection } from './defaults.js';
import { diffDocuments } from './diff.js';
import { isColumnLocked, isLocked, lockedParts, lockViolation } from './locks.js';
import { documentSchema, type PdfDocument } from './schema.js';

/** Locked parts (CRM-430). The builder edits with immer; a deep copy stands in for it here. */

const produce = (doc: PdfDocument, recipe: (draft: PdfDocument) => void): PdfDocument => {
    const copy = structuredClone(doc);
    recipe(copy);
    return copy;
};

/** Body: a section with a title and a Columns block (holding a text block), and a second plain section. */
function sample(): PdfDocument {
    const doc = blankDocument(QUOTATION_FACTORY);
    const inner = createBlock('text', QUOTATION_FACTORY);
    const columns = createBlock('columns', QUOTATION_FACTORY);
    columns.props.columns[0].blocks.push(inner);
    doc.body = [createSection([100], [[createBlock('title', QUOTATION_FACTORY), columns]]), createSection([50, 50])];
    return documentSchema.parse(doc);
}
const ids = (doc: PdfDocument) => {
    const [title, columns] = doc.body[0].columns[0].blocks;
    if (columns.type !== 'columns') throw new Error('expected a Columns block');
    return { section: doc.body[0].id, title: title.id, columns: columns.id, inner: columns.props.columns[0].blocks[0].id, innerColumn: columns.props.columns[0].id, other: doc.body[1].id };
};

describe('locked parts (CRM-430)', () => {
    it('is optional in the schema and kept when set', () => {
        const doc = sample();
        doc.body[0].locked = true;
        assert.equal(documentSchema.parse(doc).body[0].locked, true);
        assert.equal('locked' in documentSchema.parse(sample()).body[0], false);
    });

    it('a lock covers what is inside', () => {
        const doc = sample();
        const id = ids(doc);
        assert.equal(isLocked(doc, id.inner), false);
        const columns = doc.body[0].columns[0].blocks[1];
        columns.locked = true;
        assert.deepEqual([isLocked(doc, id.columns), isLocked(doc, id.inner), isLocked(doc, id.title), isColumnLocked(doc, id.innerColumn)], [true, true, false, true]);
        doc.body[0].locked = true;
        assert.equal(isLocked(doc, id.title), true);
        assert.deepEqual(
            lockedParts(doc).map((p) => p.id),
            [id.section],
            'only the outermost',
        );
    });

    it('refuses edits that change or remove a locked part, and allows everything else', () => {
        const before = produce(sample(), (d) => {
            d.body[0].columns[0].blocks[0].locked = true;
        });
        const title = before.body[0].columns[0].blocks[0];
        // Changing it, or something about it
        assert.equal(lockViolation(before, produce(before, (d) => void (d.body[0].columns[0].blocks[0].style.padding = { top: 1, right: 0, bottom: 0, left: 0 }))), 'Title: Title');
        // Deleting it, or the section around it
        assert.equal(lockViolation(before, produce(before, (d) => void d.body[0].columns[0].blocks.splice(0, 1))), 'Title: Title');
        assert.equal(lockViolation(before, produce(before, (d) => void d.body.splice(0, 1))), 'Title: Title');
        // Unlocking it; moving the section it sits in; editing something else
        assert.equal(lockViolation(before, produce(before, (d) => void delete d.body[0].columns[0].blocks[0].locked)), null);
        assert.equal(lockViolation(before, produce(before, (d) => void d.body.reverse())), null);
        assert.equal(lockViolation(before, produce(before, (d) => void (d.page.margins.top += 1))), null);
        assert.equal(lockViolation(before, before), null);
        assert.equal(title.locked, true);
    });

    it('a locked section refuses changes to the blocks in it', () => {
        const before = produce(sample(), (d) => {
            d.body[0].locked = true;
        });
        const after = produce(before, (d) => {
            const columns = d.body[0].columns[0].blocks[1];
            if (columns.type === 'columns') columns.props.columns[0].blocks = [];
        });
        assert.equal(lockViolation(before, after), 'Section 1');
        // A block added into it changes it too.
        assert.equal(lockViolation(before, produce(before, (d) => void d.body[0].columns[0].blocks.push(createBlock('divider', QUOTATION_FACTORY)))), 'Section 1');
    });

    it('version comparisons list locking and unlocking', () => {
        const before = sample();
        const after = produce(before, (d) => {
            d.body[0].locked = true;
            d.body[0].columns[0].blocks[0].locked = true;
        });
        const changes = diffDocuments(before, after).map((c) => c.detail ?? '');
        assert.ok(changes.some((detail) => detail.includes('locked')), JSON.stringify(changes));
        assert.ok(diffDocuments(after, before).some((c) => (c.detail ?? '').includes('unlocked')));
    });
});
