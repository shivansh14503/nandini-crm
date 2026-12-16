import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import { buildPdfRenderInput } from './document.js';
import { blankDocument, createBlock, createSection, fillInfoText, pdfInfoOf, preflight, renderDocument, validateDocumentRefs, type PdfDocument } from './document/index.js';
import { buildFieldRegistry } from './fieldRegistry.js';
import { finishPdf, PDF_CREATOR } from './finishPdf.js';
import { registryRefs } from './pdfTemplate.service.js';
import { swapPages } from './renderer/pageFooters.js';
import { QUOTATION_FACTORY } from './systemTemplates/types.js';

const ctx = { quotation: { code: 'QT-00042' }, contract: { contractNumber: 'CTR-7' }, customer: { organizationName: 'Shree Ganesh Textiles' }, company: { companyName: 'Nandini Infosys' } };

describe('PDF document properties (CRM-434)', () => {
    it('prints the module defaults and the file name as the title when the template sets none (CRM-578)', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        assert.deepEqual(pdfInfoOf(doc, 'QUOTATION', ctx, 'QT-00042_shree-ganesh-textiles'), { title: 'QT-00042_shree-ganesh-textiles', author: 'Nandini Infosys' });
        assert.deepEqual(pdfInfoOf(doc, 'CONTRACT', ctx, 'Shree Ganesh {Textiles} - CTR-7'), { title: 'Shree Ganesh {Textiles} - CTR-7', author: 'Nandini Infosys' });
        // A preview on sample data has no file name.
        assert.deepEqual(pdfInfoOf(doc, 'QUOTATION', ctx), { author: 'Nandini Infosys' });
    });

    it("keeps the template's own title over the file name, and falls back to it when that title prints empty", () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        doc.theme.pdfInfo = { title: 'Offer {quotation.code}' };
        assert.equal(pdfInfoOf(doc, 'QUOTATION', ctx, 'QT-00042_shree-ganesh-textiles').title, 'Offer QT-00042');
        doc.theme.pdfInfo = { title: '{customer.mailingName}' };
        assert.equal(pdfInfoOf(doc, 'QUOTATION', ctx, 'QT-00042_shree-ganesh-textiles').title, 'QT-00042_shree-ganesh-textiles');
    });

    it("fills the template's own texts and drops what an empty field leaves behind", () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        doc.theme.pdfInfo = { title: '{quotation.code} · {customer.mailingName} · Offer', subject: 'Offer for {customer.organizationName}', author: '' };
        assert.deepEqual(pdfInfoOf(doc, 'QUOTATION', ctx), { title: 'QT-00042 · Offer', subject: 'Offer for Shree Ganesh Textiles' });
        assert.equal(fillInfoText('· {customer.mailingName} - ', ctx), '');
    });

    it('refuses unknown fields', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        doc.theme.pdfInfo = { title: '{quotation.nope}' };
        const issues = validateDocumentRefs(doc, registryRefs(buildFieldRegistry('QUOTATION', { record: [], product: [] })));
        assert.deepEqual(issues, [{ path: ['theme', 'pdfInfo', 'title'], message: 'PDF title: unknown field "quotation.nope".' }]);
    });

    it('writes the properties into the PDF and keeps the letterhead pass optional', async () => {
        const blank = await PDFDocument.create();
        blank.addPage();
        const out = await PDFDocument.load(await finishPdf(Buffer.from(await blank.save()), { letterhead: null, info: { title: 'Quotation QT-1', author: 'Nandini Infosys', subject: 'Offer' } }));
        assert.equal(out.getTitle(), 'Quotation QT-1');
        assert.equal(out.getAuthor(), 'Nandini Infosys');
        assert.equal(out.getSubject(), 'Offer');
        assert.equal(out.getCreator(), PDF_CREATOR);
    });
});

describe('PDF bookmarks (CRM-434)', () => {
    const withTitle = (bookmark: boolean): PdfDocument => {
        const doc = blankDocument(QUOTATION_FACTORY);
        const title = createBlock('title', QUOTATION_FACTORY);
        if (bookmark) title.props.bookmark = true;
        title.props.level = 2;
        doc.body = [createSection([100], [[title]])];
        return doc;
    };

    it('makes a bookmarked Title a heading for the outline, and asks Chromium for one', () => {
        assert.match(renderDocument(withTitle(true), ctx, { mode: 'pdf', assetSrc: () => null }).body, /<div role="heading" aria-level="2" style=/);
        assert.doesNotMatch(renderDocument(withTitle(false), ctx, { mode: 'pdf', assetSrc: () => null }).body, /role="heading"/);
        assert.equal(buildPdfRenderInput(withTitle(true), ctx, () => null, 'T').outline, true);
        assert.equal('outline' in buildPdfRenderInput(withTitle(false), ctx, () => null, 'T'), false);
    });

    it('keeps bookmarks working on a page swapped in for its own footer', async () => {
        const make = async (withOutline: boolean) => {
            const doc = await PDFDocument.create();
            doc.addPage();
            doc.addPage();
            if (withOutline) {
                const item = doc.context.obj({ Title: PDFString.of('Terms'), Dest: [doc.getPage(0).ref, PDFName.of('XYZ'), PDFNumber.of(0), PDFNumber.of(800), PDFNumber.of(0)] });
                const itemRef = doc.context.register(item);
                const outlines = doc.context.register(doc.context.obj({ Type: 'Outlines', First: itemRef, Last: itemRef, Count: 1 }));
                item.set(PDFName.of('Parent'), outlines);
                doc.catalog.set(PDFName.of('Outlines'), outlines);
            }
            return doc.save();
        };
        const swapped = await swapPages(await make(true), [{ index: 0, pdf: await make(false) }]);
        assert.ok(swapped);
        const doc = await PDFDocument.load(swapped);
        const item = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict).lookup(PDFName.of('First'), PDFDict);
        assert.equal(item.lookup(PDFName.of('Dest'), PDFArray).get(0), doc.getPage(0).ref);
    });
});

describe('PDF bookmarks in the Check panel (CRM-434)', () => {
    it('warns about a bookmarked title in the header', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        const title = createBlock('title', QUOTATION_FACTORY);
        title.props.bookmark = true;
        doc.header = [createSection([100], [[title]])];
        const refs = registryRefs(buildFieldRegistry('QUOTATION', { record: [], product: [] }));
        assert.ok(preflight(doc, refs).some((issue) => issue.severity === 'warning' && issue.part?.id === title.id && /left out/.test(issue.message)));
    });
});
