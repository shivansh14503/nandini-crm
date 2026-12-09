import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    assertHasLineItems,
    assertLineItemsInCategories,
    assertLumpSumWithinTotal,
    assertTotalsMatch,
    calculateLineItems,
    customerStateOf,
    gstTypeFor,
    lineItemListSchema,
    lineItemSummary,
    normalizeTaxRate,
    prepareLineItems,
    requiredLineItemListSchema,
    roundOffSchema,
    unusedProductCategories,
} from './lineItems.js';
import { lineItemTaxes, summaryTaxLines, sumTax } from './lineItemMath.js';

const line = { productName: 'TallyPrime Silver', quantity: 2, rate: 1000, discount: 10, taxRate: '18%' };

describe('line item math (CRM-111)', () => {
    it('Gross = Quantity × Rate, Discount is a % of Gross, Taxable = Gross − Discount; GST is summed into the totals', () => {
        const parsed = lineItemListSchema.parse([line, { productName: 'AMC', quantity: 1, rate: 500, taxRate: '5%' }]);
        const { items, totals } = calculateLineItems(parsed, { lumpSumDiscount: 100, gstType: 'IGST' });
        assert.deepEqual(
            items.map(({ grossAmount, discountAmount, taxableAmount }) => ({ grossAmount, discountAmount, taxableAmount })),
            [
                { grossAmount: 2000, discountAmount: 200, taxableAmount: 1800 },
                { grossAmount: 500, discountAmount: 0, taxableAmount: 500 },
            ],
        );
        // The ₹100 lump sum is shared 1800 : 500 → 78.26 / 21.74, so GST = 1721.74 × 18% + 478.26 × 5% = 309.91 + 23.91;
        // Actual (Before Tax) 2200 + 333.82 = 2533.82, rounded off to 2534.
        assert.deepEqual(totals, { totalAmount: 2500, totalDiscount: 200, subtotal: 2300, actualBeforeTax: 2200, totalTax: 333.82, roundOffAmount: 0.18, grandTotal: 2534 });
    });

    it('needs Product, Quantity, Rate and GST; Discount, Description and Note are optional', () => {
        assert.ok(lineItemListSchema.safeParse([{ productName: 'X', quantity: 1, rate: 10, taxRate: '0%' }]).success);
        const missing = lineItemListSchema.safeParse([{ productName: 'X', quantity: 1, discount: 5 }]);
        assert.equal(missing.success, false);
        const messages = missing.error?.issues.map((i) => i.message) ?? [];
        assert.ok(messages.includes('Rate is required.'));
        assert.ok(messages.includes('GST is required.'));
        assert.equal(lineItemListSchema.safeParse([{ ...line, discount: 101 }]).success, false);
    });

    it('Discount is a Percentage (the default) or an Amount off the line, never more than the Gross Amount', () => {
        const [percentage, amount] = lineItemListSchema.parse([line, { ...line, discount: 250, discountType: 'amount' }]);
        assert.equal(percentage.discountType, 'percentage');
        const { items, totals } = calculateLineItems([percentage, amount], {});
        assert.deepEqual(
            items.map(({ discountAmount, taxableAmount }) => ({ discountAmount, taxableAmount })),
            [
                { discountAmount: 200, taxableAmount: 1800 },
                { discountAmount: 250, taxableAmount: 1750 },
            ],
        );
        assert.equal(totals.totalDiscount, 450);
        // An amount may be more than 100 but not more than the Gross Amount (2 × 1000).
        assert.ok(lineItemListSchema.safeParse([{ ...line, discount: 2000, discountType: 'amount' }]).success);
        const over = lineItemListSchema.safeParse([{ ...line, discount: 2001, discountType: 'amount' }]);
        assert.equal(over.success, false);
        assert.ok(over.error?.issues.some((i) => i.message === 'Discount cannot exceed the Gross Amount.'));
        assert.equal(lineItemListSchema.safeParse([{ ...line, discountType: 'flat' }]).success, false);
    });

    it('drops lines nothing was entered on; a quotation still needs one real line', () => {
        const blank = { productName: '', quantity: 1, rate: 0, discount: 0, taxRate: '18%', description: '', note: '' };
        assert.deepEqual(lineItemListSchema.parse([blank]), []);
        assert.equal(lineItemListSchema.parse([line, blank]).length, 1);
        assert.equal(requiredLineItemListSchema.safeParse([blank]).success, false);
    });

    it('an opportunity save needs one real line', () => {
        const blank = { productName: '', quantity: 1, rate: 0, discount: 0, taxRate: '18%', description: '', note: '' };
        assert.throws(() => assertHasLineItems(lineItemListSchema.parse([blank]), 'opportunity'), /line item is required to save the opportunity/);
        assert.doesNotThrow(() => assertHasLineItems(lineItemListSchema.parse([line, blank]), 'opportunity'));
    });

    it('reads lines in the format before CRM-111', () => {
        const [legacy] = lineItemListSchema.parse([
            { productName: 'Old', quantity: 3, amount: 500, discount: 50, discountType: 'direct', salePrice: 450, taxRate: 'GST 12%', taxAmount: 162, total: 1512 },
        ]);
        assert.equal(legacy.rate, 500);
        // ₹50 off each of 3 units: ₹150 off the line.
        assert.equal(legacy.discountType, 'amount');
        assert.equal(legacy.discount, 150);
        assert.equal(legacy.taxRate, '12%');
        assert.equal(normalizeTaxRate('--None--'), '0%');
        assert.equal(normalizeTaxRate(''), '');
    });
});

