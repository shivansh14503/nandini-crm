import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CRM_MODULES, DEFAULT_FIELDS } from './formConfig.defaults.js';
import { RECORD_LINK_FIELDS, recordLinkFor } from './recordLinkFields.js';
import { updateFieldSchema } from './formConfig.validator.js';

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
        assert.deepEqual(recordLinkFor('opportunities', 'organizationName'), { idKey: 'organizationId', module: 'organizations' });
        assert.deepEqual(recordLinkFor('activities', 'relatedTo'), { idKey: 'relatedId', moduleKey: 'relatedModule' });
        assert.equal(recordLinkFor('opportunities', 'assignedTo'), null);
        assert.equal(recordLinkFor('organizations', 'memberOf'), null);
        assert.equal(recordLinkFor('leads', 'organizationName'), null);
        assert.equal(recordLinkFor('nope', 'organizationName'), null);
    });

    it('takes the switch on a field update', () => {
        assert.deepEqual(updateFieldSchema.parse({ opensRecordInNewTab: true }), { opensRecordInNewTab: true });
        assert.throws(() => updateFieldSchema.parse({ opensRecordInNewTab: 'yes' }));
    });
});
