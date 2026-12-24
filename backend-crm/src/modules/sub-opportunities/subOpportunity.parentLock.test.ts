import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { assertParentEditable, lockedParentIds, PARENT_LOCKED } from './subOpportunity.core.js';

/** A database whose only sub-opportunities belong to the opportunities `parents`; counts its reads. */
function dbWith(parents: string[]) {
    const reads: unknown[] = [];
    const db = {
        subOpportunity: {
            findMany: async ({ where }: { where: { opportunityId: { in: string[] }; isDeleted: boolean } }) => {
                reads.push(where);
                return parents.filter((id) => where.opportunityId.in.includes(id)).map((opportunityId) => ({ opportunityId }));
            },
        },
    } as unknown as TransactionClient;
    return { db, reads };
}

// Before Admin › Roles is loaded, a role name gives what it always gave: Admin everything, others their own records.
const ADMIN = { role: 'Admin' };
const SALES = { role: 'Sales Executive' };

describe('the lock of an opportunity with a sub-opportunity (CRM-694)', () => {
    it('refuses the edit with 403 PARENT_LOCKED for a role without the right', async () => {
        const { db } = dbWith(['opp-1']);
        await assert.rejects(assertParentEditable(db, SALES, 'opp-1'), (err: unknown) => err instanceof HttpError && err.statusCode === 403 && err.code === PARENT_LOCKED);
    });

    it('lets it through without a sub-opportunity, and for a role with the right', async () => {
        const { db, reads } = dbWith(['opp-1']);
        await assertParentEditable(db, SALES, 'opp-2');
        assert.deepEqual(reads, [{ opportunityId: { in: ['opp-2'] }, isDeleted: false }]);
        await assertParentEditable(db, ADMIN, 'opp-1');
        assert.equal(reads.length, 1);
    });

    it('names the locked ones of many', async () => {
        const { db } = dbWith(['opp-1', 'opp-3']);
        assert.deepEqual([...(await lockedParentIds(db, SALES, ['opp-1', 'opp-2', 'opp-3']))], ['opp-1', 'opp-3']);
        assert.equal((await lockedParentIds(db, ADMIN, ['opp-1'])).size, 0);
    });
});
