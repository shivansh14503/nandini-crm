import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ackChanges, DUPLICATES_ACKNOWLEDGED_KEY, restoreAckChanges } from './duplicateAudit.js';

describe('acknowledged duplicates on the audit entry', () => {
    const ack = [{ ruleId: 'contacts.mobile', module: 'contacts', id: 'c1', code: 'CON-1', field: 'mobile', value: '+919811234567' }];

    it('adds _duplicatesAcknowledged only when something was acknowledged', () => {
        assert.deepEqual(ackChanges([]), {});
        assert.deepEqual(ackChanges(ack), { [DUPLICATES_ACKNOWLEDGED_KEY]: ack });
        assert.equal(DUPLICATES_ACKNOWLEDGED_KEY, '_duplicatesAcknowledged');
    });

    it('gives a RESTORE entry changes only for acknowledged duplicates', () => {
        assert.equal(restoreAckChanges([]), undefined);
        assert.deepEqual(restoreAckChanges(ack), { _duplicatesAcknowledged: ack });
    });
});
