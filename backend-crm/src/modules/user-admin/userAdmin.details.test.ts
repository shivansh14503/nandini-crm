import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activityLabel, recordSummary } from './userAdmin.details.js';

describe('user details (CRM-497)', () => {
    it('totals records per module, a repeating series counting as one open record', () => {
        const summary = recordSummary([
            { module: 'leads', label: 'Leads', all: 10, open: 4 },
            { module: 'activities', label: 'Activities', all: 3, open: 1, series: 2 },
        ]);
        assert.deepEqual(summary, {
            total: 15,
            open: 7,
            modules: [
                { module: 'leads', label: 'Leads', all: 10, open: 4 },
                { module: 'activities', label: 'Activities', all: 3, open: 1, series: 2 },
            ],
        });
    });

    it('labels the newest entry with its action and record, or its module', () => {
        assert.equal(activityLabel({ actionLabel: 'Updated', moduleLabel: 'Leads', entityLabel: 'Asha Traders' }), 'Updated · Asha Traders');
        assert.equal(activityLabel({ actionLabel: 'Signed in', moduleLabel: 'Sign-in', entityLabel: null }), 'Signed in · Sign-in');
    });
});
