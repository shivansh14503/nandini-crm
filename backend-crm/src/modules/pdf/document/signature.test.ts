import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, collectDocumentAssetKeys, collectRecordAssetKeys, createBlock, createSection, DEFAULT_THEME, renderBlock } from './index.js';

describe("Signature block: the sales person's signature (CRM-428)", () => {
    const ctx = { salesPerson: { fullName: 'Priya Sharma', signatureAssetKey: 'signature-priya-1a2b' } };
    const assetSrc = (key: string) => `data:image/png;base64,${key}`;

    it("prints the record's sales person's signature, or blank space when they have none", () => {
        const block = createBlock('signature', QUOTATION_FACTORY);
        block.props.source = 'salesPerson';
        block.props.assetKey = 'old-upload';
        assert.match(renderBlock(block, ctx, DEFAULT_THEME, { mode: 'pdf', assetSrc }), /<img src="data:image\/png;base64,signature-priya-1a2b"/);
        const none = { salesPerson: { fullName: 'Ravi', signatureAssetKey: '' } };
        assert.doesNotMatch(renderBlock(block, none, DEFAULT_THEME, { mode: 'pdf', assetSrc }), /<img|My Profile/);
        assert.match(renderBlock(block, none, DEFAULT_THEME, { mode: 'editor', assetSrc }), /The sales person’s signature \(My Profile\)/);
    });

    it('loads the sales person’s image per record, and the uploaded one with the template', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        const own = createBlock('signature', QUOTATION_FACTORY);
        own.props.assetKey = 'company-sign';
        const theirs = createBlock('signature', QUOTATION_FACTORY);
        Object.assign(theirs.props, { source: 'salesPerson', assetKey: 'left-over' });
        doc.footer = [createSection([50, 50], [[own], [theirs]])];
        assert.deepEqual(collectRecordAssetKeys(doc, ctx), ['signature-priya-1a2b']);
        assert.ok(collectDocumentAssetKeys(doc).includes('company-sign'));
        assert.ok(!collectDocumentAssetKeys(doc).includes('left-over'));
    });
});
