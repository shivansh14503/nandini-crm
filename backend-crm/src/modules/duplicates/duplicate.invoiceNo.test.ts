import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { buildRuleFieldCatalog } from './core/catalog.js';
import { defaultRulesFor, type DupModule } from './core/rules.js';
import { DuplicateError, enforceDuplicateRules } from './duplicate.engine.js';
import { fakeSource, fakeTx, type FakeCandidate } from './testing/fakes.js';

/** CRM-477: an Invoice No is used once across opportunities and sub-opportunities. */

const admin: AuthUser = { id: 1, username: 'asha', role: 'Super Admin' };

const row = (module: DupModule, id: string, code: string, name: string, invoiceNo: string): FakeCandidate => ({
    module,
    id,
    code,
    name,
    organizationName: 'Acme Traders',
    assignedTo: 'asha',
    createdBy: 'asha',
    values: { invoiceNo },
});

async function refusal(module: DupModule, invoiceNo: string, rows: FakeCandidate[], shown: string[] = ['opportunity']): Promise<DuplicateError> {
    const { tx } = fakeTx({ shown, users: [{ username: 'asha', fullName: 'Asha K' }] });
    const { source } = fakeSource(rows);
    try {
        await enforceDuplicateRules(tx, { module, trigger: 'create', values: { invoiceNo } }, admin, { rules: defaultRulesFor(module), source });
    } catch (err) {
        if (err instanceof DuplicateError) return err;
        throw err;
    }
    assert.fail('expected a DuplicateError');
}

describe('Invoice No duplicate rule (CRM-477)', () => {
    afterEach(() => setSnapshotForTests(null));

    it('refuses an opportunity Invoice No already on a sub-opportunity, naming it with a link', async () => {
        const err = await refusal('opportunities', 'INV-7', [row('sub-opportunities', 's1', 'OPP-0042-S1', 'OPP-0042-S1', 'INV-7')]);
        assert.equal(err.code, 'DUPLICATE_RECORD');
        assert.equal(err.message, 'Invoice No INV-7 is already used on sub-opportunity OPP-0042-S1.');
        assert.deepEqual(err.errors, [{ message: err.message, path: ['invoiceNo'] }]);
        const match = err.duplicates?.matches[0];
        assert.equal(match?.module, 'sub-opportunities');
        assert.equal(match?.id, 's1');
        assert.equal(match?.visible, true);
    });

    it('refuses a sub-opportunity Invoice No already on an opportunity billed in full', async () => {
        const err = await refusal('sub-opportunities', 'INV-9', [row('opportunities', 'o1', 'OPP-0007', 'AMC renewal', 'INV-9')]);
        assert.equal(err.code, 'DUPLICATE_RECORD');
        assert.equal(err.message, 'Invoice No INV-9 is already used on opportunity OPP-0007 · AMC renewal.');
        assert.equal(err.duplicates?.matches[0].module, 'opportunities');
    });

    it("hides the opportunity's number when its Document Series numbers aren't shown", async () => {
        const err = await refusal('sub-opportunities', 'INV-9', [row('opportunities', 'o1', 'OPP-0007', 'AMC renewal', 'INV-9')], []);
        assert.equal(err.message, 'Invoice No INV-9 is already used on opportunity "AMC renewal".');
    });

    it('offers rules on the Invoice No only, never "Same value" rules on the other opportunity fields', () => {
        const { fields } = buildRuleFieldCatalog({ opportunities: [{ fieldKey: 'salesStage', label: 'Sales Stage', fieldType: 'select', isSystem: true }] });
        assert.deepEqual(Object.keys(fields.opportunities), ['invoiceNo']);
        assert.deepEqual(Object.keys(fields['sub-opportunities']), ['invoiceNo']);
    });
});
