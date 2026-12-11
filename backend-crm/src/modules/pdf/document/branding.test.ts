import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveCompanySchema } from '../../company-settings/company.validator.js';
import { issuerBranding } from '../contexts/quotationContext.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, collectDocumentAssetKeys, createBlock, createSection, diffDocuments, documentSchema, renderDocument, withIssuerBranding, type PdfDocument } from './index.js';

function docWithSeal(): PdfDocument {
    const doc = blankDocument(QUOTATION_FACTORY);
    const logo = createBlock('image', QUOTATION_FACTORY);
    const seal = createBlock('image', QUOTATION_FACTORY);
    seal.props = { ...seal.props, source: 'seal', alt: 'Seal' };
    doc.theme.logoAssetKey = 'template-logo';
    doc.body = [createSection([50, 50], [[logo], [seal]])];
    return doc;
}

const BRANDING = { logoAssetKey: 'branch-logo', sealAssetKey: 'branch-seal', brandColor: '#aa0000' };
const assetSrc = (key: string) => `asset://${key}`;

describe('issuing company branding (CRM-417)', () => {
    it('puts the company’s logo, seal and colour in place of the template’s', () => {
        const doc = docWithSeal();
        const printed = withIssuerBranding(doc, BRANDING);
        assert.equal(printed.theme.logoAssetKey, 'branch-logo');
        assert.equal(printed.theme.sealAssetKey, 'branch-seal');
        assert.equal(printed.theme.accentColor, '#aa0000');
        assert.equal(doc.theme.logoAssetKey, 'template-logo', 'the template itself is untouched');
        assert.deepEqual(collectDocumentAssetKeys(printed).sort(), ['branch-logo', 'branch-seal']);
        const html = renderDocument(printed, {}, { mode: 'pdf', assetSrc }).body;
        assert.ok(html.includes('asset://branch-logo') && html.includes('asset://branch-seal'));
    });

    it('takes only what the company has, and nothing when the template keeps its own branding', () => {
        const doc = docWithSeal();
        const partial = withIssuerBranding(doc, { brandColor: '#aa0000' });
        assert.equal(partial.theme.logoAssetKey, 'template-logo');
        assert.equal(partial.theme.sealAssetKey, undefined);
        assert.equal(partial.theme.accentColor, '#aa0000');
        assert.equal(withIssuerBranding(doc, undefined), doc);
        assert.equal(withIssuerBranding(doc, {}), doc);
        doc.theme.ownBranding = true;
        assert.equal(withIssuerBranding(doc, BRANDING), doc);
    });

    it('prints no seal when neither the template nor the company has one', () => {
        const doc = docWithSeal();
        assert.ok(documentSchema.safeParse(JSON.parse(JSON.stringify(doc))).success);
        const pdf = renderDocument(doc, {}, { mode: 'pdf', assetSrc }).body;
        assert.ok(!pdf.includes('alt="Seal"'));
        const editor = renderDocument(doc, {}, { mode: 'editor', assetSrc }).body;
        assert.ok(editor.includes('Company seal'));
    });

    it('reads a company’s branding, leaving blank parts out', () => {
        assert.equal(issuerBranding(null), undefined);
        assert.equal(issuerBranding({ logoAssetKey: '', sealAssetKey: '', brandColor: '' }), undefined);
        assert.deepEqual(issuerBranding({ logoAssetKey: 'l', sealAssetKey: '', brandColor: '#aa0000' }), { logoAssetKey: 'l', brandColor: '#aa0000' });
    });

    it('accepts a company’s branding fields and refuses a colour that is not hex', () => {
        const base = { companyName: 'Nandini Infosystems' };
        const ok = saveCompanySchema.parse({ ...base, logoAssetKey: 'logo-a1', sealAssetKey: '', brandColor: '#1D4ED8' });
        assert.equal(ok.logoAssetKey, 'logo-a1');
        assert.equal(ok.sealAssetKey, undefined);
        assert.equal(ok.brandColor, '#1d4ed8');
        assert.ok(!saveCompanySchema.safeParse({ ...base, brandColor: 'blue' }).success);
        assert.ok(!saveCompanySchema.safeParse({ ...base, logoAssetKey: '../etc' }).success);
    });

    it('names seal and branding changes in a version compare', () => {
        const doc = docWithSeal();
        const next = JSON.parse(JSON.stringify(doc)) as PdfDocument;
        next.theme.sealAssetKey = 'seal-1';
        next.theme.ownBranding = true;
        assert.deepEqual(
            diffDocuments(doc, next).map((c) => `${c.kind} ${c.label}${c.detail ? ` (${c.detail})` : ''}`),
            ['added Seal', 'changed Logo, seal and accent colour (The issuing company’s → This template’s)'],
        );
    });
});