describe('Summary Breakdown (CRM-111)', () => {
    const lines = [
        { quantity: 1, rate: 10000.5, discount: 0, taxRate: '18%' },
        { quantity: 2, rate: 250, discount: 0, taxRate: '5%' },
        { quantity: 1, rate: 300, discount: 0, taxRate: '0%' },
    ];

    it('Total Taxable Amount − Lump Sum = Actual (Before Tax); GST per rate on its share; Round Off; Grand Total', () => {
        const s = lineItemSummary(lines, { lumpSumDiscount: 1080.05, gstType: 'IGST' });
        assert.equal(s.subtotal, 10800.5);
        assert.equal(s.actualBeforeTax, 9720.45);
        // Shares of the lump sum: 10000.50 → 1000.05, 500 → 50, 300 → 30 (10%), so the bases are 9000.45 / 450 / 270.
        assert.deepEqual(s.taxes.map((t) => [t.rate, t.taxableValue, t.igst]), [[5, 450, 22.5], [18, 9000.45, 1620.08]]);
        assert.equal(s.totalTax, 1642.58);
        assert.equal(s.roundOffAmount, -0.03);
        assert.equal(s.grandTotal, 11363);
        // The 0% line is in the totals but adds no GST row.
        assert.equal(s.taxes.length, 2);
    });

    it('CGST and SGST are half the rate each, rounded half up to the paisa', () => {
        const s = lineItemSummary([{ quantity: 1, rate: 100.5, discount: 0, taxRate: '18%' }], { gstType: 'CGST_SGST', roundOff: false });
        assert.deepEqual(s.taxes.map((t) => [t.cgst, t.sgst, t.igst]), [[9.05, 9.05, 0]]);
        assert.equal(s.grandTotal, 118.6);
        assert.equal(s.roundOffAmount, 0);
        assert.deepEqual(summaryTaxLines(s.taxes, 'CGST_SGST').map((r) => r.label), ['Add: CGST', 'Add: SGST']);
        assert.deepEqual(summaryTaxLines(s.taxes, 'IGST').map((r) => r.label), ['Add: IGST']);
        assert.deepEqual(summaryTaxLines(s.taxes, null).map((r) => r.label), ['Add: GST']);
    });

    it('GST rows combine every rate into one IGST row, or one CGST and one SGST row, without percentages (CRM-184)', () => {
        const mixed = [
            { quantity: 1, rate: 100.5, discount: 0, taxRate: '18%' },
            { quantity: 3, rate: 33.33, discount: 0, taxRate: '5%' },
            { quantity: 1, rate: 10.1, discount: 0, taxRate: '12%' },
        ];
        const igst = lineItemSummary(mixed, { gstType: 'IGST', roundOff: false });
        assert.equal(igst.taxes.length, 3);
        assert.deepEqual(summaryTaxLines(igst.taxes, 'IGST'), [{ key: 'igst', label: 'Add: IGST', amount: igst.totalTax }]);
        assert.equal(Math.round((igst.actualBeforeTax + igst.totalTax) * 100) / 100, igst.grandTotal);

        const split = lineItemSummary(mixed, { gstType: 'CGST_SGST', lumpSumDiscount: 7.77 });
        const rows = summaryTaxLines(split.taxes, 'CGST_SGST');
        assert.deepEqual(rows.map((r) => r.label), ['Add: CGST', 'Add: SGST']);
        assert.equal(rows[0].amount, rows[1].amount);
        // CGST + SGST add up exactly to the GST, and the Grand Total still reconciles with Round Off.
        assert.equal(Math.round((rows[0].amount + rows[1].amount) * 100), Math.round(split.totalTax * 100));
        assert.equal(Math.round((split.actualBeforeTax + split.totalTax + split.roundOffAmount) * 100), Math.round(split.grandTotal * 100));

        assert.deepEqual(summaryTaxLines([], 'IGST'), []);
    });

    it('Round Off rounds 0.50 up and is on unless turned off', () => {
        const half = lineItemSummary([{ quantity: 1, rate: 100.5, discount: 0, taxRate: '0%' }], {});
        assert.equal(half.roundOff, true);
        assert.equal(half.roundOffAmount, 0.5);
        assert.equal(half.grandTotal, 101);
        assert.equal(roundOffSchema.parse(undefined), true);
        assert.equal(roundOffSchema.parse('false'), false);
        assert.equal(roundOffSchema.parse(false), false);
    });

    it('the shares of a lump sum add up to it exactly', () => {
        const s = lineItemSummary(
            [
                { quantity: 1, rate: 100, discount: 0, taxRate: '5%' },
                { quantity: 1, rate: 100, discount: 0, taxRate: '12%' },
                { quantity: 1, rate: 100, discount: 0, taxRate: '18%' },
            ],
            { lumpSumDiscount: 0.1, gstType: 'IGST' },
        );
        assert.equal(Math.round(s.taxes.reduce((sum, t) => sum + t.taxableValue, 0) * 100) / 100, 299.9);
    });

    it('IGST for a customer in another state, CGST + SGST in the same state (or without one), plain GST without a company state', () => {
        assert.equal(gstTypeFor('Haryana', 'Gujarat'), 'IGST');
        assert.equal(gstTypeFor('Delhi', 'IN-DL'), 'CGST_SGST');
        assert.equal(gstTypeFor('Odisha', 'orissa'), 'CGST_SGST');
        assert.equal(gstTypeFor('Jammu & Kashmir', 'jammu and kashmir'), 'CGST_SGST');
        assert.equal(gstTypeFor('Haryana', ''), null);
        assert.equal(gstTypeFor('Haryana', '  '), null);
        assert.equal(gstTypeFor('', 'Gujarat'), null);
        assert.equal(customerStateOf({ shippingState: 'Gujarat', billingState: 'Delhi' }), 'Gujarat');
        assert.equal(customerStateOf({ shippingState: ' ', billingState: 'Delhi' }), 'Delhi');
        assert.equal(customerStateOf({ shippingState: 'Gujarat', billingState: 'Delhi', copyAddressFromBilling: true }), 'Delhi');
    });

    it('a Lump Sum Discount may not exceed the Total Taxable Amount; sent totals are checked to the paisa', () => {
        const parsed = lineItemListSchema.parse([line]);
        assert.doesNotThrow(() => assertLumpSumWithinTotal(parsed, 1800));
        assert.throws(() => assertLumpSumWithinTotal(parsed, 1800.01), /cannot exceed the Total Taxable Amount/);
        const { totals } = calculateLineItems(parsed, { lumpSumDiscount: 0.5, gstType: 'IGST', roundOff: false });
        assert.doesNotThrow(() => assertTotalsMatch({ grandTotal: totals.grandTotal, actualBeforeTax: 1799.5 }, totals));
        assert.throws(() => assertTotalsMatch({ grandTotal: totals.grandTotal + 0.01 }, totals), /Totals do not match/);
    });

    it("each line's GST (PDF columns, CRM-368) adds up exactly to the Summary Breakdown's, rate by rate", () => {
        const lines = [
            { quantity: 1, rate: 333.33, discount: 0, taxRate: '18%' },
            { quantity: 3, rate: 111.11, discount: 7, taxRate: '18%' },
            { quantity: 1, rate: 99.99, discount: 0, taxRate: '5%' },
            { quantity: 2, rate: 0.03, discount: 0, taxRate: '18%' },
            { quantity: 1, rate: 50, discount: 0, taxRate: '0%' },
        ];
        for (const gstType of ['IGST', 'CGST_SGST', null] as const) {
            for (const lumpSumDiscount of [0, 17.77, 600]) {
                const summary = lineItemSummary(lines, { lumpSumDiscount, gstType });
                const taxes = lineItemTaxes(lines, { lumpSumDiscount, gstType });
                const total = (key: 'igst' | 'cgst' | 'sgst' | 'tax') => Math.round(taxes.reduce((sum, t) => sum + t[key] * 100, 0)) / 100;
                assert.equal(total('igst'), sumTax(summary.taxes, 'igst'), `IGST ${gstType} ${lumpSumDiscount}`);
                assert.equal(total('cgst'), sumTax(summary.taxes, 'cgst'));
                assert.equal(total('sgst'), sumTax(summary.taxes, 'sgst'));
                assert.equal(total('tax'), summary.totalTax);
                for (const t of taxes) {
                    assert.equal(t.cgst, t.sgst);
                    assert.ok(t.igst >= 0 && t.cgst >= 0, 'never below zero');
                }
                assert.deepEqual(taxes[4], { igst: 0, cgst: 0, sgst: 0, tax: 0 }, 'a 0% line has no GST');
            }
        }
    });

    it("shares a rate's GST in proportion to the Taxable Amount, the last line of that rate taking the paisa left over", () => {
        // 3 × ₹100 at 18%: ₹54 IGST, 18 each. 3 × ₹33.33 at 5% = ₹99.99 → ₹5.00 (4.9995 rounded): 1.67 + 1.67 + 1.66.
        const hundred = { quantity: 1, rate: 100, discount: 0, taxRate: '18%' };
        assert.deepEqual(
            lineItemTaxes([hundred, hundred, hundred], { gstType: 'IGST' }).map((t) => t.igst),
            [18, 18, 18],
        );
        const third = { quantity: 1, rate: 33.33, discount: 0, taxRate: '5%' };
        assert.deepEqual(
            lineItemTaxes([third, third, third], { gstType: 'IGST' }).map((t) => t.igst),
            [1.67, 1.67, 1.66],
        );
        // A lump sum lowers every line's GST by its share: ₹300 taxable, ₹30 off → ₹270 × 18% = ₹48.60, 16.20 each.
        assert.deepEqual(
            lineItemTaxes([hundred, hundred, hundred], { gstType: 'CGST_SGST', lumpSumDiscount: 30 }).map((t) => [t.cgst, t.sgst, t.tax]),
            [
                [8.1, 8.1, 16.2],
                [8.1, 8.1, 16.2],
                [8.1, 8.1, 16.2],
            ],
        );
        // The last line with something taxable takes the difference, never a line with nothing on it.
        const free = { quantity: 1, rate: 10, discount: 100, taxRate: '5%' };
        assert.deepEqual(
            lineItemTaxes([third, third, third, free], { gstType: 'IGST' }).map((t) => t.igst),
            [1.67, 1.67, 1.66, 0],
        );
    });

    it('the frontend copy of the math is identical', () => {
        const here = path.dirname(fileURLToPath(import.meta.url));
        const backend = readFileSync(path.join(here, 'lineItemMath.ts'), 'utf8');
        const frontend = readFileSync(path.resolve(here, '../../../../frontend-crm/src/lib/line-items/lineItemMath.ts'), 'utf8');
        assert.equal(frontend, backend);
    });
});

