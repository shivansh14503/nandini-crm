import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { discountBenefit, permissiblePercent, type DiscountDeal, type DiscountLine, type DiscountRules } from './discountBenefit.js';

const RULES: DiscountRules = { defaultPercent: 10, checkProducts: true, checkCombined: true, countCommission: true, countLumpSum: true };
const line = (productName: string, grossAmount: number, discountAmount: number, product?: DiscountLine['product']): DiscountLine => ({ productName, grossAmount, discountAmount, product });
const EXEMPT = { maxDiscount: 'Exempted' };
const own = (maxDiscountPercent: number | string | null) => ({ maxDiscount: 'Own limit', maxDiscountPercent });

/** ₹1,00,000 at the default 10%, ₹50,000 at its own 20% and an exempted ₹40,000: the limit is 10,000 + 10,000. */
const deal = (patch: Partial<DiscountDeal> = {}): DiscountDeal => ({
    lines: [line('Gold', 100_000, 8_000), line('Cloud', 50_000, 5_000, own('20')), line('Training', 40_000, 30_000, EXEMPT)],
    commission: 'Yes',
    commissionAmount: 4_000,
    lumpSumDiscount: 0,
    ...patch,
});
const check = (d: DiscountDeal, rules: Partial<DiscountRules> = {}) => {
    const result = discountBenefit(d, { ...RULES, ...rules });
    assert.ok(result);
    return result;
};

describe('the discount policy checks (CRM-696)', () => {
    it('adds up the permissible limit and the actual benefit without the exempted products', () => {
        assert.deepEqual(check(deal()), {
            productsOver: [],
            overBy: 0,
            permissibleLimit: 20_000,
            actualBenefit: 17_000,
            productDiscount: 13_000,
            commission: 4_000,
            lumpSumDiscount: 0,
        });
    });

    it('is over the combined limit once Commission and Lump Sum Discount take the benefit past it, and not on it', () => {
        assert.equal(check(deal({ lumpSumDiscount: 3_000 })).overBy, 0);
        const over = check(deal({ lumpSumDiscount: 6_000 }));
        assert.equal(over.overBy, 3_000);
        assert.deepEqual(over.productsOver, []);
        assert.equal(check(deal({ lumpSumDiscount: 3_000.01 })).overBy, 0.01);
    });

    it('is over on one product even when the deal as a whole is within its limit', () => {
        const result = check(deal({ lines: [line('Gold', 100_000, 0), line('Silver', 10_000, 1_500)], commission: 'No' }));
        assert.equal(result.overBy, 0);
        assert.deepEqual(result.productsOver, [{ index: 1, productName: 'Silver', discountPercent: 15, discountAmount: 1_500, permissiblePercent: 10, permissibleAmount: 1_000 }]);
    });

    it('compares amounts to the paisa, so a discount exactly on its limit is within it', () => {
        // 7.7% of 333.33 is 25.66641: both sides round to 25.67.
        assert.deepEqual(check(deal({ lines: [line('Gold', 333.33, 25.67)], commission: 'No' }), { defaultPercent: 7.7 }).productsOver, []);
        assert.equal(check(deal({ lines: [line('Gold', 333.33, 25.68)], commission: 'No' }), { defaultPercent: 7.7 }).productsOver.length, 1);
    });

    it('counts a commission only with Commission Yes, and only what the admin lets count', () => {
        assert.equal(check(deal({ commission: 'No' })).actualBenefit, 13_000);
        assert.equal(check(deal({ commission: '' })).commission, 0);
        assert.equal(check(deal({ lumpSumDiscount: 6_000 }), { countCommission: false }).actualBenefit, 19_000);
        assert.equal(check(deal({ lumpSumDiscount: 6_000 }), { countLumpSum: false }).actualBenefit, 17_000);
        assert.equal(check(deal({ commissionAmount: null, lumpSumDiscount: null })).actualBenefit, 13_000);
    });

    it('runs only the checks that are on', () => {
        const both = deal({ lines: [line('Gold', 10_000, 2_000)] });
        assert.deepEqual([check(both).productsOver.length, check(both).overBy], [1, 5_000]);
        assert.deepEqual(check(both, { checkProducts: false }).productsOver, []);
        assert.equal(check(both, { checkCombined: false }).overBy, 0);
    });

    it('leaves a deal of exempted products a limit of 0: any commission or lump sum is over it', () => {
        const exempt = deal({ lines: [line('Training', 40_000, 40_000, EXEMPT)], commission: 'No' });
        assert.equal(check(exempt).overBy, 0);
        assert.equal(check({ ...exempt, lumpSumDiscount: 1 }).overBy, 1);
    });

    it('checks nothing without a default percentage', () => {
        assert.equal(discountBenefit(deal(), { ...RULES, defaultPercent: null }), null);
    });

    it('reads the permissible % of a product', () => {
        assert.equal(permissiblePercent(undefined, 10), 10);
        assert.equal(permissiblePercent({ maxDiscount: 'Follow the policy', maxDiscountPercent: 30 }, 10), 10);
        assert.equal(permissiblePercent(own(0), 10), 0);
        assert.equal(permissiblePercent(own(''), 10), 10);
        assert.equal(permissiblePercent(own(null), 10), 10);
        assert.equal(permissiblePercent(EXEMPT, 10), null);
    });

    it('the frontend copy is identical', () => {
        const here = path.dirname(fileURLToPath(import.meta.url));
        const backend = readFileSync(path.join(here, 'discountBenefit.ts'), 'utf8');
        const frontend = readFileSync(path.resolve(here, '../../../../frontend-crm/src/lib/line-items/discountBenefit.ts'), 'utf8');
        assert.equal(frontend, backend);
    });
});
