import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lineItemTotals } from '../shared/lineItemMath.js';
import {
    billedLineIssues,
    billedLineLockedMessage,
    billByForProductType,
    billedAmountMessage,
    billedLineRemovedMessage,
    billedQuantityMessage,
    billedSerialMessage,
    billingSummary,
    billsRestOfParent,
    buildSubLines,
    isBillableStage,
    lineBilling,
    overBilledAmountMessage,
    overBilledMessage,
    pickSerialsMessage,
    serialNotLeftMessage,
    shouldCloseParent,
    subOpportunityTotals,
    type BilledLine,
    type ParentLine,
    type SiblingSubOpportunity,
} from './subOpportunity.billing.js';

const line = (id: string, over: Partial<ParentLine> = {}): ParentLine => ({
    id,
    billBy: 'quantity',
    productId: `p-${id}`,
    productName: `Product ${id}`,
    quantity: 4,
    rate: 1000,
    discount: 10,
    discountType: 'percentage',
    taxRate: '18%',
    description: `About ${id}`,
    note: '',
    tallySerialNo: '',
    ...over,
});

const licences = line('lic', { quantity: 3, discount: 300, discountType: 'amount', tallySerialNo: '711111111, 722222222, 733333333' });
const custom = line('cus', { quantity: 1, rate: 50000, discount: 0 });
const parentLines = [licences, custom];

type HeldLine = Omit<BilledLine, 'billBy' | 'grossAmount'> & Partial<Pick<BilledLine, 'billBy' | 'grossAmount'>>;
/** A sibling's lines are split by quantity unless they say otherwise (Gross Amount at a Rate of 1000). */
const sibling = (status: string, lines: readonly HeldLine[], grandTotal = 0, lumpSumDiscount = 0): SiblingSubOpportunity => ({
    status,
    lines: lines.map((l) => ({ billBy: 'quantity', grossAmount: l.quantity * 1000, ...l })),
    grandTotal,
    lumpSumDiscount,
});

describe('lineBilling', () => {
    it('counts In Process and Closed Won parts as billed', () => {
        const billing = lineBilling(parentLines, [
            sibling('Closed Won', [{ parentLineItemId: 'lic', quantity: 1, discount: 100, tallySerialNo: '711111111' }]),
            sibling('In Process', [{ parentLineItemId: 'lic', quantity: 1, discount: 100, tallySerialNo: '722222222' }]),
        ]);
        const lic = billing.get('lic');
        assert.equal(lic?.billed, 2);
        assert.equal(lic?.closedWon, 1);
        assert.equal(lic?.left, 1);
        assert.equal(lic?.billedDiscount, 200);
        assert.deepEqual(lic?.serialsLeft, ['733333333']);
        assert.equal(billing.get('cus')?.left, 1);
    });
});

