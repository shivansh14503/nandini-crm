import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_CATEGORIES, DEFAULT_FIELDS, FIXED_OPTION_CATEGORY_KEYS, MODULE_TABS, type DefaultCategory } from '../form-configs/formConfig.defaults.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { reportCatalog } from './report.catalog.js';
import { reportDefinitionSchema } from './report.definition.js';
import { unknownDefinitionKeys } from './report.service.js';
import { RENEWAL_WINDOW_DAYS, standardReports } from './report.standard.js';

/** RPT-03 (Jira CRM-321): every standard report reads on the built-in forms and names only system dropdown values. */

const configs = {
    categories: [],
    fieldsByModule: Object.fromEntries(
        Object.keys(MODULE_TABS).map((module) => [
            module,
            DEFAULT_FIELDS.filter((f) => f.module === module).map(
                (f) =>
                    ({
                        ...f,
                        id: `${module}.${f.fieldKey}`,
                        tabLabel: null,
                        sectionKey: f.sectionLabel,
                        isSystem: true,
                        isActive: true,
                        isVisibleInForm: true,
                        isDeleted: false,
                        dropdownCategoryId: null,
                        dropdownCategoryKey: f.dropdownCategoryKey ?? null,
                    }) as unknown as FormFieldDefinitionDto,
            ),
        ]),
    ),
    moduleTabs: MODULE_TABS,
    moduleSettings: {},
} as unknown as FormConfigsPayload;

const TODAY = '2026-12-08';

describe('standardReports', () => {
    const reports = standardReports(TODAY);

    it('have unique ids and valid definitions', () => {
        assert.equal(new Set(reports.map((r) => r.id)).size, reports.length);
        for (const r of reports) assert.ok(reportDefinitionSchema.safeParse(r.definition).success, r.id);
    });

    it('name only fields the built-in forms have', () => {
        for (const r of reports) {
            assert.deepEqual(unknownDefinitionKeys(r.definition, reportCatalog(configs, r.module)), [], r.id);
            const fieldKeys = new Set(DEFAULT_FIELDS.filter((f) => f.module === r.module).map((f) => f.fieldKey));
            for (const key of Object.keys(r.definition.criteria?.conditions ?? {})) assert.ok(fieldKeys.has(key), `${r.id}: filter on ${key}`);
        }
    });

    it('filter only on dropdown values an admin cannot remove', () => {
        for (const r of reports) {
            for (const [key, condition] of Object.entries(r.definition.criteria?.conditions ?? {})) {
                if (!condition.values) continue;
                const field = DEFAULT_FIELDS.find((f) => f.module === r.module && f.fieldKey === key);
                const category: DefaultCategory | undefined = DEFAULT_CATEGORIES.find((c) => c.key === field?.dropdownCategoryKey);
                assert.ok(category, `${r.id}: ${key} is a dropdown`);
                for (const value of condition.values) {
                    const option: DefaultCategory['options'][number] | undefined = category.options.find((o) => (typeof o === 'string' ? o : o.value) === value);
                    const fixed: boolean = FIXED_OPTION_CATEGORY_KEYS.has(category.key) || (typeof option === 'object' && option.isSystem === true);
                    assert.ok(option && fixed, `${r.id}: ${key} = ${value} is a system option`);
                }
            }
        }
    });

    it('work out their date windows from today', () => {
        const renewals = reports.find((r) => r.id === 'contract-renewals');
        assert.deepEqual(renewals?.definition.criteria?.conditions.endDate, { op: 'between', value: TODAY, value2: '2027-03-08' });
        assert.equal(RENEWAL_WINDOW_DAYS, 90);
        const activities = reports.find((r) => r.id === 'activities-by-person');
        assert.deepEqual(activities?.definition.criteria?.conditions.startAt, { op: 'between', value: '2026-11-09', value2: TODAY });
    });
});
