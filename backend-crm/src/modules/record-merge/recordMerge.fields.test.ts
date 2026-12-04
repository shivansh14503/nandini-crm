import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { assertPicks, buildMergedInput, defaultPhones, defaultPicks, groupDtos, mergeableFields, phoneOptions, resolvePhones } from './recordMerge.fields.js';

/** DAT-02 PR 2: field picking of a record merge (pure). */

const lead = (over: Record<string, unknown> = {}) => ({
    id: 'L1',
    leadCode: 'LD-0001',
    name: 'Asha',
    status: 'New',
    organizationName: 'Acme',
    mobile: '9811234567',
    otherPhone: '',
    emailAddress: [],
    designation: '',
    primaryAddress: 'MG Road',
    primaryCity: 'Pune',
    otherAddress: '',
    copyAddressFromLeft: false,
    customFields: { size: 'L' },
    createdAt: '2026-01-01',
    ...over,
});

describe('mergeableFields', () => {
    it('lists built-in and custom fields, without never-picked keys, emails or phones', () => {
        const fields = mergeableFields('leads', null, lead(), lead({ id: 'L2', leadCode: 'LD-0002', designation: 'CEO', customFields: { tier: 'Gold' } }));
        const keys = fields.map((f) => f.key);
        assert.ok(keys.includes('name'));
        assert.ok(keys.includes('designation'));
        assert.ok(keys.includes('customFields.size'));
        assert.ok(keys.includes('customFields.tier'));
        for (const never of ['id', 'leadCode', 'status', 'createdAt', 'emailAddress', 'mobile', 'otherPhone']) assert.ok(!keys.includes(never), never);
        assert.equal(fields.find((f) => f.key === 'designation')?.differs, true);
        assert.equal(fields.find((f) => f.key === 'name')?.differs, false);
        assert.equal(fields.find((f) => f.key === 'primaryAddress')?.group, 'address.primary');
    });

    it('drops a custom key the form no longer defines and marks an archived one unpickable', () => {
        const config = {
            fields: [
                { fieldKey: 'size', isSystem: false, isActive: false, label: 'Size', fieldType: 'text', sectionLabel: 'More' },
            ],
        } as never;
        const fields = mergeableFields('leads', config, lead(), lead({ customFields: { size: 'M', gone: 'x' } }));
        const size = fields.find((f) => f.key === 'customFields.size');
        assert.equal(size?.pickable, false);
        assert.ok(!fields.some((f) => f.key === 'customFields.gone'));
    });
});

