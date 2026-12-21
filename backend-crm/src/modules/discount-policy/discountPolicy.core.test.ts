import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { breachText, defaultDiscountPolicy, discountBreaches, discountFigures, hasLimits, hasOwnProductLimits, limitsFor, type DiscountLimits, type DiscountPolicy, type PolicyLine } from './discountPolicy.core.js';

const line = (patch: Partial<PolicyLine> = {}): PolicyLine => ({ productId: 'p1', productName: 'Tally Prime Gold', quantity: 2, rate: 1000, discount: 10, discountType: 'percentage', ...patch });
const LIMITS: DiscountLimits = { lineDiscountPercent: 10, lumpSumPercent: 5, belowMsp: false };
const MSP = new Map([['p1', 850]]);

describe('discount policy core (SAL-03)', () => {
    it('ships off, with no limits for anyone', () => {
        const policy = defaultDiscountPolicy();
        assert.equal(policy.enabled, false);
        assert.equal(hasLimits(limitsFor(policy, 3)), false);
    });

    it('a role with its own row follows it; everyone else follows the common limits', () => {
        const policy: DiscountPolicy = { ...defaultDiscountPolicy(), everyone: LIMITS, roles: [{ roleId: 7, lineDiscountPercent: null, lumpSumPercent: 20, belowMsp: true }] };
        assert.deepEqual(limitsFor(policy, 7), { lineDiscountPercent: null, lumpSumPercent: 20, belowMsp: true });
        assert.deepEqual(limitsFor(policy, 8), LIMITS);
        assert.deepEqual(limitsFor(policy, null), LIMITS);
    });

    it('works out each line discount as a % of its gross amount, for both discount types', () => {
        const figures = discountFigures([line(), line({ discount: 500, discountType: 'amount' })], 0, new Map());
        assert.deepEqual(figures.linePercents, [10, 25]);
    });

    it('works out the lump sum as a % of the Total Taxable Amount', () => {
        // Two lines of 2 × 1000 less 10% = 1800 each: 3600 taxable.
        assert.equal(discountFigures([line(), line()], 360, new Map()).lumpSumPercent, 10);
        assert.equal(discountFigures([], 100, new Map()).lumpSumPercent, 0);
    });

    it('finds lines whose rate after the discount is under the MSP, in rupees', () => {
        assert.deepEqual(discountFigures([line({ discount: 20 })], 0, MSP).belowMsp, [{ index: 0, name: 'Tally Prime Gold', netRate: 800 }]);
        assert.deepEqual(discountFigures([line({ discount: 15 })], 0, MSP).belowMsp, []);
        // A quotation in dollars at ₹80: 12 a unit less 10% = 10.80 = ₹864, above the MSP; less 20% = ₹768, below.
        assert.deepEqual(discountFigures([line({ rate: 12 })], 0, MSP, 80).belowMsp, []);
        assert.equal(discountFigures([line({ rate: 12, discount: 20 })], 0, MSP, 80).belowMsp.length, 1);
        // A line without a product, or a product without an MSP, is never below it.
        assert.deepEqual(discountFigures([line({ productId: '', discount: 90 }), line({ productId: 'p2', discount: 90 })], 0, MSP).belowMsp, []);
    });

    it('reports what is over the limits, with the field at fault', () => {
        const lines = [line(), line({ discount: 20 })];
        const breaches = discountBreaches(lines, discountFigures(lines, 400, MSP), LIMITS);
        assert.deepEqual(
            breaches.map((b) => [b.kind, b.path.join('.')]),
            [
                ['line', 'lineItems.1.discount'],
                ['lumpSum', 'lumpSumDiscount'],
                ['msp', 'lineItems.1.discount'],
            ],
        );
        assert.match(breaches[0].message, /up to 10% discount on a line item: Tally Prime Gold has 20%/);
        assert.equal(breachText(breaches), 'Line discount 20% on Tally Prime Gold (limit 10%); Lump Sum Discount 11.76% of the Total Taxable Amount (limit 5%); Tally Prime Gold is below its MSP');
    });

    it('nothing is over when the figures sit on the limits or there are none', () => {
        const lines = [line()];
        assert.deepEqual(discountBreaches(lines, discountFigures(lines, 90, MSP), LIMITS), []);
        const high = [line({ discount: 90 })];
        assert.deepEqual(discountBreaches(high, discountFigures(high, 100, MSP), { lineDiscountPercent: null, lumpSumPercent: null, belowMsp: true }), []);
    });

    it('with the saved record, only what the save made worse counts', () => {
        const saved = [line({ discount: 20 })];
        const before = { lines: saved, figures: discountFigures(saved, 200, MSP) };
        // Another field was edited: the 20% a manager gave, its lump sum and its below-MSP rate stay.
        assert.deepEqual(discountBreaches(saved, discountFigures(saved, 200, MSP), LIMITS, before), []);
        // Raised further: over again.
        const raised = [line({ discount: 25 })];
        assert.deepEqual(
            discountBreaches(raised, discountFigures(raised, 300, MSP), LIMITS, before).map((b) => b.kind),
            ['line', 'lumpSum', 'msp'],
        );
        // A new line over the limit counts even beside an old one.
        const added = [line({ discount: 20 }), line({ productId: 'p9', productName: 'Tally Server', discount: 15 })];
        assert.deepEqual(
            discountBreaches(added, discountFigures(added, 200, MSP), LIMITS, before).map((b) => b.path.join('.')),
            ['lineItems.1.discount'],
        );
    });

    describe('per-product Maximum Discount (CRM-669)', () => {
        const NONE: DiscountLimits = { lineDiscountPercent: null, lumpSumPercent: null, belowMsp: true };
        const server = (patch: Partial<PolicyLine> = {}) => line({ productId: 'p2', productName: 'Tally Server', ...patch });

        it('an Own limit replaces the role limit on its lines, stricter or looser', () => {
            const lines = [line({ discount: 8 }), server({ discount: 8 })];
            const products = new Map([['p1', 5]]);
            const breaches = discountBreaches(lines, discountFigures(lines, 0, new Map()), LIMITS, undefined, products);
            // p1 has its own 5%: 8% is over it, though the role allows 10%. p2 follows the role: 8% is fine.
            assert.deepEqual(breaches.map((b) => b.path.join('.')), ['lineItems.0.discount']);
            assert.match(breaches[0].message, /Tally Prime Gold can take up to 5% discount on a line item \(its own limit\): this line has 8%/);
            assert.equal(breachText(breaches), 'Line discount 8% on Tally Prime Gold (product limit 5%)');
            // Looser than the role: 25% is within its own 30%.
            const high = [line({ discount: 25 })];
            assert.deepEqual(discountBreaches(high, discountFigures(high, 0, new Map()), LIMITS, undefined, new Map([['p1', 30]])), []);
        });

        it('an Own limit applies even to a role without limits', () => {
            const lines = [line({ discount: 8 })];
            assert.equal(discountBreaches(lines, discountFigures(lines, 0, new Map()), NONE, undefined, new Map([['p1', 5]])).length, 1);
        });

        it('a No limit line is never over the policy, neither its discount nor its MSP', () => {
            const lines = [line({ discount: 60 }), server({ discount: 60 })];
            const breaches = discountBreaches(lines, discountFigures(lines, 0, new Map([['p1', 850], ['p2', 850]])), LIMITS, undefined, new Map([['p1', null]]));
            assert.deepEqual(
                breaches.map((b) => [b.kind, b.path.join('.')]),
                [
                    ['line', 'lineItems.1.discount'],
                    ['msp', 'lineItems.1.discount'],
                ],
            );
        });

        it('the lump sum limit stays the role\'s', () => {
            const lines = [line({ discount: 0 })];
            assert.deepEqual(discountBreaches(lines, discountFigures(lines, 400, new Map()), LIMITS, undefined, new Map([['p1', null]])).map((b) => b.kind), ['lumpSum']);
        });

        it('with the saved record, a discount already given under its own limit stays', () => {
            const saved = [line({ discount: 8 })];
            const products = new Map([['p1', 5]]);
            const before = { lines: saved, figures: discountFigures(saved, 0, new Map()) };
            assert.deepEqual(discountBreaches(saved, discountFigures(saved, 0, new Map()), LIMITS, before, products), []);
        });

        it('knows when products have limits of their own', () => {
            assert.equal(hasOwnProductLimits(new Map()), false);
            assert.equal(hasOwnProductLimits(new Map([['p1', null]])), false);
            assert.equal(hasOwnProductLimits(new Map([['p1', null], ['p2', 3]])), true);
        });
    });
});
