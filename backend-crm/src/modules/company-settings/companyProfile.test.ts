import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderEmailTemplate, EMAIL_TEMPLATES } from '../email/email.templates.js';
import { collectDocumentAssetKeys, renderDocument } from '../pdf/document/index.js';
import { COMPANY_LOGO_ASSET_KEY, withCompanyLogo } from '../pdf/pdfRender.service.js';
import { classicTemplate } from '../pdf/systemTemplates/classic.js';
import { companyLogoUrl } from './companySettings.service.js';
import { companyLogoUploadSchema, saveCompanySettingsSchema } from './companySettings.validator.js';

const LOGO = 'data:image/png;base64,iVBORw0KGgo=';

describe('company profile (ORG-01)', () => {
    it('takes a financial year start month of 1-12 only', () => {
        assert.deepEqual(saveCompanySettingsSchema.parse({ fyStartMonth: 4 }), { fyStartMonth: 4 });
        for (const bad of [0, 13, 4.5, '4', null]) assert.equal(saveCompanySettingsSchema.safeParse({ fyStartMonth: bad }).success, false, String(bad));
    });

    it('takes a PNG, JPEG or WebP logo, no key', () => {
        const ok = companyLogoUploadSchema.parse({ fileName: 'logo.png', mimeType: 'image/png', data: 'iVBORw0KGgo=', key: 'x' });
        assert.equal('key' in ok, false);
        assert.equal(companyLogoUploadSchema.safeParse({ fileName: 'logo.svg', mimeType: 'image/svg+xml', data: 'PHN2Zz4=' }).success, false);
    });

    it('versions the logo address by its upload time', () => {
        assert.equal(companyLogoUrl('2026-12-08T06:00:00.000Z'), `/api/public/company/logo?v=${Date.parse('2026-12-08T06:00:00.000Z')}`);
    });

    it('prints the company logo in a PDF without a logo of its own', () => {
        const document = classicTemplate.build();
        assert.equal(document.theme.logoAssetKey, undefined);
        const printed = withCompanyLogo(document, LOGO);
        assert.equal(printed.theme.logoAssetKey, COMPANY_LOGO_ASSET_KEY);
        assert.ok(collectDocumentAssetKeys(printed).includes(COMPANY_LOGO_ASSET_KEY));
        const html = renderDocument(printed, {} as never, { mode: 'pdf', assetSrc: (key) => (key === COMPANY_LOGO_ASSET_KEY ? LOGO : null) }).body;
        assert.ok(html.includes(LOGO), 'the logo block shows the company logo');
        assert.equal(document.theme.logoAssetKey, undefined, 'the template itself is unchanged');
    });

    it('keeps a template logo, and prints none without a company logo', () => {
        const own = { ...classicTemplate.build(), theme: { ...classicTemplate.build().theme, logoAssetKey: 'logo-acme-abc123' } };
        assert.equal(withCompanyLogo(own, LOGO), own);
        const plain = classicTemplate.build();
        assert.equal(withCompanyLogo(plain, ''), plain);
    });

    it('shows the logo in email headers only from an http(s) address', () => {
        const def = EMAIL_TEMPLATES.security_alert;
        const vars = { firstName: 'Mona', title: 'Test' };
        const withLogo = renderEmailTemplate(def, def.defaults, vars, { logoUrl: 'https://crm.example.com/api/public/company/logo?v=1' }).html;
        assert.ok(withLogo.includes('<img src="https://crm.example.com/api/public/company/logo?v=1"'));
        assert.equal(renderEmailTemplate(def, def.defaults, vars, { logoUrl: 'javascript:alert(1)' }).html.includes('<img'), false);
        assert.equal(renderEmailTemplate(def, def.defaults, vars).html.includes('<img'), false);
    });
});
