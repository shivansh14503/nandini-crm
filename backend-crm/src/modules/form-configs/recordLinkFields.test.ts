import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CRM_MODULES, DEFAULT_FIELDS } from './formConfig.defaults.js';
import { RECORD_LINK_FIELDS, RECORD_LINK_TARGET_MODULES, recordLinkFor } from './recordLinkFields.js';
import { createFieldSchema, updateFieldSchema } from './formConfig.validator.js';

describe('Record link fields (CRM-380)', () => {
    it('lists only built-in fields of their module, each linking a fixed or a per-record module', () => {
        const builtIn = new Set(DEFAULT_FIELDS.map((f) => `${f.module}:${f.fieldKey}`));
        for (const [module, fields] of Object.entries(RECORD_LINK_FIELDS)) {
            for (const [fieldKey, spec] of Object.entries(fields ?? {})) {
                assert.ok(builtIn.has(`${module}:${fieldKey}`), `${module}.${fieldKey} is not a built-in field`);
                assert.ok(spec.idKey, `${module}.${fieldKey} has no id key`);
                assert.ok(Boolean(spec.module) !== Boolean(spec.moduleKey), `${module}.${fieldKey} needs exactly one of module / moduleKey`);
                if (spec.module) assert.ok((CRM_MODULES as readonly string[]).includes(spec.module), `${module}.${fieldKey} links an unknown module`);
            }
        }
    });

    it('finds the link of a listed field and none for others', () => {
        const builtIn = (module: string, fieldKey: string) => recordLinkFor({ module, fieldKey, isSystem: true, fieldType: 'text', validationRules: null });
        assert.deepEqual(builtIn('opportunities', 'organizationName'), { idKey: 'organizationId', module: 'organizations' });
        assert.deepEqual(builtIn('activities', 'relatedTo'), { idKey: 'relatedId', moduleKey: 'relatedModule' });
        assert.equal(builtIn('opportunities', 'assignedTo'), null);
        assert.equal(builtIn('organizations', 'memberOf'), null);
        assert.equal(builtIn('leads', 'organizationName'), null);
        assert.equal(builtIn('nope', 'organizationName'), null);
    });

    it('links a custom Record link field to the module it was created with (CRM-395)', () => {
        const custom = (fieldType: string, validationRules: Record<string, unknown> | null) =>
            recordLinkFor({ module: 'leads', fieldKey: 'cf_partner', isSystem: false, fieldType, validationRules });
        assert.deepEqual(custom('recordlink', { linkModule: 'contacts' }), { idKey: 'id', module: 'contacts', inValue: true });
        assert.deepEqual(custom('recordlink', { linkModule: 'documents' }), { idKey: 'id', module: 'documents', inValue: true });
        assert.equal(custom('recordlink', { linkModule: 'users' }), null);
        assert.equal(custom('recordlink', null), null);
        assert.equal(custom('text', { linkModule: 'contacts' }), null);
        // A custom field never borrows a built-in field's link by its key.
        assert.equal(recordLinkFor({ module: 'opportunities', fieldKey: 'organizationName', isSystem: false, fieldType: 'text', validationRules: null }), null);
    });

    it('requires the linked module when a Record link field is created', () => {
        const base = { module: 'leads', label: 'Partner', tabKey: 'main', sectionLabel: 'Custom' };
        assert.ok(createFieldSchema.safeParse({ ...base, fieldType: 'recordlink', validationRules: { linkModule: 'organizations' } }).success);
        assert.equal(createFieldSchema.safeParse({ ...base, fieldType: 'recordlink' }).success, false);
        assert.equal(createFieldSchema.safeParse({ ...base, fieldType: 'recordlink', validationRules: { linkModule: 'dashboards' } }).success, false);
    });

    it('offers every module with a record page as a link target (CRM-397)', () => {
        for (const module of CRM_MODULES) assert.ok((RECORD_LINK_TARGET_MODULES as readonly string[]).includes(module), `${module} is not offered`);
        assert.ok((RECORD_LINK_TARGET_MODULES as readonly string[]).includes('documents'));
    });

    it('takes the switch on a field update', () => {
        assert.deepEqual(updateFieldSchema.parse({ opensRecordInNewTab: true }), { opensRecordInNewTab: true });
        assert.throws(() => updateFieldSchema.parse({ opensRecordInNewTab: 'yes' }));
    });
});
