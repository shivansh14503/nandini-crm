import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contactOrganizationWhere, contactsLookupQuerySchema, opportunitiesLookupQuerySchema, productsLookupQuerySchema, toCrmUserDto, type CrmUserRow } from './lookup.service.js';

const row: CrmUserRow = {
    id: 7,
    username: 'palak',
    fullName: 'Palak Sharma',
    department: null,
    role: 'Sales Executive',
    email: null,
    isActive: true,
    isGroupUser: false,
    onLeave: false,
    photo: { id: 'p-7' },
    preference: null,
};

describe('toCrmUserDto', () => {
    it('maps the directory fields; no preferences row = not out of office', () => {
        assert.deepEqual(toCrmUserDto(row, '2026-11-26'), {
            id: '7',
            name: 'Palak Sharma',
            username: 'palak',
            department: '',
            role: 'Sales Executive',
            email: '',
            status: 'Active',
            isGroupUser: false,
            onLeave: false,
            photoUrl: '/api/user-photos/p-7',
            outOfOffice: null,
        });
    });

    it('carries the out-of-office dates until their last day (the client decides whether it is active)', () => {
        const preference = { outOfOfficeFrom: new Date('2026-12-01T00:00:00.000Z'), outOfOfficeTo: new Date('2026-12-05T00:00:00.000Z'), outOfOfficeMessage: null };
        const expected = { from: '2026-12-01', to: '2026-12-05', message: null };
        assert.deepEqual(toCrmUserDto({ ...row, preference }, '2026-11-26').outOfOffice, expected);
        assert.deepEqual(toCrmUserDto({ ...row, preference }, '2026-12-05').outOfOffice, expected);
        assert.equal(toCrmUserDto({ ...row, preference }, '2026-12-06').outOfOffice, null);
    });
});

describe('contactOrganizationWhere', () => {
    it('with an id and a name, matches the id or a name-only link to the same name', () => {
        assert.deepEqual(contactOrganizationWhere('org-1', 'Acme Pvt Ltd'), {
            OR: [{ organizationId: 'org-1' }, { organizationId: null, organizationName: 'Acme Pvt Ltd' }],
        });
    });

    it('with one of them, matches only that one; with neither, everything', () => {
        assert.deepEqual(contactOrganizationWhere('org-1', undefined), { organizationId: 'org-1' });
        assert.deepEqual(contactOrganizationWhere(undefined, 'Acme Pvt Ltd'), { organizationName: 'Acme Pvt Ltd' });
        assert.deepEqual(contactOrganizationWhere(undefined, undefined), {});
    });

    it('reads both params from the query', () => {
        const parsed = contactsLookupQuerySchema.parse({ organizationId: ' org-1 ', organizationName: ' Acme ' });
        assert.deepEqual(contactOrganizationWhere(parsed.organizationId, parsed.organizationName), {
            OR: [{ organizationId: 'org-1' }, { organizationId: null, organizationName: 'Acme' }],
        });
    });
});

describe('productsLookupQuerySchema anyStatus', () => {
    it('is off unless asked for', () => {
        assert.equal(productsLookupQuerySchema.parse({}).anyStatus, undefined);
        assert.equal(productsLookupQuerySchema.parse({ anyStatus: 'true' }).anyStatus, true);
        assert.equal(productsLookupQuerySchema.parse({ anyStatus: 'false' }).anyStatus, false);
    });
});

describe('opportunitiesLookupQuerySchema', () => {
    it("takes the contract form's contact person (trimmed) next to its Closed Won stage (CRM-563)", () => {
        const parsed = opportunitiesLookupQuerySchema.parse({ salesStage: 'Closed Won', contactName: ' Vikas Srivastava ' });
        assert.equal(parsed.contactName, 'Vikas Srivastava');
        assert.equal(parsed.salesStage, 'Closed Won');
        assert.equal(opportunitiesLookupQuerySchema.parse({}).contactName, undefined);
    });
});