describe('prepareLineItems', () => {
    const products = [
        { id: 'p-mrp', status: 'Active', isDeleted: false, productName: 'With MRP', mrp: new Prisma.Decimal(1500), taxRate: '12%' },
        { id: 'p-free', status: 'Active', isDeleted: false, productName: 'No MRP', mrp: null, taxRate: null },
    ];
    const tx = { product: { findMany: async () => products } } as unknown as TransactionClient;

    it("takes a newly added product's Rate (MRP) and GST (Tax Rate) from the catalog; a product without them keeps the typed values", async () => {
        const items = lineItemListSchema.parse([
            { ...line, productId: 'p-mrp', rate: 1, taxRate: '18%' },
            { ...line, productId: 'p-free', rate: 777, taxRate: '5%' },
        ]);
        const prepared = await prepareLineItems(tx, items);
        assert.deepEqual(prepared.items.map((i) => [i.rate, i.taxRate]), [[1500, '12%'], [777, '5%']]);
    });

    it('keeps the saved Rate and GST of a product the record already had', async () => {
        const items = lineItemListSchema.parse([{ ...line, productId: 'p-mrp', rate: 1200, taxRate: '18%' }]);
        const prepared = await prepareLineItems(tx, items, new Set(['p-mrp']));
        assert.deepEqual(prepared.items.map((i) => [i.rate, i.taxRate]), [[1200, '18%']]);
    });

    it('uses product rows the caller already read instead of reading the catalog again, and reads it when they miss a line', async () => {
        let reads = 0;
        const counting = { product: { findMany: async () => (reads++, products) } } as unknown as TransactionClient;
        const items = lineItemListSchema.parse([{ ...line, productId: 'p-mrp', rate: 1, taxRate: '18%' }]);
        const fromRows = await prepareLineItems(counting, items, new Set(), [products[0]]);
        assert.equal(reads, 0);
        assert.deepEqual(fromRows.items, (await prepareLineItems(tx, items)).items);
        assert.deepEqual([...fromRows.knownProductIds], ['p-mrp']);

        await prepareLineItems(counting, items, new Set(), [products[1]]);
        assert.equal(reads, 1);
    });
});