describe('buildSubLines', () => {
    const billing = lineBilling(parentLines, []);

    it('copies the parent line, shares an amount discount by quantity and keeps a percentage', () => {
        const { lines, issues } = buildSubLines(parentLines, billing, [
            { parentLineItemId: 'cus', quantity: 1 },
            { parentLineItemId: 'lic', quantity: 2, tallySerialNo: '711111111, 722222222' },
        ]);
        assert.deepEqual(issues, []);
        assert.deepEqual(
            lines.map((l) => [l.parentLineItemId, l.quantity, l.discount, l.rate, l.tallySerialNo, l.description]),
            [
                ['lic', 2, 200, 1000, '711111111, 722222222', 'About lic'],
                ['cus', 1, 0, 50000, '', 'About cus'],
            ],
        );
    });

    it('gives the part that bills the rest of a line what is left of its amount discount', () => {
        const third = (n: number) => sibling('Closed Won', [{ parentLineItemId: 'lic', quantity: 1, discount: n, tallySerialNo: '' }]);
        const odd = [line('lic', { quantity: 3, discount: 100, discountType: 'amount' })];
        const after = lineBilling(odd, [third(33.33), third(33.33)]);
        const { lines } = buildSubLines(odd, after, [{ parentLineItemId: 'lic', quantity: 1 }]);
        assert.equal(lines[0].discount, 33.34);
    });

    it('refuses more than is left, a zero quantity, a repeated or unknown line', () => {
        const after = lineBilling(parentLines, [sibling('In Process', [{ parentLineItemId: 'lic', quantity: 2, discount: 200, tallySerialNo: '711111111, 722222222' }])]);
        const { issues } = buildSubLines(parentLines, after, [
            { parentLineItemId: 'lic', quantity: 2 },
            { parentLineItemId: 'cus', quantity: 0 },
            { parentLineItemId: 'cus', quantity: 1 },
            { parentLineItemId: 'gone', quantity: 1 },
        ]);
        assert.deepEqual(
            issues.map((i) => i.message),
            [overBilledMessage('Product lic', 1), 'Quantity must be more than 0.', 'Product cus is listed twice.', 'This line is no longer on the opportunity.'],
        );
    });

    it('asks which serials go on a lowered line, and takes the rest when it bills the rest', () => {
        assert.deepEqual(buildSubLines(parentLines, billing, [{ parentLineItemId: 'lic', quantity: 1 }]).issues.map((i) => i.message), [pickSerialsMessage('Product lic')]);
        assert.equal(buildSubLines(parentLines, billing, [{ parentLineItemId: 'lic', quantity: 3 }]).lines[0].tallySerialNo, '711111111, 722222222, 733333333');
        const after = lineBilling(parentLines, [sibling('Closed Won', [{ parentLineItemId: 'lic', quantity: 1, discount: 100, tallySerialNo: '711111111' }])]);
        const { issues } = buildSubLines(parentLines, after, [{ parentLineItemId: 'lic', quantity: 1, tallySerialNo: '711111111' }]);
        assert.deepEqual(issues.map((i) => i.message), [serialNotLeftMessage('Product lic', '711111111')]);
    });

    it('keeps a single serial on every part', () => {
        const one = [line('one', { tallySerialNo: '799999999' })];
        assert.equal(buildSubLines(one, lineBilling(one, []), [{ parentLineItemId: 'one', quantity: 1 }]).lines[0].tallySerialNo, '799999999');
    });

    it('needs at least one line', () => {
        assert.equal(buildSubLines(parentLines, billing, []).issues.length, 1);
    });
});

describe('subOpportunityTotals', () => {
    const parentOf = (lines: ParentLine[], lumpSumDiscount: number) => {
        const totals = lineItemTotals(lines, { lumpSumDiscount, roundOff: true, gstType: 'IGST' });
        return { lumpSumDiscount, subtotal: totals.subtotal, grandTotal: totals.grandTotal, roundOff: true, gstType: 'IGST' as const };
    };

    it('shares the Lump Sum Discount by Total Taxable Amount, and the parts add up to the parent exactly', () => {
        const lines = [line('a', { quantity: 3, rate: 333.33, discount: 0 })];
        const parent = parentOf(lines, 100);
        const billing = lineBilling(lines, []);
        const first = buildSubLines(lines, billing, [{ parentLineItemId: 'a', quantity: 1 }]).lines;
        const one = subOpportunityTotals(first, parent, [], billsRestOfParent(billing, first));
        assert.equal(one.totals.lumpSumDiscount, 33.33);
        assert.equal(one.overBy, 0);

        const siblings = [sibling('Closed Won', first.map((l) => ({ ...l, grossAmount: l.quantity * l.rate })), one.totals.grandTotal, one.totals.lumpSumDiscount)];
        const after = lineBilling(lines, siblings);
        const rest = buildSubLines(lines, after, [{ parentLineItemId: 'a', quantity: 2 }]).lines;
        assert.equal(billsRestOfParent(after, rest), true);
        const two = subOpportunityTotals(rest, parent, siblings, true);
        assert.equal(two.totals.lumpSumDiscount, 66.67);
        assert.equal(Math.round((one.totals.grandTotal + two.totals.grandTotal) * 100) / 100, parent.grandTotal);
        assert.equal(two.overBy, 0);
    });

    it('says how much a part goes over what is left of the parent', () => {
        const lines = [line('a', { quantity: 2, rate: 100, discount: 0 })];
        const parent = { ...parentOf(lines, 0), grandTotal: 100 };
        const { overBy } = subOpportunityTotals(buildSubLines(lines, lineBilling(lines, []), [{ parentLineItemId: 'a', quantity: 1 }]).lines, parent, [sibling('Closed Won', [], 60)], false);
        assert.equal(overBy, 78);
    });
});

