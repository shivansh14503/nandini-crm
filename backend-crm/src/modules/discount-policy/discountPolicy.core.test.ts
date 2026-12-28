import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../company-formats/core/displayFormats.js';
import type { DiscountBenefit } from '../shared/discountBenefit.js';
import { defaultDiscountPolicy, discountBreaches } from './discountPolicy.core.js';
import { discountPolicySchema } from './discountPolicy.setting.js';

const WITHIN: DiscountBenefit = { productsOver: [], overBy: 0, permissibleLimit: 20_000, actualBenefit: 17_000, productDiscount: 13_000, commission: 4_000, lumpSumDiscount: 0 };
const GOLD = { index: 0, productName: 'Gold', discountPercent: 12.5, discountAmount: 12_500.5, permissiblePercent: 10, permissibleAmount: 10_000 };
const breaches = (patch: Partial<DiscountBenefit>) => discountBreaches({ ...WITHIN, ...patch }, DEFAULT_DISPLAY_FORMATS);

describe('the discount policy setting (CRM-696)', () => {
    const on = { ...defaultDiscountPolicy(), enabled: true, defaultPercent: 10 };
    const messages = (value: unknown) => discountPolicySchema.safeParse(value).error?.issues.map((issue) => [issue.path.join('.'), issue.message]) ?? [];

    it('ships off, without a percentage of its own', () => {
        assert.deepEqual(messages(defaultDiscountPolicy()), []);
        assert.equal(defaultDiscountPolicy().enabled, false);
        assert.equal(defaultDiscountPolicy().defaultPercent, null);
    });

    it('is switched on only with a percentage and a check', () => {
        assert.deepEqual(messages(on), []);
        assert.deepEqual(messages({ ...on, defaultPercent: null }), [['defaultPercent', 'Enter the default permissible discount before you switch the policy on.']]);
        assert.deepEqual(messages({ ...on, checkProducts: false }), []);
        assert.deepEqual(messages({ ...on, checkProducts: false, checkCombined: false }), [['checkProducts', 'Pick at least one check, or switch the policy off.']]);
    });

    it('takes 0 to 100 with at most 2 decimals', () => {
        for (const percent of [0, 0.07, 12.35, 100]) assert.deepEqual(messages({ ...on, defaultPercent: percent }), [], String(percent));
        for (const percent of [-1, 100.5, 12.345]) assert.equal(messages({ ...on, defaultPercent: percent }).length, 1, String(percent));
    });
});

describe('what an approval process reads of the policy (CRM-696)', () => {
    it('finds nothing on a deal within it', () => {
        assert.deepEqual(breaches({}), {});
    });

    it('says which product is over, and which fields are Yes', () => {
        const found = breaches({ productsOver: [GOLD] });
        assert.deepEqual(Object.keys(found).sort(), ['discountPolicyBreach', 'discountProductBreach']);
        assert.deepEqual(found.discountProductBreach?.reasons, ['Gold: discount 12.5% (₹12,500.50) is over the permissible 10% (₹10,000)']);
        assert.deepEqual(found.discountPolicyBreach, found.discountProductBreach);
    });

    it('says what the combined benefit is made of, leaving out what is 0', () => {
        assert.deepEqual(breaches({ actualBenefit: 1_23_000, overBy: 1_03_000, lumpSumDiscount: 1_06_000 }).discountBenefitBreach?.reasons, [
            'Combined benefit ₹1,23,000 is ₹1,03,000 over the permissible limit of ₹20,000 (product discounts ₹13,000 + Commission ₹4,000 + Lump Sum Discount ₹1,06,000)',
        ]);
        assert.deepEqual(breaches({ actualBenefit: 21_000, overBy: 1_000, productDiscount: 21_000, commission: 0 }).discountBenefitBreach?.reasons, [
            'Combined benefit ₹21,000 is ₹1,000 over the permissible limit of ₹20,000 (product discounts ₹21,000)',
        ]);
    });

    it('keeps the same as figures, for the table of the approval popup (CRM-736)', () => {
        const found = breaches({ productsOver: [GOLD], actualBenefit: 23_000, overBy: 3_000, lumpSumDiscount: 6_000 }).discountPolicyBreach;
        assert.deepEqual(found?.over.map((o) => o.reason), found?.reasons);
        assert.deepEqual(
            found?.over.map(({ kind, productName, asked, permissible, overBy, askedPercent, permissiblePercent, parts }) => [kind, productName, asked, permissible, overBy, askedPercent, permissiblePercent, parts]),
            [
                ['product', 'Gold', 12_500.5, 10_000, 2_500.5, 12.5, 10, null],
                ['combined', '', 23_000, 20_000, 3_000, null, null, { productDiscount: 13_000, commission: 4_000, lumpSumDiscount: 6_000 }],
            ],
        );
    });

    it('gives the general field both checks, and other figures when one changes', () => {
        const both = breaches({ productsOver: [GOLD], overBy: 1, actualBenefit: 20_001 });
        assert.equal(both.discountPolicyBreach?.reasons.length, 2);
        assert.notEqual(both.discountPolicyBreach?.figures, breaches({ productsOver: [GOLD], overBy: 2, actualBenefit: 20_002 }).discountPolicyBreach?.figures);
        assert.notEqual(both.discountPolicyBreach?.figures, breaches({ productsOver: [{ ...GOLD, discountAmount: 13_000 }], overBy: 1, actualBenefit: 20_001 }).discountPolicyBreach?.figures);
    });
});
