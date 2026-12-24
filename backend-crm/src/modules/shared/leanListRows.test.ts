import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '../../generated/prisma/client.js';
import { toOpportunityDto, toOpportunityListDto, type OpportunityRow } from '../opportunities/opportunity.mapper.js';
import { opportunityListQuerySchema } from '../opportunities/opportunity.validator.js';
import { toQuotationDto, toQuotationListDto, type QuotationRow } from '../quotations/quotation.mapper.js';
import { quotationListQuerySchema } from '../quotations/quotation.validator.js';
import { toLineItemProducts } from './lineItems.js';

// CRM-159: list rows leave the line items out; the record (GET /:id) and the CSV export keep them.

const now = new Date('2026-11-01T10:00:00Z');
const d = (n: number) => new Prisma.Decimal(n);
const line = (id: string, productId: string | null, productName: string, sortOrder: number) => ({ id, productId, productName, sortOrder, quantity: d(1), rate: d(100), grossAmount: d(100), discount: d(0), discountType: 'percentage', discountAmount: d(0), taxRate: '18%', taxableAmount: d(100), description: 'A long description', note: 'A note' });

test('a lean opportunity row is the full DTO minus the line items, plus each line\'s product', () => {
    const row = { id: 'o1', opportunityCode: 'OPP-1', createdAt: now, updatedAt: now, grandTotal: d(118) } as unknown as OpportunityRow;
    const lines = [line('l1', 'p1', 'Tally', 0), line('l2', null, 'Custom work', 1)];
    const full = toOpportunityDto({ ...row, lineItems: lines as never });
    const lean = toOpportunityListDto({ ...row, lineItems: lines.map(({ productId, productName }) => ({ productId, productName })) });

    assert.equal('lineItems' in lean, false);
    assert.deepEqual(lean.lineItemProducts, [{ productId: 'p1', productName: 'Tally' }, { productId: '', productName: 'Custom work' }]);
    const { lineItems, ...rest } = full;
    assert.equal(lineItems.length, 2);
    assert.deepEqual({ ...lean, lineItemProducts: undefined }, { ...rest, lineItemProducts: undefined });
});

test('an opportunity says it has sub-opportunities only when it does (CRM-694)', () => {
    const row = { id: 'o1', opportunityCode: 'OPP-1', createdAt: now, updatedAt: now, grandTotal: d(118) } as unknown as OpportunityRow;
    assert.equal(toOpportunityDto({ ...row, subOpportunities: [{ id: 's1' }] }).hasSubOpportunities, true);
    assert.equal(toOpportunityListDto({ ...row, subOpportunities: [{ id: 's1' }] }).hasSubOpportunities, true);
    assert.equal('hasSubOpportunities' in toOpportunityDto({ ...row, subOpportunities: [] }), false);
});

test('a lean quotation row is the full DTO minus the line items', () => {
    const row = { id: 'q1', quotationCode: 'QT-1', organizationName: 'ACME', createdAt: now, updatedAt: now, opportunityRecord: { opportunityCode: 'OPP-1' } } as unknown as QuotationRow;
    const { lineItems, ...rest } = toQuotationDto({ ...row, lineItems: [line('l1', 'p1', 'Tally', 0)] as never });
    assert.equal(lineItems.length, 1);
    const lean = toQuotationListDto(row);
    assert.equal('lineItems' in lean, false);
    assert.deepEqual(lean, rest);
});

test('toLineItemProducts keeps line order and maps a missing product to an empty id', () => {
    assert.deepEqual(toLineItemProducts(undefined), []);
    assert.deepEqual(toLineItemProducts([{ productId: null, productName: 'X' }]), [{ productId: '', productName: 'X' }]);
});

test('the legacy list asks for full line items only with withLineItems=true', () => {
    assert.equal(opportunityListQuerySchema.parse({}).withLineItems, undefined);
    assert.equal(opportunityListQuerySchema.parse({ withLineItems: 'true' }).withLineItems, true);
    assert.equal(quotationListQuerySchema.parse({ withLineItems: '1' }).withLineItems, true);
    assert.equal(quotationListQuerySchema.parse({ withLineItems: 'false' }).withLineItems, false);
});