describe('billingSummary', () => {
    const parent = { grandTotal: 1000, invoiceNo: '', lines: [line('a', { quantity: 2 })] };

    it('is Not billed, then Partly, then Fully billed as parts are Closed Won', () => {
        assert.equal(billingSummary(parent, []).billingStatus, 'Not billed');
        const half = sibling('Closed Won', [{ parentLineItemId: 'a', quantity: 1, discount: 10, tallySerialNo: '' }], 500);
        const inProcess = sibling('In Process', [{ parentLineItemId: 'a', quantity: 1, discount: 10, tallySerialNo: '' }], 500);
        const partly = billingSummary(parent, [half, inProcess]);
        assert.deepEqual([partly.billingStatus, partly.closedWon, partly.inProcess, partly.leftToBill], ['Partly billed', 500, 500, 0]);
        assert.equal(billingSummary(parent, [half, { ...inProcess, status: 'Closed Won' }]).billingStatus, 'Fully billed');
    });

    it('is Fully billed when the parent has its own Invoice No', () => {
        const full = billingSummary({ ...parent, invoiceNo: 'INV-1' }, []);
        assert.deepEqual([full.billingStatus, full.billedInFull, full.closedWon, full.leftToBill], ['Fully billed', true, 1000, 0]);
    });
});

describe('shouldCloseParent (built-in rule subOpportunity.closeParentWhenBilled, CRM-661)', () => {
    const parent = { grandTotal: 1000, invoiceNo: '', lines: [line('a', { quantity: 2 }), line('b', { quantity: 1 })] };
    const part = (status: string, parentLineItemId: string, quantity: number) => sibling(status, [{ parentLineItemId, quantity, discount: 10, tallySerialNo: '' }], 500);

    it('closes the deal once every line is billed on Closed Won parts, one or several', () => {
        const oneForAll = sibling('Closed Won', [{ parentLineItemId: 'a', quantity: 2, discount: 10, tallySerialNo: '' }, { parentLineItemId: 'b', quantity: 1, discount: 10, tallySerialNo: '' }], 1000);
        assert.equal(shouldCloseParent('PO', billingSummary(parent, [oneForAll])), true);
        const several = [part('Closed Won', 'a', 1), part('Closed Won', 'a', 1), part('Closed Won', 'b', 1)];
        assert.equal(shouldCloseParent('Advance Received', billingSummary(parent, several)), true);
    });

    it('waits while a line is left or only In Process', () => {
        assert.equal(shouldCloseParent('PO', billingSummary(parent, [part('Closed Won', 'a', 2)])), false);
        assert.equal(shouldCloseParent('PO', billingSummary(parent, [part('Closed Won', 'a', 2), part('In Process', 'b', 1)])), false);
    });

    it('leaves a deal already Closed Won, or billed with its own Invoice No', () => {
        const all = [part('Closed Won', 'a', 2), part('Closed Won', 'b', 1)];
        assert.equal(shouldCloseParent(' Closed Won ', billingSummary(parent, all)), false);
        assert.equal(shouldCloseParent('PO', billingSummary({ ...parent, invoiceNo: 'INV-1' }, [])), false);
    });
});

describe('billedLineIssues (the parent\'s save)', () => {
    const saved = [line('a', { quantity: 4, tallySerialNo: '711111111, 722222222' }), line('b')];
    const siblings = [sibling('Closed Won', [{ parentLineItemId: 'a', quantity: 2, discount: 10, tallySerialNo: '711111111' }])];
    const billing = lineBilling(saved, siblings);
    const sent = (over: Partial<ParentLine>) => [{ ...saved[0], ...over }, saved[1]];

    it('lets unbilled lines and harmless changes through', () => {
        const edited = { ...saved[0], quantity: 2, description: 'new' };
        assert.deepEqual(billedLineIssues(saved, billing, siblings, [edited]), []);
    });

    it('refuses dropping a billed line, going below the billed quantity, changing its price or dropping a billed serial', () => {
        assert.deepEqual(billedLineIssues(saved, billing, siblings, [saved[1]]).map((i) => i.message), [billedLineRemovedMessage('Product a')]);
        assert.deepEqual(billedLineIssues(saved, billing, siblings, sent({ quantity: 1 })).map((i) => i.message), [billedQuantityMessage('Product a', 2)]);
        assert.deepEqual(billedLineIssues(saved, billing, siblings, sent({ rate: 900 })).map((i) => i.message), [billedLineLockedMessage('Product a')]);
        assert.deepEqual(billedLineIssues(saved, billing, siblings, sent({ tallySerialNo: '722222222' })).map((i) => i.message), [billedSerialMessage('Product a', '711111111')]);
    });
});

