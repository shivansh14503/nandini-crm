import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createBlock, createSection, rich, sameAsItem, type Block, type PdfDocument } from './document/index.js';
import { pdfSavedItemService } from './pdfSavedItem.service.js';
import { pdfTemplateService } from './pdfTemplate.service.js';
import { QUOTATION_FACTORY } from './systemTemplates/types.js';
import { admin, baseDoc, httpError, restoreDelegates, setup } from './testing/templateDb.js';

/** "Update everywhere" for synced library items (CRM-431). */

const title = (text: string): Block => {
    const block = createBlock('title', QUOTATION_FACTORY);
    block.props.content = rich([text]);
    return block;
};
/** A design holding a copy of the item. */
const withCopy = (itemId: string, text = 'Terms v1'): PdfDocument => {
    const doc = baseDoc();
    doc.body.push(createSection([100], [[{ ...title(text), synced: { itemId, revision: 1 } }]]));
    return doc;
};
const copyIn = (doc: PdfDocument) => doc.body[1].columns[0].blocks[0];

describe('synced library items (CRM-431)', () => {
    let db: ReturnType<typeof setup>;
    beforeEach(() => {
        db = setup();
    });
    afterEach(() => {
        restoreDelegates();
        mock.restoreAll();
    });

    const saveItem = (synced = true) => pdfSavedItemService.create({ module: 'QUOTATION', name: 'Terms', content: { kind: 'block', block: { ...title('Terms v1'), synced: { itemId: 'x', revision: 9 } } }, synced }, admin);
    const template = (name: string, document: PdfDocument) => pdfTemplateService.create({ name, module: 'QUOTATION', description: '', document }, admin);

    it('saves a synced item without links of its own', async () => {
        const item = await saveItem();
        assert.deepEqual([item.synced, item.revision], [true, 1]);
        assert.equal(item.content.kind === 'block' && item.content.block.synced, undefined);
    });

    it('updates the item and every other template that uses it', async () => {
        const item = await saveItem();
        const sender = await template('Sender', withCopy(item.id));
        const other = await template('Other', withCopy(item.id));
        const unrelated = await template('Unrelated', baseDoc());
        // The other template also has a draft with the copy.
        const drafted = await pdfTemplateService.update(other.id, { version: other.version, document: { ...withCopy(item.id), page: { ...other.document.page, margins: { ...other.document.page.margins, top: 30 } } } }, admin);
        assert.equal(drafted.hasDraft, true);

        const result = await pdfSavedItemService.sync(item.id, { revision: 1, content: { kind: 'block', block: title('Terms v2') }, templateId: sender.id }, admin);
        assert.equal(result.item.revision, 2);
        assert.deepEqual(result.templates, [{ id: other.id, name: 'Other' }]);

        const now = await pdfTemplateService.get(other.id);
        assert.equal(now.publishedVersionNo, 2);
        assert.ok(sameAsItem(copyIn(now.document), result.item.content));
        assert.deepEqual(copyIn(now.document).synced, { itemId: item.id, revision: 2 });
        assert.equal(copyIn(now.document).id, copyIn(other.document).id, 'the copy keeps its id');
        assert.ok(now.draft && sameAsItem(copyIn(now.draft), result.item.content), 'the draft is updated too');
        assert.equal(db.versions.find((v) => v.templateId === other.id && v.versionNo === 2)?.note, 'Synced "Terms" from the library');
        assert.equal((await pdfTemplateService.get(sender.id)).publishedVersionNo, 1, 'the sender saves its own copy');
        assert.equal((await pdfTemplateService.get(unrelated.id)).publishedVersionNo, 1);
    });

    it('refuses an update from a stale copy, and items that are not synced', async () => {
        const item = await saveItem();
        await pdfSavedItemService.sync(item.id, { revision: 1, content: { kind: 'block', block: title('Terms v2') } }, admin);
        await assert.rejects(pdfSavedItemService.sync(item.id, { revision: 1, content: { kind: 'block', block: title('Terms v3') } }, admin), httpError(409, 'SYNC_CONFLICT'));
        const plain = await saveItem(false);
        await assert.rejects(pdfSavedItemService.sync(plain.id, { revision: 1, content: { kind: 'block', block: title('x') } }, admin), httpError(400));
        await assert.rejects(pdfSavedItemService.sync(item.id, { revision: 2, content: { kind: 'section', section: createSection([100]) } }, admin), httpError(400));
    });
});
