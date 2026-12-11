import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, createBlock, createSection, diffDocuments, rich, type BlockOf, type PdfDocument } from './index.js';

const title = (text: string): BlockOf<'title'> => {
    const block = createBlock('title', QUOTATION_FACTORY);
    block.props.content = rich([text]);
    return block;
};

function baseDoc(): PdfDocument {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.header = [createSection([100], [[title('Nandini Infosys')]])];
    doc.body = [createSection([50, 50], [[title('Quotation'), createBlock('field', QUOTATION_FACTORY)], [createBlock('address', QUOTATION_FACTORY)]]), createSection([100], [[createBlock('lineItems', QUOTATION_FACTORY)]])];
    doc.footer = [createSection([100], [[createBlock('pageNumber', QUOTATION_FACTORY)]])];
    return doc;
}

const clone = (doc: PdfDocument): PdfDocument => JSON.parse(JSON.stringify(doc)) as PdfDocument;
const brief = (doc: PdfDocument, next: PdfDocument) => diffDocuments(doc, next).map((c) => `${c.area} ${c.kind} ${c.label}${c.detail ? ` (${c.detail})` : ''}`);

describe('diffDocuments (version compare, CRM-367)', () => {
    it('finds nothing between a document and its copy', () => {
        const doc = baseDoc();
        assert.deepEqual(diffDocuments(doc, clone(doc)), []);
    });

    it('lists page and theme settings with their old and new values', () => {
        const doc = baseDoc();
        const next = clone(doc);
        next.page.margins.top = 25;
        next.page.headerOn = 'firstPage';
        next.theme.accentColor = '#9333ea';
        next.theme.fontSize = 11;
        next.theme.logoAssetKey = 'logo-2';
        next.theme.fonts = { body: 'inter', heading: 'merriweather' };
        next.theme.letterhead = { assetKey: 'lh', pages: 'all' };
        next.theme.watermark = { text: 'COPY', opacityPct: 10, sizePt: 100, angle: 30 };
        assert.deepEqual(brief(doc, next), [
            `Page changed Top margin (${doc.page.margins.top} mm → 25 mm)`,
            'Page changed Show header on (Every page → First page)',
            `Theme changed Accent colour (${doc.theme.accentColor} → #9333ea)`,
            `Theme changed Font size (${doc.theme.fontSize} pt → 11 pt)`,
            'Theme added Logo',
            'Theme changed Body font (Noto Sans → Inter)',
            'Theme changed Heading font (Same as body → Merriweather)',
            'Theme added Letterhead',
            'Theme added Watermark (“COPY”)',
        ]);
    });

    it('names added, removed and edited blocks and says where they are', () => {
        const doc = baseDoc();
        const next = clone(doc);
        const left = next.body[0].columns[0];
        left.blocks[0] = { ...(left.blocks[0] as BlockOf<'title'>), props: { ...(left.blocks[0] as BlockOf<'title'>).props, content: rich(['Proforma']) } };
        left.blocks.splice(1, 1); // the field
        next.body[1].columns[0].blocks.push(createBlock('totals', QUOTATION_FACTORY));
        next.body[1].columns[0].blocks[0].style = { padding: { top: 2, right: 0, bottom: 0, left: 0 } };
        assert.deepEqual(brief(doc, next), [
            'Body changed Title: Proforma (content)',
            'Body changed Line items (style)',
            'Body added Totals (in body section 2)',
            'Body removed Field (from body section 1, column 1)',
        ]);
    });

    it('reports a block moved to another column, and a section moved, without flagging the ones that only shifted', () => {
        const doc = baseDoc();
        const next = clone(doc);
        const [field] = next.body[0].columns[0].blocks.splice(1, 1);
        next.body[0].columns[1].blocks.unshift(field);
        next.body.reverse();
        assert.deepEqual(brief(doc, next), [
            'Body moved Section 2 (2 columns) (was section 1)',
            'Body moved Field (from body section 1, column 1 to body section 2, column 2)',
        ]);
    });

    it('reports added and removed sections once, not each of their blocks', () => {
        const doc = baseDoc();
        const next = clone(doc);
        next.body.splice(1, 1);
        next.footer.push(createSection([50, 50], [[title('Thank you')]]));
        assert.deepEqual(brief(doc, next), ['Body removed Section 2 (1 column)', 'Footer added Section 2 (2 columns)']);
    });

    it('notices changed column widths and section styles', () => {
        const doc = baseDoc();
        const next = clone(doc);
        next.body[0].columns[0].widthPct = 60;
        next.body[0].columns[1].widthPct = 40;
        next.body[0].style = { background: '#f1f5f9' };
        assert.deepEqual(brief(doc, next), ['Body changed Section 1 (2 columns) (columns, style)']);
    });

    it('calls sections and blocks by the names an admin gave them, and reports a rename (CRM-403)', () => {
        const doc = baseDoc();
        const next = clone(doc);
        next.body[0].name = 'Parties';
        next.body[0].columns[1].blocks[0].name = 'Bill to';
        assert.deepEqual(brief(doc, next), ['Body changed Parties (section 1, 2 columns) (name)', 'Body changed Bill to (name)']);
        const moved = clone(next);
        moved.body.reverse();
        assert.deepEqual(brief(next, moved), ['Body moved Parties (section 2, 2 columns) (was section 1)']);
    });

    it('compares the blocks inside a Columns block one by one, and the block itself by its columns (CRM-404)', () => {
        const plain = baseDoc();
        const doc = clone(plain);
        const group = createBlock('columns', QUOTATION_FACTORY);
        group.props.columns[0].blocks = [title('Bank'), createBlock('bankDetails', QUOTATION_FACTORY)];
        doc.body[1].columns[0].blocks.push(group);
        assert.deepEqual(brief(plain, doc), ['Body added Columns (in body section 2)'], 'a new Columns block is listed once, with its blocks');

        const next = clone(doc);
        const columns = (next.body[1].columns[0].blocks[1] as BlockOf<'columns'>).props.columns;
        columns[0].widthPct = 70;
        columns[1].widthPct = 30;
        columns[1].style = { background: '#f1f5f9' };
        columns[0].blocks.reverse();
        columns[1].blocks.push(next.body[0].columns[0].blocks.pop() as BlockOf<'field'>, createBlock('signature', QUOTATION_FACTORY));
        (columns[0].blocks[1] as BlockOf<'title'>).props.level = 2;
        assert.deepEqual(brief(doc, next), [
            'Body changed Columns (columns, column style)',
            'Body moved Title: Bank (within its column)',
            'Body changed Title: Bank (level)',
            'Body moved Field (from body section 1, column 1 to body section 2 › Columns, column 2)',
            'Body added Signature (in body section 2 › Columns, column 2)',
        ]);

        const emptied = clone(next);
        (emptied.body[1].columns[0].blocks[1] as BlockOf<'columns'>).props.columns[1].blocks.pop();
        assert.deepEqual(brief(next, emptied), ['Body removed Signature (from body section 2 › Columns, column 2)']);
        emptied.body[1].columns[0].blocks.pop();
        assert.deepEqual(brief(next, emptied), ['Body removed Columns (from body section 2)'], 'a deleted Columns block is listed once, with its blocks');
    });
});
