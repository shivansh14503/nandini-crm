import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import type { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { assertNoDocument } from './document.write.js';

type OpportunityRow = Parameters<typeof assertNoDocument>[0];

const OWNER = { id: 1, username: 'asha', role: 'Own docs' } as AuthUser;
const OTHER = { id: 2, username: 'ravi', role: 'Own docs' } as AuthUser;
const opportunity = (document: unknown) => ({ opportunityCode: 'OPP-0042', organizationName: 'Asha Traders', assignedTo: 'asha', createdBy: 'asha', document }) as unknown as OpportunityRow;
const refusal = (row: OpportunityRow, user: AuthUser): HttpError => {
    try {
        assertNoDocument(row, user);
    } catch (err) {
        return err as HttpError;
    }
    throw new Error('not refused');
};

describe('one document per opportunity (CRM-693)', () => {
    before(() => setSnapshotForTests([{ name: 'Own docs', adminPanel: false, permissions: { documents: { view: 'own', create: 'all', edit: 'own' } } }]));
    after(() => setSnapshotForTests(null));

    it('passes an opportunity without a document', () => {
        assert.doesNotThrow(() => assertNoDocument(opportunity(null), OWNER));
    });

    it('answers 409 DUPLICATE_RECORD with the document to open', () => {
        const err = refusal(opportunity({ id: 'd1', documentNo: 'PO-7', documentFile: null }), OWNER);
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'DUPLICATE_RECORD');
        const [match] = err.duplicates!.matches;
        assert.deepEqual([match.module, match.visible, match.id, match.name, match.organizationName], ['documents', true, 'd1', 'PO-7', 'Asha Traders']);
    });

    it("doesn't name a document the user can't open", () => {
        const [match] = refusal(opportunity({ id: 'd1', documentNo: 'PO-7', documentFile: null }), OTHER).duplicates!.matches;
        assert.deepEqual([match.visible, match.id, match.name], [false, undefined, undefined]);
    });
});
