import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { QuotationInput } from './quotation.validator.js';
import { inheritedOpportunityAssignee } from './quotation.service.js';

/** The opportunity assignee a new quotation may keep whatever the assignment rules say (SEC-07). */

const SALES = { name: 'Sales', adminPanel: false, permissions: { opportunities: { view: 'own', edit: 'own', delete: 'own' } } };
const palak: AuthUser = { id: 1, username: 'palak', role: 'Sales' };

function fakeTx(opportunity: { assignedTo: string | null; createdBy: string | null } | null) {
    const calls: unknown[] = [];
    const tx = {
        opportunity: {
            findFirst: async (args: unknown) => {
                calls.push(args);
                return opportunity;
            },
        },
    } as unknown as TransactionClient;
    return { tx, calls };
}

const input = (assignedTo: string, opportunityId: string | null = 'opp-1') => ({ assignedTo, opportunityId }) as unknown as QuotationInput;

afterEach(() => setSnapshotForTests(null));

describe('inheritedOpportunityAssignee', () => {
    it('is the opportunity’s assignee when the caller may view the opportunity', async () => {
        setSnapshotForTests([SALES], [[1, 'Sales']]);
        const { tx } = fakeTx({ assignedTo: 'ravi', createdBy: 'palak' });
        assert.equal(await inheritedOpportunityAssignee(tx, input('ravi'), palak, {}), 'ravi');
    });

    it('is nothing for an opportunity the caller can’t view, so linking one doesn’t widen whom they may assign', async () => {
        setSnapshotForTests([SALES], [[1, 'Sales']]);
        const { tx } = fakeTx({ assignedTo: 'ceo', createdBy: 'ceo' });
        assert.equal(await inheritedOpportunityAssignee(tx, input('ceo'), palak, {}), null);
    });

    it('reads nothing when the assignee is blank, themselves or there is no opportunity, or the import already read it', async () => {
        const { tx, calls } = fakeTx({ assignedTo: 'ravi', createdBy: 'palak' });
        assert.equal(await inheritedOpportunityAssignee(tx, input(''), palak, {}), null);
        assert.equal(await inheritedOpportunityAssignee(tx, input('Palak (You)'), palak, {}), null);
        assert.equal(await inheritedOpportunityAssignee(tx, input('ravi', null), palak, {}), null);
        const verified = { opportunity: { id: 'opp-1', productCategoryJson: null, lineItems: [], assignedTo: 'ravi' } };
        assert.equal(await inheritedOpportunityAssignee(tx, input('ravi'), palak, verified), 'ravi');
        assert.equal(calls.length, 0);
    });
});