describe('lines split by amount (services, CRM-614)', () => {
    const service = line('svc', { billBy: 'amount', quantity: 2, rate: 25000, discount: 5000, discountType: 'amount' });
    const amountPart = (amount: number, discount: number): HeldLine => ({ parentLineItemId: 'svc', billBy: 'amount', quantity: 1, grossAmount: amount, discount, tallySerialNo: '' });

    it('takes the split from the Product Type', () => {
        assert.deepEqual(['Service', ' service ', 'Software', '', null].map(billByForProductType), ['amount', 'amount', 'quantity', 'quantity', 'quantity']);
    });

    it('counts rupees of the Gross Amount ordered, billed and left', () => {
        const billing = lineBilling([service], [sibling('Closed Won', [amountPart(20000, 2000)]), sibling('In Process', [amountPart(10000, 1000)])]);
        const svc = billing.get('svc');
        assert.deepEqual([svc?.billBy, svc?.ordered, svc?.billed, svc?.closedWon, svc?.left, svc?.billedDiscount], ['amount', 50000, 30000, 20000, 20000, 3000]);
    });

    it('bills an amount as one unit at that Rate and shares an amount discount by it', () => {
        const { lines, issues } = buildSubLines([service], lineBilling([service], []), [{ parentLineItemId: 'svc', amount: 12500 }]);
        assert.deepEqual(issues, []);
        assert.deepEqual([lines[0].billBy, lines[0].quantity, lines[0].rate, lines[0].discount], ['amount', 1, 12500, 1250]);
        assert.equal(billsRestOfParent(lineBilling([service], []), lines), false);
    });

    it('gives the part billing the rest what is left of the discount', () => {
        const after = lineBilling([service], [sibling('Closed Won', [amountPart(30000, 3000)])]);
        const { lines } = buildSubLines([service], after, [{ parentLineItemId: 'svc', amount: 20000 }]);
        assert.equal(lines[0].discount, 2000);
        assert.equal(billsRestOfParent(after, lines), true);
    });

    it('refuses an amount of 0 or above what is left', () => {
        const after = lineBilling([service], [sibling('In Process', [amountPart(30000, 3000)])]);
        const { issues } = buildSubLines([service], after, [{ parentLineItemId: 'svc', amount: 20000.01 }]);
        assert.deepEqual(issues.map((i) => [i.path.at(-1), i.message]), [['amount', overBilledAmountMessage('Product svc', 20000)]]);
        assert.deepEqual(buildSubLines([service], after, [{ parentLineItemId: 'svc', amount: 0 }]).issues.map((i) => i.message), ['Amount must be more than 0.']);
    });

    it('keeps the way a line was split once a part holds it, even if its product changes type', () => {
        const nowSoftware = { ...service, billBy: 'quantity' as const };
        assert.equal(lineBilling([nowSoftware], [sibling('Closed Won', [amountPart(30000, 3000)])]).get('svc')?.billBy, 'amount');
        assert.equal(lineBilling([nowSoftware], []).get('svc')?.billBy, 'quantity');
    });

    it("refuses a parent save that takes the line's Gross Amount below what is billed", () => {
        const siblings = [sibling('Closed Won', [amountPart(30000, 3000)])];
        const billing = lineBilling([service], siblings);
        assert.deepEqual(billedLineIssues([service], billing, siblings, [{ ...service, quantity: 1 }]).map((i) => i.message), [billedAmountMessage('Product svc', 30000)]);
        assert.deepEqual(billedLineIssues([service], billing, siblings, [{ ...service, quantity: 3 }]), []);
    });
});

describe('isBillableStage', () => {
    it('allows PO and Advance Received only, never a closed deal (CRM-585)', () => {
        assert.deepEqual(['PO', 'Advance Received', 'Closed Won', 'Negotiation', 'Closed Lost'].map(isBillableStage), [true, true, false, false, false]);
    });
});
