import { DEFAULT_FIELDS, MODULE_TABS } from '../form-configs/formConfig.defaults.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';

/**
 * For tests: the form setup of a CRM nobody customized (every built-in field of every module, no dropdown options), to
 * check that a report defined in code names only fields the built-in forms have.
 */
export const BUILT_IN_FORM_CONFIGS = {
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
