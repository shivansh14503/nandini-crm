import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_SETTINGS, quotationSettingsSchema } from './quotationSettings.setting.js';
import { resolveQuotationSettings } from './quotationSettings.service.js';

const none = { pdfTemplateId: null, validationPeriodId: null, termsTemplateId: null, paymentTermsId: null };

describe('quotation settings', () => {
    it('defaults to Round Off on and no company defaults', () => {
        assert.deepEqual(QUOTATION_SETTINGS.defaultValue(), { roundOff: true, companies: {} });
        assert.ok(quotationSettingsSchema.safeParse(QUOTATION_SETTINGS.defaultValue()).success);
    });

    it('rejects unknown keys and blank ids', () => {
        assert.equal(quotationSettingsSchema.safeParse({ roundOff: true, companies: {}, extra: 1 }).success, false);
        assert.equal(quotationSettingsSchema.safeParse({ roundOff: true, companies: { c1: { ...none, foo: 'x' } } }).success, false);
        assert.equal(quotationSettingsSchema.safeParse({ roundOff: true, companies: { c1: { ...none, pdfTemplateId: ' ' } } }).success, false);
        assert.ok(quotationSettingsSchema.safeParse({ roundOff: false, companies: { c1: { ...none, pdfTemplateId: 't1' } } }).success);
    });

    it('resolves stored ids to current option values and drops what is gone', () => {
        const companies = [
            { id: 'c1', companyName: 'Nandini Infosystems', isActive: true },
            { id: 'c2', companyName: 'Branch', isActive: true },
            { id: 'c3', companyName: 'Closed', isActive: false },
            { id: 'c4', companyName: 'Stale', isActive: true },
        ];
        const optionValues = new Map([
            ['validationPeriod', new Map([['vp15', '15 Days']])],
            ['termsAndCondition', new Map([['tStd', 'Standard Terms & Conditions']])],
            ['paymentTerms', new Map([['p100', '100% Advance']])],
        ]);
        const result = resolveQuotationSettings(
            {
                roundOff: false,
                companies: {
                    c1: { pdfTemplateId: 't1', validationPeriodId: 'vp15', termsTemplateId: 'tStd', paymentTermsId: 'p100' },
                    c2: { ...none, paymentTermsId: 'p100' },
                    c3: { ...none, pdfTemplateId: 't1' },
                    c4: { pdfTemplateId: 'tGone', validationPeriodId: 'vpGone', termsTemplateId: null, paymentTermsId: null },
                },
            },
            companies,
            optionValues,
            new Set(['t1']),
        );
        assert.equal(result.roundOff, false);
        assert.deepEqual(result.companies, [
            {
                companyId: 'c1',
                companyName: 'Nandini Infosystems',
                pdfTemplateId: 't1',
                validationPeriod: '15 Days',
                termsTemplate: 'Standard Terms & Conditions',
                paymentTerms: '100% Advance',
            },
            { companyId: 'c2', companyName: 'Branch', pdfTemplateId: null, validationPeriod: null, termsTemplate: null, paymentTerms: '100% Advance' },
        ]);
    });
});
