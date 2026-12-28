import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { code128Svg, code128Symbols, codeFieldPaths, createBlock, createSection, blankDocument, preflight, qrSvg, renderBlock, codeText, DEFAULT_THEME, validateDocumentRefs, type RegistryRefs } from './index.js';

// Decoded with zxing / jsQR while building (CRM-425): these encodings scan back to their text.
describe('QR codes and barcodes (CRM-425)', () => {
    it('encodes Code 128 in set B, and runs of digits in set C', () => {
        assert.deepEqual(code128Symbols('PJJ123C'), [104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
        assert.deepEqual(code128Symbols('1234567890'), [105, 12, 34, 56, 78, 90, 85, 106]);
        // B, then C for the last four digits; an odd run keeps its first digit in B.
        assert.deepEqual(code128Symbols('QT-00042')!.slice(0, 8), [104, 49, 52, 13, 16, 99, 0, 42]);
        assert.deepEqual(code128Symbols('x12345')!.slice(0, 5), [104, 88, 17, 99, 23]);
        assert.equal(code128Symbols('₹5'), null);
        assert.equal(code128Svg('', 40, 10, '#000'), null);
    });

    it('draws sized SVG, and refuses a QR code past its capacity', () => {
        const qr = qrSvg('QT-00042 ₹', 24, '#0f766e')!;
        assert.match(qr, /^<svg [^>]*viewBox="0 0 29 29" width="24mm" height="24mm"/);
        assert.match(qr, /fill="#0f766e"/);
        assert.equal(qrSvg('x'.repeat(3000), 24, '#000'), null);
        assert.match(code128Svg('QT-00042', 50, 12, '#000')!, /width="50mm" height="12mm" preserveAspectRatio="none"/);
    });

    it('fills fields in as data and prints the code, its text, or nothing', () => {
        const ctx = { quotation: { code: 'QT-1', validUntil: '05 Dec 2026' }, totals: { grandTotalFormatted: '₹1,20,000.50' }, raw: { 'quotation.validUntil': { kind: 'date', value: '2026-12-05' }, 'totals.grandTotalFormatted': { kind: 'amount', value: 120000.5 } } };
        assert.deepEqual(codeFieldPaths('{quotation.code}|{totals.grandTotal}|{quotation.code}'), ['quotation.code', 'totals.grandTotal']);
        assert.equal(codeText(' am={totals.grandTotalFormatted}&d={quotation.validUntil}&n={quotation.code}&x={quotation.nope} ', ctx), 'am=120000.5&d=2026-12-05&n=QT-1&x=');
        const block = createBlock('code', QUOTATION_FACTORY);
        Object.assign(block.props, { kind: 'code128', showText: true, align: 'center' });
        const pdf = { mode: 'pdf' as const, assetSrc: () => null };
        assert.match(renderBlock(block, ctx, DEFAULT_THEME, pdf), /text-align:center"><div [^>]*><svg [^]*<\/svg><div [^>]*>QT-1<\/div>/);
        block.props.value = '{quotation.nope}';
        assert.equal(renderBlock(block, ctx, DEFAULT_THEME, pdf), '');
        assert.match(renderBlock(block, ctx, DEFAULT_THEME, { ...pdf, mode: 'editor' }), /Barcode: nothing to encode/);
        block.props.value = 'Nº {quotation.code}';
        assert.match(renderBlock(block, ctx, DEFAULT_THEME, { ...pdf, mode: 'editor' }), /use a QR code/);
    });

    it('encodes what the fields fill into a link, and spaces typed in it (CRM-748)', () => {
        const ctx = {
            company: { companyName: 'Rao & Sons / #1 Pvt. Ltd.', website: 'www.rao.in/shop', bank: { upiId: 'rao.143@okbank' } },
            quotation: { code: 'QT/26-27/042 ' },
            customer: { name: 'श्री ₹ 50%', cut: 'A\uD83D', email: 'a+b@rao.in' },
            totals: { grandTotalFormatted: '₹1,20,000.50' },
            raw: { 'totals.grandTotalFormatted': { kind: 'amount', value: 120000.5 } },
        };
        const upi = codeText('upi://pay?pa={company.bank.upiId}&pn={company.companyName}&am={totals.grandTotalFormatted}&cu=INR&tn=Advance for {quotation.code}', ctx);
        assert.equal(upi, 'upi://pay?pa=rao.143@okbank&pn=Rao%20%26%20Sons%20%2F%20%231%20Pvt.%20Ltd.&am=120000.5&cu=INR&tn=Advance%20for%20QT%2F26-27%2F042');
        assert.deepEqual(Object.fromEntries(new URL(upi).searchParams), { pa: 'rao.143@okbank', pn: 'Rao & Sons / #1 Pvt. Ltd.', am: '120000.5', cu: 'INR', tn: 'Advance for QT/26-27/042' });
        // Typed encoding is kept, a line break is dropped, and a field giving the address keeps its slashes.
        assert.equal(codeText(' https://{company.website}/q/{quotation.code}?a=x%20y\n&n={customer.name} ', ctx), 'https://www.rao.in/shop/q/QT%2F26-27%2F042?a=x%20y&n=%E0%A4%B6%E0%A5%8D%E0%A4%B0%E0%A5%80%20%E2%82%B9%2050%25');
        assert.equal(codeText('mailto:{customer.email}?subject={quotation.code}', ctx), 'mailto:a%2Bb@rao.in?subject=QT%2F26-27%2F042');
        assert.equal(codeText('https://rao.in/{customer.cut}', ctx), 'https://rao.in/A%EF%BF%BD');
        // Not links: as they are.
        assert.equal(codeText('Quote: {quotation.code}| {company.companyName}', ctx), 'Quote: QT/26-27/042 | Rao & Sons / #1 Pvt. Ltd.');
        assert.equal(codeText('{company.website}', ctx), 'www.rao.in/shop');
    });

    it('checks the fields it names and warns about text a barcode cannot hold', () => {
        const block = createBlock('code', QUOTATION_FACTORY);
        const doc = blankDocument(QUOTATION_FACTORY);
        doc.body = [createSection([100], [[createBlock('lineItems', QUOTATION_FACTORY), block]])];
        block.props.value = 'pay {quotation.nope}';
        const refs: RegistryRefs = { fieldTypes: new Map([['quotation.code', 'text']]), lineItemColumnKeys: new Set(QUOTATION_FACTORY.lineItemColumns.map((c) => c.key)) } as RegistryRefs;
        assert.deepEqual(validateDocumentRefs(doc, refs).map((i) => i.message), ['Unknown field "quotation.nope".']);
        Object.assign(block.props, { kind: 'code128', value: 'Nº {quotation.code}' });
        assert.deepEqual(preflight(doc, refs).map((i) => i.message), ['A barcode takes only plain letters, digits and symbols: use a QR code for this text.']);
    });
});
