import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { clockAt } from '../dashboards/screens/screen.context.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { productOpportunities, productOpportunitiesQuerySchema, productOpportunitiesSql } from './related.productOpportunities.js';
import { relatedContextOf } from './related.service.js';

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
const clock = clockAt(new Date('2026-12-31T06:30:00Z'));
const ctx = relatedContextOf('organization', { id: 'o1', organizationName: 'ACME' });

describe('an organization\'s opportunities for a product (CRM-764)', () => {
    afterEach(() => setSnapshotForTests(null));

    it('are the organization\'s own live ones with a line of it, by id or by name, at any stage', () => {
        const { sql, values } = productOpportunitiesSql(ctx, { productId: 'p1', productName: 'Tally Silver' }, admin, clock);
        assert.match(sql, /\[o\]\.\[isDeleted\] = 0 AND \[o\]\.\[organizationId\] = \?/);
        assert.match(sql, /\[li\]\.\[opportunityId\] = \[o\]\.\[id\] AND \(\[li\]\.\[productId\] = \? OR LTRIM\(RTRIM\(\[li\]\.\[productName\]\)\) = \?\)/);
        assert.doesNotMatch(sql, /salesStage/);
        assert.deepEqual(values.slice(-3), ['o1', 'p1', 'Tally Silver']);
    });

    it('go by the name alone for a typed product', () => {
        const { sql } = productOpportunitiesSql(ctx, { productId: '', productName: 'Typed' }, admin, clock);
        assert.doesNotMatch(sql, /\[li\]\.\[productId\]/);
    });

    it('need a product', () => {
        assert.equal(productOpportunitiesQuerySchema.safeParse({ page: '2' }).success, false);
        assert.deepEqual(productOpportunitiesQuerySchema.parse({ productId: 'p1', page: 'x' }), { productId: 'p1', productName: '', page: 1, limit: 25 });
    });

    it('are only those the role opens, and refused to a role that opens none', async () => {
        const seller: AuthUser = { id: 2, username: 'asha', role: 'Seller' };
        setSnapshotForTests([{ name: 'Seller', adminPanel: false, permissions: { organizations: { view: 'all' }, opportunities: { view: 'own' } } }]);
        assert.match(productOpportunitiesSql(ctx, { productId: 'p1', productName: '' }, seller, clock).sql, /\[o\]\.\[assignedTo\] IN \(\?\) OR \[o\]\.\[createdBy\] IN \(\?\)/);
        setSnapshotForTests([{ name: 'Seller', adminPanel: false, permissions: { organizations: { view: 'all' } } }]);
        await assert.rejects(productOpportunities('o1', { productId: 'p1' }, seller), (error) => error instanceof HttpError && error.statusCode === 403);
    });
});