describe('defaultPicks / assertPicks', () => {
    it('takes the loser only where the survivor is blank; groups whole', () => {
        const s = lead({ designation: '', primaryAddress: '', primaryCity: '' });
        const l = lead({ designation: 'CEO', primaryAddress: 'Park St', primaryCity: 'Delhi' });
        const fields = mergeableFields('leads', null, s, l);
        const picks = defaultPicks('leads', fields, s, l);
        assert.equal(picks.designation, 'loser');
        assert.equal(picks.name, 'survivor');
        assert.equal(picks['address.primary'], 'loser');
        assert.equal(picks.primaryAddress, undefined);
    });

    it('refuses group members, never-picked and unknown keys', () => {
        const fields = mergeableFields('leads', null, lead(), lead());
        assert.throws(() => assertPicks('leads', { primaryAddress: 'loser' }, fields), (err: HttpError) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR');
        assert.throws(() => assertPicks('leads', { leadCode: 'loser' }, fields), HttpError);
        assert.throws(() => assertPicks('leads', { nope: 'loser' }, fields), HttpError);
        assert.doesNotThrow(() => assertPicks('leads', { 'address.primary': 'loser', name: 'loser', 'customFields.size': 'survivor' }, fields));
    });

    it('reports group differences', () => {
        const groups = groupDtos('leads', lead(), lead({ primaryAddress: 'Other' }));
        assert.equal(groups.find((g) => g.key === 'address.primary')?.differs, true);
    });
});

describe('phones', () => {
    it('de-duplicates numbers by E.164 key and fills empty slots from the loser', () => {
        const s = lead({ mobile: '9811234567', otherPhone: '' });
        const l = lead({ mobile: '+919811234567', otherPhone: '9822222222' });
        const options = phoneOptions('leads', s, l);
        assert.equal(options.length, 2);
        assert.equal(options[0].value, '+919811234567');
        const defaults = defaultPhones('leads', s, l);
        assert.deepEqual(defaults, { mobile: '+919811234567', otherPhone: '9822222222' });
    });

    it('refuses a number neither record holds, the same number twice, and a blank required slot', () => {
        const contact = { mobile: '9811234567', officePhone: '9822222222' };
        assert.throws(() => resolvePhones('contacts', contact, {}, { mobile: '9000000000' }), HttpError);
        assert.throws(() => resolvePhones('contacts', contact, {}, { officePhone: '9811234567' }), HttpError);
        assert.throws(() => resolvePhones('contacts', contact, {}, { mobile: null }), HttpError);
    });

    it('warns about a loser number left out', () => {
        const { slots, warnings } = resolvePhones('leads', lead({ mobile: '9811234567' }), lead({ mobile: '9833333333' }), { otherPhone: null });
        assert.equal(slots.mobile, '9811234567');
        assert.equal(slots.otherPhone, null);
        assert.equal(warnings.length, 1);
        assert.equal(warnings[0].code, 'PHONE_DROPPED');
    });
});

describe('buildMergedInput', () => {
    it('keeps the survivor for a missing pick and takes picked values and groups from the loser', () => {
        const s = lead({ designation: 'CTO' });
        const l = lead({ id: 'L2', designation: 'CEO', name: 'Asha K', primaryAddress: 'Park St', customFields: { size: 'S', tier: 'Gold' } });
        const { merged, groupSides } = buildMergedInput('leads', s, l, { name: 'loser', 'address.primary': 'loser', 'customFields.tier': 'loser' }, { mobile: '9811234567', otherPhone: null });
        assert.equal(merged.id, 'L1');
        assert.equal(merged.name, 'Asha K');
        assert.equal(merged.designation, 'CTO');
        assert.equal(merged.primaryAddress, 'Park St');
        assert.deepEqual(merged.customFields, { size: 'L', tier: 'Gold' });
        assert.equal(merged.otherPhone, '');
        assert.equal(groupSides['address.primary'], 'loser');
    });

    it('switches a copy flag off when the copied address comes from the other record', () => {
        const s = lead({ copyAddressFromLeft: true });
        const { merged } = buildMergedInput('leads', s, lead(), { 'address.primary': 'loser' });
        assert.equal(merged.copyAddressFromLeft, false);
    });

    it('gives a contact the loser’s primary flag with its organization, and keeps one primary on the same organization', () => {
        const s = { organizationId: 'O1', organizationName: 'Acme', isPrimaryContact: false };
        const l = { organizationId: 'O1', organizationName: 'Acme', isPrimaryContact: true };
        assert.equal(buildMergedInput('contacts', s, l, {}).merged.isPrimaryContact, true);
        const other = { organizationId: 'O2', organizationName: 'Beta', isPrimaryContact: true };
        assert.equal(buildMergedInput('contacts', s, other, {}).merged.isPrimaryContact, false);
        assert.equal(buildMergedInput('contacts', s, other, { organization: 'loser' }).merged.isPrimaryContact, true);
    });

    it('clears an organization parent that names the loser', () => {
        const s = { organizationName: 'Acme Retail', memberOf: 'Acme', parentOrganizationId: 'O2' };
        const l = { id: 'O2', organizationName: 'Acme' };
        const { merged, warnings } = buildMergedInput('organizations', s, l, {});
        assert.equal(merged.memberOf, '');
        assert.equal(warnings[0].code, 'PARENT_WAS_LOSER');
    });
});
