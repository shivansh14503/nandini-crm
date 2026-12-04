import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runAsRevertOf, runWithAuditOrigin } from '../../services/auditContext.js';
import { currentDuplicatePolicy, runWithDuplicatePolicy } from './duplicatePolicy.js';
import { inRequest } from './testing/fakes.js';

describe('duplicate policy', () => {
    it('defaults to refuse with no tokens outside a request', () => {
        assert.deepEqual(currentDuplicatePolicy(), { onWarn: 'refuse', updateMode: 'rules', exclude: [], tokens: [] });
    });

    it('merges nested scopes: the inner onWarn wins, exclusions add up', () => {
        runWithDuplicatePolicy({ onWarn: 'accept', exclude: [{ module: 'leads', id: 'l1' }] }, () => {
            runWithDuplicatePolicy({ exclude: [{ module: 'organizations', id: 'o1' }], updateMode: 'changedOnly' }, () => {
                const p = currentDuplicatePolicy();
                assert.equal(p.onWarn, 'accept');
                assert.equal(p.updateMode, 'changedOnly');
                assert.deepEqual(p.exclude, [{ module: 'leads', id: 'l1' }, { module: 'organizations', id: 'o1' }]);
                runWithDuplicatePolicy({ onWarn: 'refuse' }, () => assert.equal(currentDuplicatePolicy().onWarn, 'refuse'));
            });
            assert.deepEqual(currentDuplicatePolicy().exclude, [{ module: 'leads', id: 'l1' }]);
        });
    });

    it("reads the request's X-Duplicate-Ack header, also while an undo runs", async () => {
        await inRequest({ 'X-Duplicate-Ack': 'v1.a.b, v1.c.d' }, () => {
            assert.deepEqual(currentDuplicatePolicy().tokens, ['v1.a.b', 'v1.c.d']);
            runAsRevertOf({ id: 'e1', entityType: 'Contact', entityId: 'c1' }, () => assert.deepEqual(currentDuplicatePolicy().tokens, ['v1.a.b', 'v1.c.d']));
        });
    });

    it('carries no tokens into an import or job (runWithAuditOrigin)', async () => {
        await inRequest({ 'X-Duplicate-Ack': 'v1.a.b' }, () => {
            runWithAuditOrigin({ source: 'IMPORT' }, () => assert.deepEqual(currentDuplicatePolicy().tokens, []));
        });
    });
});
