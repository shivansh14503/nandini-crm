import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { searchSql, usernamesByName } from './contract.listQuery.js';

const aliases = new Map<string, string[]>([
    ['asha', ['Asha Rao', 'Asha Rao (You)']],
    ['vikram', ['Vikram Shah', 'Vikram Shah (You)']],
    ['nobody', []],
]);
const ctx = { today: '2026-11-28', timeZone: 'Asia/Kolkata', nowTime: '10:00', userAliases: aliases, countryNames: new Map<string, string>() };

describe('usernamesByName', () => {
    it('finds users by part of their full name, case-insensitively', () => {
        assert.deepEqual(usernamesByName(aliases, 'rao'), ['asha']);
        assert.deepEqual(usernamesByName(aliases, ' SHAH '), ['vikram']);
        assert.deepEqual(usernamesByName(aliases, 'a'), ['asha', 'vikram']);
    });

    it('ignores the "(You)" spellings and empty text', () => {
        assert.deepEqual(usernamesByName(aliases, 'you'), []);
        assert.deepEqual(usernamesByName(aliases, '   '), []);
    });
});

describe('searchSql', () => {
    it('uses the contract number prefix only while numbers are shown', () => {
        const shown = searchSql('ctr-0042', { ctx, extra: { showNumber: true } });
        assert.ok(shown);
        assert.match(shown.sql, /^\[ct\]\.\[contractNumber\] LIKE \?$/);
        assert.deepEqual(shown.values, ['CTR-0042%']);

        const hidden = searchSql('ctr-0042', { ctx, extra: { showNumber: false } });
        assert.ok(hidden);
        assert.doesNotMatch(hidden.sql, /contractNumber/);
        assert.match(hidden.sql, /\[ct\]\.\[contractTitle\] LIKE/);
    });

    it('matches the Contract Manager by full name', () => {
        const sql = searchSql('Vikram', { ctx, extra: { showNumber: true } });
        assert.ok(sql);
        assert.match(sql.sql, /\[ct\]\.\[contractNumber\] LIKE/);
        assert.match(sql.sql, /OPENJSON/);
        assert.ok(sql.values.includes(JSON.stringify(['vikram'])));
    });
});
