import { WORKFLOW_MODULE_INFO } from './workflow.modules.js';
import type { AuthUser } from '../../types/user.types.js';
import type { ApiFieldError } from '../../utils/httpError.js';
import { addDays } from '../../utils/zonedTime.js';
import { buildModuleFieldConfig, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { buildImportPayload, CUSTOM_FIELD_PREFIX, importableFields } from '../imports/importValues.js';
import { CREATE_RECORD_MODULES, type CreateRecordModule } from './workflow.constants.js';
import type { CreateRecordField } from './workflow.core.js';

/**
 * "Create a record" (CRM-635): a new lead, contact, organization, ticket or referral made from field values the way an
 * import row is (`buildImportPayload`: a dropdown takes an option's value or label, dates are read day first, Yes / No
 * for checkboxes), then saved through the module's service, which applies the form's required fields and rules.
 */

/** The services a new record is saved through (the module's own create, with its rules and record event). */
export type CreateService = { create(body: unknown, user: AuthUser): Promise<object> };

/** Owner field of the modules a workflow creates in; filled from the record's owner when the rule leaves it out. */
const OWNER_FIELD = 'assignedTo';
const DATE_TYPES: ReadonlySet<string> = new Set(['date', 'datetime']);

export interface CreatableField {
    key: string;
    label: string;
    fieldType: string;
    isRequired: boolean;
    /** A dropdown's active option values (empty: free text). */
    options: string[];
}

export interface CreateTarget {
    module: CreateRecordModule;
    /** "Ticket", "Lead"… */
    label: string;
    fields: CreatableField[];
}

const singular = (module: CreateRecordModule) => {
    const name = WORKFLOW_MODULE_INFO[module].singular;
    return `${name[0].toUpperCase()}${name.slice(1)}`;
};

/** The key a value is stored under in an import-style row (custom fields under `customFields.`). */
const cellKey = (field: { fieldKey: string; isSystem: boolean }) => (field.isSystem ? field.fieldKey : `${CUSTOM_FIELD_PREFIX}${field.fieldKey}`);

function creatableOf(config: ModuleFieldConfig): CreatableField[] {
    return importableFields(config).map((f) => ({
        key: f.fieldKey,
        label: f.label,
        fieldType: f.fieldType,
        isRequired: f.isRequired,
        options: f.dropdownCategoryId ? [...new Set(config.optionLookup?.get(f.dropdownCategoryId)?.values() ?? [])] : [],
    }));
}

/** What "Create a record" can make, with the fields of each module's creation form. */
export function createTargets(configs: FormConfigsPayload): CreateTarget[] {
    return CREATE_RECORD_MODULES.map((module) => ({ module, label: singular(module), fields: creatableOf(buildModuleFieldConfig(configs, module)) }));
}

/** Problems of a "Create a record" action against the target's form; `at` builds an error path under the action. */
export function createRecordProblems(
    action: { targetModule: CreateRecordModule; fields: readonly CreateRecordField[] },
    configs: FormConfigsPayload,
    sourceHasOwner: boolean,
    at: (...path: string[]) => string[],
): ApiFieldError[] {
    const fields = new Map(creatableOf(buildModuleFieldConfig(configs, action.targetModule)).map((f) => [f.key, f]));
    const errors: ApiFieldError[] = [];
    const seen = new Set<string>();
    action.fields.forEach((entry, i) => {
        const field = fields.get(entry.fieldKey);
        if (!field) errors.push({ path: at('fields', String(i), 'fieldKey'), message: `"${entry.fieldKey}" is not a field of the ${singular(action.targetModule).toLowerCase()} form.` });
        else if (seen.has(entry.fieldKey)) errors.push({ path: at('fields', String(i), 'fieldKey'), message: `${field.label} is set twice.` });
        else if (entry.days !== null && !DATE_TYPES.has(field.fieldType)) errors.push({ path: at('fields', String(i), 'days'), message: `${field.label} is not a date field.` });
        else if (entry.days === null && !entry.value.trim()) errors.push({ path: at('fields', String(i), 'value'), message: `Enter the ${field.label}.` });
        seen.add(entry.fieldKey);
    });
    const missing = [...fields.values()].filter((f) => f.isRequired && !seen.has(f.key) && !(f.key === OWNER_FIELD && sourceHasOwner));
    if (missing.length) {
        errors.push({ path: at('fields'), message: `The ${singular(action.targetModule).toLowerCase()} form needs: ${missing.map((f) => f.label).join(', ')}.` });
    }
    return errors;
}

/** `HH:mm` of the next full hour (a date-time "today plus N days" is due then; 23:59 late in the evening). */
function nextHour(now: string): string {
    const hour = Number(now.slice(11, 13)) + 1;
    return hour > 23 ? '23:59' : `${String(hour).padStart(2, '0')}:00`;
}

/**
 * The new record's payload: each value filled (`fill`: merge fields), read like an import cell, plus the record's owner
 * as the new record's when the rule sets none. Throws 400 naming a value the field can't take. Pure but for `fill`.
 */
export function createRecordPayload(
    action: { targetModule: CreateRecordModule; fields: readonly CreateRecordField[] },
    configs: FormConfigsPayload,
    fill: (text: string) => string,
    clock: { today: string; now: string },
    owner: string | null,
): Record<string, unknown> {
    const config = buildModuleFieldConfig(configs, action.targetModule);
    const byKey = new Map(importableFields(config).map((f) => [f.fieldKey, f]));
    const cells: Record<string, string> = {};
    for (const entry of action.fields) {
        const field = byKey.get(entry.fieldKey);
        if (!field) continue;
        const value =
            entry.days !== null ? `${addDays(clock.today, entry.days)}${field.fieldType === 'datetime' ? ` ${nextHour(clock.now)}` : ''}` : fill(entry.value).trim();
        cells[cellKey(field)] = value;
    }
    if (owner && byKey.has(OWNER_FIELD) && !cells[OWNER_FIELD]) cells[OWNER_FIELD] = owner;
    const { payload, customFields } = buildImportPayload(config, cells);
    return { ...payload, customFields };
}
