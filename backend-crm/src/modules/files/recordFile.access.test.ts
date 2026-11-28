import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { AuthUser } from '../../types/user.types.js';
import { canReadRecordFile, type RecordFileAccess } from './recordFile.service.js';

const rep: AuthUser = { id: 7, username: 'ravi', role: 'Rep' };
const opp = (assignedTo: string, isDeleted = false) => ({ opportunity: { assignedTo, createdBy: 'someone', isDeleted } });
const file = (createdBy: string, documents: RecordFileAccess['documents']): RecordFileAccess => ({ createdBy, documents });

/** Own-records role: Documents and Opportunities at View Own. */
const ownRole = (documentsView: string, opportunitiesView: string) => ({
    name: 'Rep',
    adminPanel: false,
    permissions: { documents: { view: documentsView }, opportunities: { view: opportunitiesView } },
});

describe('canReadRecordFile', () => {
    afterEach(() => setSnapshotForTests(null));

    it('opens a file whose live opportunity the user may view, by Documents or Opportunities View', () => {
        setSnapshotForTests([ownRole('own', 'none')]);
        assert.equal(canReadRecordFile(rep, file('meera', [opp('ravi')])), true);
        setSnapshotForTests([ownRole('none', 'own')]);
        assert.equal(canReadRecordFile(rep, file('meera', [opp('Ravi')])), true);
    });

    it("refuses another owner's file, even to its uploader once a document links it", () => {
        setSnapshotForTests([ownRole('own', 'own')]);
        assert.equal(canReadRecordFile(rep, file('meera', [opp('meera')])), false);
        assert.equal(canReadRecordFile(rep, file('ravi', [opp('meera')])), false);
    });

    it('gives an unlinked upload only to its uploader, and nobody a file whose opportunity is deleted', () => {
        setSnapshotForTests([ownRole('all', 'all')]);
        assert.equal(canReadRecordFile(rep, file('RAVI', [])), true);
        assert.equal(canReadRecordFile(rep, file('meera', [])), false);
        assert.equal(canReadRecordFile(rep, file('meera', [opp('ravi', true)])), false);
    });
});
