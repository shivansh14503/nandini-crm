import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { REFERRAL_SHAPE, referralPillSql, referralSearchSql, referralStatusSql } from './referral.listQuery.js';

const user = { username: 'palak' } as AuthUser;

describe('referral list SQL', () => {
    it('reads the status as the DTO shows it (blank → Active, else Active / Inactive)', () => {
        const s = referralStatusSql();
        assert.match(s.sql, /CASE WHEN NULLIF\(LTRIM\(RTRIM\(\[r\]\.\[status\]\)\), ''\) IS NULL/);
        assert.deepEqual(s.values, ['Active', 'Active']);
        // Filters, sorting and cards see the same expression.
        const source = REFERRAL_SHAPE.specialSource?.('status');
        assert.ok(source && 'scalar' in source && source.scalar.sql === s.sql);
    });

    it('reads email addresses from the EntityEmail child rows', () => {
        const source = REFERRAL_SHAPE.specialSource?.('emailAddress');
        assert.ok(source && 'exists' in source);
        const sql = source.exists((e) => e);
        assert.match(sql.sql, /\[dbo\]\.\[EntityEmail\] AS \[e\] WHERE \[e\]\.\[referralId\] = \[r\]\.\[id\]/);
        assert.equal(REFERRAL_SHAPE.specialSource?.('name'), undefined);
    });

    it('builds the pills', () => {
        assert.match(referralPillSql('active', user)?.sql ?? '', /END\) = \?$/);
        assert.match(referralPillSql('inactive', user)?.sql ?? '', /END\) <> \?$/);
        const mine = referralPillSql('my_referrals', user);
        assert.equal(mine?.sql, '[r].[assignedTo] = ?');
        assert.deepEqual(mine?.values, ['palak']);
        assert.equal(referralPillSql('all', user), null);
    });

    it('searches the browser fields plus a phone match, with LIKE wildcards escaped', () => {
        assert.equal(referralSearchSql('   '), null);
        const text = referralSearchSql('50%_off');
        assert.ok(text);
        assert.match(text.sql, /\[r\]\.\[designation\] LIKE/);
        assert.match(text.sql, /EntityEmail/);
        assert.ok(text.values.includes('%50[%][_]off%'));
        assert.doesNotMatch(text.sql, / IN \(/);

        const phone = referralSearchSql('98765 43210');
        assert.ok(phone);
        // Still the contains (as the browser) plus the phone match on both numbers.
        assert.ok(phone.values.includes('%98765 43210%'));
        assert.match(phone.sql, /\[r\]\.\[officePhone\] (IN|LIKE)/);
    });
});
