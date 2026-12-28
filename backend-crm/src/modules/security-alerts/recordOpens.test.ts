import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultAlertRules } from './alertRules.setting.js';
import { farMoreThanUsual, recordOpensSql, usualOpens } from './recordOpens.js';

describe('many records opened (CRM-712)', () => {
    const rule = { ...defaultAlertRules().recordsOpened, records: 100, timesUsual: 3 };

    it('knows the usual day from three days on, counting only days with something opened', () => {
        assert.equal(usualOpens(90, 2), null);
        assert.equal(usualOpens(90, 3), 30);
        assert.equal(usualOpens(0, 0), null);
    });

    it('needs the number of the rule and so many times the usual day', () => {
        assert.equal(farMoreThanUsual(99, 5, rule), false, 'twenty times the usual, but few');
        assert.equal(farMoreThanUsual(100, 5, rule), true);
        assert.equal(farMoreThanUsual(240, 100, rule), false, 'a telecaller’s busy day');
        assert.equal(farMoreThanUsual(300, 100, rule), true);
    });

    it('takes the number of the rule for the usual day of somebody new', () => {
        assert.equal(farMoreThanUsual(299, null, rule), false);
        assert.equal(farMoreThanUsual(300, null, rule), true);
    });

    it('counts a day of the business calendar and the two weeks before it, parameterised', () => {
        const sql = recordOpensSql('2026-12-26', 100);
        const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
        assert.deepEqual(sql.values, [day('2026-12-26'), 100, day('2026-12-12'), day('2026-12-26')]);
    });
});
