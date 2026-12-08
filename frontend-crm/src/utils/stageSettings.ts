import type { DropdownCategoryDto, FormConfigsPayload, FormFieldDefinitionDto } from '@/types/formConfig.types';
import { resolveStages, STAGE_FIELDS, stageEntryFields, type ResolvedStage, type StageModule } from '@/lib/stage-settings/stageSettings';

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
