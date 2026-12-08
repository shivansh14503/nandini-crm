import { currentRevertTarget } from '../../services/auditContext.js';
import { HttpError } from '../../utils/httpError.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { resolveStages, STAGE_FIELDS, stageChangeIssues, stageEntryFields, type ResolvedStage, type StageModule } from './core/stageSettings.js';

/**
 * Stage settings on the server (CUS-01): a lead or opportunity may move only to a stage its current one allows, and
 * only with the fields the new stage needs filled in. Checked by the module's create and update, which imports, mass
 * updates and the kanban go through too. Undo (Admin › Audit Log, "Undo this import") puts a record back as it was
 * and isn't checked. The rules themselves are in core/stageSettings.ts, shared with the app.
 */

export interface StageRules {
    module: StageModule;
    stages: ResolvedStage[];
    /** Active form fields a stage may need. */
    formFields: ReadonlySet<string>;
    /** Which of them are custom fields (their values and errors live under `customFields`). */
    customFields: ReadonlySet<string>;
}

/** The module's stages and form fields, from the Form Builder configuration. */
export function stageRulesFrom(configs: FormConfigsPayload, module: StageModule): StageRules {
    const fields = configs.fieldsByModule[module] ?? [];
    const stageField = fields.find((f) => f.fieldKey === STAGE_FIELDS[module].fieldKey && !f.isDeleted);
    const category = stageField?.dropdownCategoryId ? configs.categories.find((c) => c.id === stageField.dropdownCategoryId) : undefined;
    const entryFields = stageEntryFields(module, fields);
    return {
        module,
        stages: resolveStages(module, category?.options ?? []),
        formFields: new Set(entryFields.map((f) => f.fieldKey)),
        customFields: new Set(entryFields.filter((f) => !f.isSystem).map((f) => f.fieldKey)),
    };
}

/** Loaded from the Form Builder cache: call it before opening a transaction (see loadModuleFieldConfig). */
export async function loadStageRules(module: StageModule): Promise<StageRules> {
    const { formConfigService } = await import('../form-configs/formConfig.service.js');
    return stageRulesFrom(await formConfigService.getAllConfigs(true), module);
}

/**
 * Throws 400 with an error on each field at fault when the record can't move from `from` (null for a new record) to
 * `to`. `values` is the record as it will be saved, with its custom field values under `customFields`.
 */
export function assertStageChange(
    rules: StageRules,
    change: { from: string | null; to: string; values: Record<string, unknown> & { customFields?: Record<string, unknown> | null } },
): void {
    if (currentRevertTarget()) return;
    const { customFields, ...builtIn } = change.values;
    const issues = stageChangeIssues({
        module: rules.module,
        stages: rules.stages,
        from: change.from,
        to: change.to,
        values: { ...builtIn, ...(customFields ?? {}) },
        formFields: rules.formFields,
    });
    if (issues.length === 0) return;
    throw HttpError.badRequest(
        issues[0].message,
        issues.map((issue) => ({ message: issue.message, path: rules.customFields.has(issue.field) ? ['customFields', issue.field] : [issue.field] })),
    );
}
