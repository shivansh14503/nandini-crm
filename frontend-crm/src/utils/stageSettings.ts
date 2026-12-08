import { useMemo } from 'react';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import type { DropdownCategoryDto, FormConfigsPayload, FormFieldDefinitionDto } from '@/types/formConfig.types';
import type { ConfigValidationIssue } from '@/utils/formConfig';
import {
    allowedNextStages,
    resolveStages,
    STAGE_FIELDS,
    stageChangeIssues,
    stageEntryFields,
    type ResolvedStage,
    type StageModule,
} from '@/lib/stage-settings/stageSettings';

export interface StageConfig {
    /** The dropdown the module's stage field uses (Form Builder), if any. */
    category: DropdownCategoryDto | undefined;
    /** Its active options, in order, with their Stage settings (CUS-01). */
    stages: ResolvedStage[];
    /** Form fields a stage can require. */
    entryFields: FormFieldDefinitionDto[];
}

/** A module's stages and the fields they can require, from the Form Builder configuration (as the server reads them). */
export function stageConfig(configs: FormConfigsPayload, module: StageModule): StageConfig {
    const fields = configs.fieldsByModule[module] ?? [];
    const stageField = fields.find((f) => f.fieldKey === STAGE_FIELDS[module].fieldKey && !f.isDeleted);
    const category = stageField?.dropdownCategoryId ? configs.categories.find((c) => c.id === stageField.dropdownCategoryId) : undefined;
    return { category, stages: resolveStages(module, category?.options ?? []), entryFields: stageEntryFields(module, fields) };
}

export interface StageFormRules {
    module: StageModule;
    stages: ResolvedStage[];
    formFields: ReadonlySet<string>;
    customFields: ReadonlySet<string>;
}

/** The stage rules a record form applies before save (the server checks the same on save). */
export function stageFormRules(configs: FormConfigsPayload, module: StageModule): StageFormRules {
    const { stages, entryFields } = stageConfig(configs, module);
    return {
        module,
        stages,
        formFields: new Set(entryFields.map((f) => f.fieldKey)),
        customFields: new Set(entryFields.filter((f) => !f.isSystem).map((f) => f.fieldKey)),
    };
}

export function useStageFormRules(module: StageModule): StageFormRules | null {
    const configs = useFormConfigs();
    return useMemo(() => (configs ? stageFormRules(configs, module) : null), [configs, module]);
}

/**
 * The form's issues for moving a record from `from` (its saved stage; null on create) to the stage in `values`, as
 * RHF paths (custom fields under `customFields.`): a stage the saved one doesn't allow next, empty fields it needs.
 */
export function stageFormIssues(rules: StageFormRules | null, from: string | null, values: object): ConfigValidationIssue[] {
    if (!rules) return [];
    const { customFields, ...builtIn } = values as Record<string, unknown> & { customFields?: Record<string, unknown> | null };
    const to = builtIn[STAGE_FIELDS[rules.module].fieldKey];
    if (typeof to !== 'string' || !to.trim()) return [];
    return stageChangeIssues({ module: rules.module, stages: rules.stages, from, to, values: { ...builtIn, ...(customFields ?? {}) }, formFields: rules.formFields }).map(
        (issue) => ({ path: rules.customFields.has(issue.field) ? `customFields.${issue.field}` : issue.field, message: issue.message }),
    );
}

/** Stage options a record saved at `from` can't move to (for the stage dropdown's `disabledOptions`). */
export function blockedNextStages(rules: StageFormRules | null, from: string | null | undefined): string[] {
    if (!rules || !from) return [];
    const allowed = allowedNextStages(rules.stages, from);
    if (!allowed) return [];
    const ids = new Set(allowed.map((s) => s.id));
    return rules.stages.filter((s) => !ids.has(s.id)).map((s) => s.value);
}
