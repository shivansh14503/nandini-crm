import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_FIELDS } from '../form-configs/formConfig.defaults.js';
import { GLOBAL_SEARCH_CATEGORIES, SEARCH_MODULES } from './search.catalog.js';

/**
 * Global search's searchable fields are the module form's fields, under the same label (CRM-583): Admin › Global
 * Search once offered "Opportunity Name", a column the opportunity form doesn't have.
 */

/** Fields that stand for more than one form field, by module. */
const NOT_ONE_FORM_FIELD: Record<string, string[]> = {
    // Phone 3, Phone 4 and Phone 5 of the contact form, one entry.
    contacts: ['otherPhones'],
};

describe('global search catalog', () => {
    it("offers only fields of the module's form, under their Form Builder label", () => {
        const problems: string[] = [];
        for (const module of GLOBAL_SEARCH_CATEGORIES) {
            const form = new Map(DEFAULT_FIELDS.filter((f) => f.module === module).map((f) => [f.fieldKey, f.label]));
            for (const field of SEARCH_MODULES[module].fields) {
                const where = `${module}.${field.key} ("${field.label}")`;
                if (field.formKey) {
                    if (!form.has(field.formKey)) problems.push(`${where}: no "${field.formKey}" field on the form`);
                    else if (form.get(field.formKey) !== field.label) problems.push(`${where}: the form calls it "${form.get(field.formKey)}"`);
                } else if (field.kind !== 'recordNumber' && !field.from && !form.has(field.key) && !NOT_ONE_FORM_FIELD[module]?.includes(field.key)) {
                    problems.push(`${where}: not a field of the form`);
                }
            }
        }
        assert.deepEqual(problems, []);
    });

    it("names the submodule of every field that isn't on the module's own form", () => {
        const from = GLOBAL_SEARCH_CATEGORIES.flatMap((module) => SEARCH_MODULES[module].fields.filter((f) => f.from).map((f) => `${module}.${f.key}: ${f.from}`));
        assert.deepEqual(from, ['opportunities.subOpportunityCode: Sub-opportunities', 'opportunities.subInvoiceNo: Sub-opportunities']);
    });

    it('no longer offers Opportunity Name or the organization emails no form shows', () => {
        assert.ok(!SEARCH_MODULES.opportunities.fields.some((f) => f.key === 'opportunityName'));
        assert.ok(!SEARCH_MODULES.organizations.fields.some((f) => f.key === 'corporateEmails'));
    });
});
