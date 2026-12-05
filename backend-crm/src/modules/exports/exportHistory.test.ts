import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { exportLimitFor } from '../shared/listQuery/listEngine.js';
import { MAX_EXPORT_ROWS } from '../shared/listQuery/listQuery.js';
import { updateRoleSchema } from '../roles/role.validator.js';
import { toExportHistoryItem } from './exportHistory.service.js';

/** DAT-05 PR A: the export limit per role and Export history. */

describe('exportLimitFor', () => {
    afterEach(() => setSnapshotForTests(null));

    it('applies a role limit below the system limit only', () => {
        setSnapshotForTests([
            { name: 'Sales', adminPanel: false, permissions: {}, exportRowLimit: 500 },
            { name: 'Manager', adminPanel: false, permissions: {}, exportRowLimit: 50_000 },
            { name: 'Support', adminPanel: false, permissions: {} },
        ]);
        assert.deepEqual(exportLimitFor({ role: 'Sales' }), { limit: 500, roleLimited: true });
        assert.deepEqual(exportLimitFor({ role: 'Manager' }), { limit: MAX_EXPORT_ROWS, roleLimited: false });
        assert.deepEqual(exportLimitFor({ role: 'Support' }), { limit: MAX_EXPORT_ROWS, roleLimited: false });
    });

    it('never limits Super Admin', () => {
        setSnapshotForTests([{ name: 'Super Admin', adminPanel: true, permissions: {}, exportRowLimit: 10 }]);
        assert.equal(exportLimitFor({ role: 'Super Admin' }).roleLimited, false);
    });
});

describe('role export limit validation', () => {
    it('takes a whole number from 1 to 1,000,000, or null', () => {
        assert.equal(updateRoleSchema.parse({ exportRowLimit: 2000 }).exportRowLimit, 2000);
        assert.equal(updateRoleSchema.parse({ exportRowLimit: null }).exportRowLimit, null);
        assert.throws(() => updateRoleSchema.parse({ exportRowLimit: 0 }));
        assert.throws(() => updateRoleSchema.parse({ exportRowLimit: 1.5 }));
        assert.throws(() => updateRoleSchema.parse({ exportRowLimit: 1_000_001 }));
    });
});

describe('toExportHistoryItem', () => {
    const base = { id: 42n, createdAt: new Date('2026-12-05T09:00:00Z'), changedBy: 'ravi', actorRole: 'Sales', impersonatedBy: null, module: 'leads', ipAddress: '10.0.0.1' };

    it('reads the export entry', () => {
        const item = toExportHistoryItem({ ...base, changesJson: JSON.stringify({ module: 'leads', rows: 500, total: 1200, truncated: true, selection: 'view', limitedBy: 'role' }) });
        assert.equal(item.id, '42');
        assert.equal(item.moduleLabel, 'Leads');
        assert.deepEqual([item.rows, item.total, item.truncated, item.limitedBy, item.selection], [500, 1200, true, 'role', 'view']);
    });

    it('copes with older or broken entries', () => {
        const item = toExportHistoryItem({ ...base, changesJson: 'not json' });
        assert.deepEqual([item.rows, item.total, item.truncated, item.limitedBy, item.selection], [0, 0, false, null, null]);
    });
});