describe('the same product on more than one line (CRM-166)', () => {
    const catalogLine = { productId: 'p1', productName: 'Tally', quantity: 1, rate: 100, taxRate: '18%' };

    it('accepts a repeated product and adds every line into the totals', () => {
        const parsed = requiredLineItemListSchema.parse([catalogLine, { ...catalogLine, quantity: 2 }, { ...catalogLine, productId: undefined, productName: ' tally ' }]);
        assert.equal(parsed.length, 3);
        const { totals } = calculateLineItems(parsed, { gstType: 'IGST' });
        assert.equal(totals.totalAmount, 400);
        assert.equal(totals.grandTotal, 472);
    });
});

describe('line items follow the Product Category (CRM-173)', () => {
    const catalog = [
        { id: 'p-tally', isDeleted: false, productName: 'Tally Silver', productCategory: 'Tally Software' },
        { id: 'p-amc', isDeleted: false, productName: 'Tally AMC', productCategory: 'AMC' },
        { id: 'p-none', isDeleted: false, productName: 'Loose Item', productCategory: null },
        { id: 'p-gone', isDeleted: true, productName: 'Old Item', productCategory: 'Retired' },
    ];
    const tx = { product: { findMany: async () => catalog } } as unknown as TransactionClient;
    const lines = (...ids: string[]) => ids.map((productId) => ({ productId }));

    it('accepts products of the selected categories (case-insensitive), typed products and deleted catalog products', async () => {
        await assertLineItemsInCategories(tx, [...lines('p-tally', 'p-amc', 'p-gone'), { productId: '' }], { selected: [' tally software', 'AMC'] });
    });

    it('refuses a newly added product outside the selected categories, naming the category to add', async () => {
        await assert.rejects(assertLineItemsInCategories(tx, lines('p-tally', 'p-amc'), { selected: ['Tally Software'] }), (err: Error) => {
            assert.match(err.message, /Tally AMC is in Product Category AMC, which isn't selected/);
            return true;
        });
    });

    it('refuses a new product without a category', async () => {
        await assert.rejects(assertLineItemsInCategories(tx, lines('p-none'), { selected: ['AMC'] }), /has no Product Category/);
    });

    it('refuses removing a category while its lines stay', async () => {
        const rule = { selected: ['Tally Software'], before: ['Tally Software', 'AMC'] };
        await assert.rejects(assertLineItemsInCategories(tx, lines('p-tally', 'p-amc'), rule, new Set(['p-tally', 'p-amc'])));
    });

    it('keeps a saved line that was already outside the saved categories (older records stay editable)', async () => {
        const rule = { selected: ['Tally Software'], before: ['Tally Software'] };
        await assertLineItemsInCategories(tx, lines('p-tally', 'p-amc', 'p-none'), rule, new Set(['p-amc', 'p-none']));
        // …but the same product newly added is refused.
        await assert.rejects(assertLineItemsInCategories(tx, lines('p-tally', 'p-amc'), rule, new Set()));
    });
});

describe('a selected Product Category without a line goes on save (CRM-191)', () => {
    const catalog = [
        { id: 'p-tally', productCategory: 'Tally Software' },
        { id: 'p-amc', productCategory: 'AMC' },
        { id: 'p-gone', productCategory: 'Retired' },
        { id: 'p-none', productCategory: null },
    ];
    const tx = {
        product: { findMany: async ({ where }: { where: { id: { in: string[] } } }) => catalog.filter((row) => where.id.in.includes(row.id)) },
    } as unknown as TransactionClient;
    const lines = (...ids: string[]) => ids.map((productId) => ({ productId }));

    it('names the categories no line holds (case-insensitive)', async () => {
        assert.deepEqual(await unusedProductCategories(tx, ['tally software', 'AMC', 'Biz Analyst'], lines('p-tally')), ['AMC', 'Biz Analyst']);
        assert.deepEqual(await unusedProductCategories(tx, ['Tally Software', 'AMC'], lines('p-tally', 'p-amc')), []);
    });

    it('counts a deleted catalog product\'s category, never a typed product', async () => {
        assert.deepEqual(await unusedProductCategories(tx, ['Retired', 'AMC'], [...lines('p-gone'), { productId: '' }]), ['AMC']);
    });

    it('drops nothing without lines (the line item check refuses that save) or when no line holds any category', async () => {
        assert.deepEqual(await unusedProductCategories(tx, ['AMC'], []), []);
        assert.deepEqual(await unusedProductCategories(tx, ['AMC', 'Retired'], [{ productId: '' }]), []);
        assert.deepEqual(await unusedProductCategories(tx, ['AMC'], lines('p-tally', 'p-none')), []);
    });
});
