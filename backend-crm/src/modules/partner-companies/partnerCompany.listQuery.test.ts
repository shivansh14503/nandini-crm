import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countryCodesByName, usernamesByName } from './partnerCompany.listQuery.js';

describe('partner company list search helpers', () => {
    it('finds country codes by a part of the name, case-insensitively', () => {
        const names = new Map([
            ['IN', 'India'],
            ['ID', 'Indonesia'],
            ['DE', 'Germany'],
        ]);
        assert.deepEqual(countryCodesByName(names, 'INDI'), ['IN']);
        assert.deepEqual(countryCodesByName(names, 'ind'), ['IN', 'ID']);
        // The code itself is not the name.
        assert.deepEqual(countryCodesByName(names, 'de'), []);
    });

    it('finds usernames by their full name only (not the "(You)" alias)', () => {
        const aliases = new Map([
            ['mittal.sharma', ['Mittal Sharma', 'Mittal Sharma (You)']],
            ['palak', []],
        ]);
        assert.deepEqual(usernamesByName(aliases, 'sharma'), ['mittal.sharma']);
        assert.deepEqual(usernamesByName(aliases, 'you'), []);
        assert.deepEqual(usernamesByName(aliases, 'palak'), []);
    });
});
