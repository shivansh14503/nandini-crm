import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { pillSql, RECENT_WINDOW_MS, searchSql, type ContactParts } from './contact.listQuery.js';

const user = (username: string): AuthUser => ({ id: 1, username, role: 'Admin' });
const parts = (showNumber: boolean) => ({ extra: { showNumber } }) as unknown as ContactParts;

describe('contact list pills', () => {
    it('My Contacts is one assignee, and nothing without a username', () => {
        const mine = pillSql('my_contacts', user('mittal.sharma'));
        assert.match(mine?.sql ?? '', /\[c\]\.\[assignedTo\] = \?/);
        assert.deepEqual(mine?.values, ['mittal.sharma']);
        assert.equal(pillSql('my_contacts', user(''))?.sql, '1 = 0');
    });

    it('Recently Added is a rolling 7 × 24 h window', () => {
        const before = Date.now();
        const recent = pillSql('recently_added', user('a'));
        const since = recent?.values[0] as Date;
        assert.ok(since instanceof Date);
        assert.ok(Math.abs(before - RECENT_WINDOW_MS - since.getTime()) < 5_000);
        assert.equal(pillSql('primary', user('a'))?.sql, '[c].[isPrimaryContact] = 1');
        assert.equal(pillSql('nope', user('a')), null);
    });
});

describe('contact list search', () => {
    it('a contact code matches the code prefix only', () => {
        const sql = searchSql('con-12', parts(true));
        assert.equal(sql?.sql, '[c].[contactCode] LIKE ?');
        assert.deepEqual(sql?.values, ['CON-12%']);
    });

    it('matches the code only while numbers are shown, and escapes LIKE wildcards', () => {
        const hidden = searchSql('50%_off', parts(false));
        assert.ok(!hidden?.sql.includes('[contactCode]'));
        assert.ok(hidden?.values.every((v) => v === '%50[%][_]off%'));
        assert.ok(searchSql('acme', parts(true))?.sql.includes('[c].[contactCode] LIKE'));
    });

    it('a phone number also matches its stored forms on mobile / office phone', () => {
        const sql = searchSql('+91 98110 10004', parts(false));
        assert.match(sql?.sql ?? '', /\[c\]\.\[mobile\] IN \(/);
        assert.match(sql?.sql ?? '', /\[c\]\.\[officePhone\] IN \(/);
        assert.ok(sql?.values.includes('+919811010004'));
    });
});

describe('contact list derived columns', () => {
    it('sorts by Location and by the organization\'s Customer Type, over the organizations the user may view', async () => {
        const { sortExprFor } = await import('./contact.listQuery.js');
        const configs = { fieldsByModule: { contacts: [] }, categories: [] } as unknown as ContactParts['configs'];
        const type = sortExprFor('organizationCustomerType', { configs, user: user('palak') })!;
        assert.match(type.sql, /ISNULL\(\[o\]\.\[customerType\], ''\)/);
        assert.match(type.sql, /\[o\]\.\[id\] = \[c\]\.\[organizationId\]/);
        assert.match(type.sql, /\[o\]\.\[organizationName\] = LTRIM\(RTRIM\(\[c\]\.\[organizationName\]\)\)/);
        assert.match(sortExprFor('location', { configs, user: user('palak') })?.sql ?? '', /CONCAT_WS/);
        assert.equal(sortExprFor('name', { configs, user: user('palak') }), null);
    });
});

describe('contact list organization filter (CRM-244)', () => {
    it("matches the contact's organization by exact trimmed name, not contains", async () => {
        const { optionsField, col } = await import('../shared/listQuery/criteriaSql.js');
        const { CONTACT_ORGANIZATION_FILTER } = await import('./contact.listQuery.js');
        assert.equal(CONTACT_ORGANIZATION_FILTER, 'contactOrganization');
        const field = optionsField(CONTACT_ORGANIZATION_FILTER, { scalar: col('c', 'organizationName') });
        const sql = field.match({ op: 'in', values: [' Acme Pvt Ltd '] }, {} as never);
        assert.match(sql?.sql ?? '', /LTRIM\(RTRIM\(\[c\]\.\[organizationName\]\)\)/);
        assert.ok(!(sql?.sql ?? '').includes('LIKE'));
        assert.ok(sql?.values.some((v) => String(v).includes('Acme Pvt Ltd')));
    });
});
