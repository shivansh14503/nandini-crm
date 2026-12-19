import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changeChannelOf, conditionKeys, flattenRelated, isExtraField, moduleOwnExtraFields, relatedConditionFields, runConditionFields, RUN_FIELDS } from './workflow.context.js';

describe('workflow condition extras (CRM-631)', () => {
    it('tells how a change was made', () => {
        assert.equal(changeChannelOf({ actor: 'asha', source: 'UI', requestId: 'r1' }), 'form');
        assert.equal(changeChannelOf({ actor: 'asha', source: 'IMPORT', requestId: 'r1' }), 'import');
        assert.equal(changeChannelOf({ actor: 'asha', source: 'API', requestId: 'r1' }), 'api');
        assert.equal(changeChannelOf({ actor: 'asha', source: 'JOB', requestId: 'run-7' }), 'background');
        assert.equal(changeChannelOf({ actor: 'workflow', source: 'JOB', requestId: 'wf1.rule-1' }), 'workflow');
        assert.equal(changeChannelOf({ actor: 'asha', source: null, requestId: null }), 'background');
    });

    it('collects the field keys a condition tree names, nested groups included', () => {
        const keys = conditionKeys({
            match: 'all',
            conditions: [
                { field: 'status', op: 'in', values: ['Hot'] },
                { match: 'any', conditions: [{ field: 'organization.industry', op: 'not_empty' }, { field: RUN_FIELDS.changedBy, op: 'in', values: ['asha'] }] },
            ],
        });
        assert.deepEqual([...keys].sort(), ['organization.industry', 'run.changedBy', 'status']);
        assert.equal(isExtraField('status'), false);
        assert.equal(isExtraField('organization.industry'), true);
    });

    it('prefixes a related record’s fields and values', () => {
        const fields = relatedConditionFields('organization', 'Organization', [{ key: 'industry', label: 'Industry', kind: 'text' }]);
        assert.deepEqual(fields, [{ key: 'organization.industry', label: 'Organization › Industry', kind: 'text' }]);
        assert.deepEqual(flattenRelated('contact', { name: 'Ravi', customFields: { po_number: 'P1' } }), { 'contact.po_number': 'P1', 'contact.name': 'Ravi' });
    });

    it('offers "made by the owner" only on modules with an owner', () => {
        const keys = (hasOwner: boolean) => runConditionFields([{ value: 'asha', label: 'Asha' }], ['Sales'], hasOwner).map((f) => f.key);
        assert.ok(keys(true).includes(RUN_FIELDS.changedByOwner));
        assert.ok(!keys(false).includes(RUN_FIELDS.changedByOwner));
        const by = runConditionFields([{ value: 'asha', label: 'Asha' }], [], true).find((f) => f.key === RUN_FIELDS.changedBy);
        assert.deepEqual(by?.options?.map((o) => o.value), ['asha', 'workflow', 'system']);
    });
});

describe('development project workflows (CRM-638)', () => {
    it('lets a development project rule test its Status, which no form field holds', () => {
        const [status] = moduleOwnExtraFields('development-projects');
        assert.equal(status.key, 'status');
        assert.equal(status.kind, 'options');
        assert.ok(status.options?.some((o) => o.value === 'On Hold'));
        assert.equal(isExtraField('status'), false);
        assert.deepEqual(moduleOwnExtraFields('leads').map((f) => f.key), ['approvalStatus']);
    });
});

describe('Approval Status in workflow conditions (CRM-652)', () => {
    it('offers every approval module its Approval Status, with the words records show', () => {
        const [status] = moduleOwnExtraFields('quotations');
        assert.equal(status.key, 'approvalStatus');
        assert.equal(status.label, 'Approval Status');
        assert.deepEqual(status.options?.map((o) => o.value), ['Needs Approval', 'Waiting for Approval', 'Approved', 'Rejected', 'Recalled']);
        assert.deepEqual(moduleOwnExtraFields('development-projects').map((f) => f.key), ['status', 'approvalStatus']);
    });
});

