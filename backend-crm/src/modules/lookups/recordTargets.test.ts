import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RECORD_TARGETS_MAX, recordTargetsQuerySchema } from './recordTargets.js';

describe('GET /lookups/record-targets query (CRM-397)', () => {
    it('takes any module a Record link field can point to', () => {
        assert.deepEqual(recordTargetsQuerySchema.parse({ module: 'development-projects', search: ' DP-1 ' }), { module: 'development-projects', search: 'DP-1', limit: 20 });
        assert.equal(recordTargetsQuerySchema.parse({ module: 'documents' }).module, 'documents');
    });

    it('refuses other modules and caps the limit', () => {
        assert.throws(() => recordTargetsQuerySchema.parse({ module: 'users' }));
        assert.equal(recordTargetsQuerySchema.parse({ module: 'leads', limit: String(RECORD_TARGETS_MAX + 1) }).limit, 20);
    });
});
