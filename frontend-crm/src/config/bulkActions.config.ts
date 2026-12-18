import type { CrmModuleKey, FormConfigsPayload } from '@/types/formConfig.types';

/**
 * Form Builder › Bulk Actions (CRM-468): which actions a form's list offers in its "Bulk action" menu, in what order,
 * and which fields its Bulk update dialog (CRM-467) offers. `ModuleSetting (form, 'bulkActions')`:
 * `{ actions: [{ id, shown }], hiddenFields: string[] }`. Mirrors backend `form-configs/bulkActions.setting.ts`.
 */
export const BULK_ACTIONS_SETTING = 'bulkActions';

export type BulkActionId = 'update' | 'markActive' | 'markInactive' | 'runWorkflow' | 'delete';

export interface BulkActionDef {
    id: BulkActionId;
    label: string;
    /** What the action does, for the Form Builder tab. */
    description: string;
    /** What the action needs (the menu hides it without): the role's Edit or Delete, or the Automation admin area. */
    permission: 'edit' | 'delete' | 'automation';
}

/** Every bulk action, in catalog order. */
export const BULK_ACTION_CATALOG: readonly BulkActionDef[] = [
    { id: 'update', label: 'Bulk update', description: "Change fields of every selected record at once, from the form's fields.", permission: 'edit' },
    { id: 'markActive', label: 'Mark as Active', description: 'Set the selected organizations to Active.', permission: 'edit' },
    { id: 'markInactive', label: 'Mark as Inactive', description: 'Set the selected organizations to Inactive.', permission: 'edit' },
    { id: 'runWorkflow', label: 'Run workflow', description: 'Run one of the workflow rules on the selected records now. Only people with the Automation admin area see it.', permission: 'automation' },
    { id: 'delete', label: 'Delete Selected', description: 'Move the selected records to the Recycle bin.', permission: 'delete' },
];

/** Forms whose records a Bulk update can change (not Development Projects). */
const BULK_UPDATE_FORMS: readonly CrmModuleKey[] = ['leads', 'contacts', 'organizations', 'opportunities', 'quotations', 'contracts', 'tickets', 'referrals', 'activities', 'products'];

/** The forms whose list has a Bulk action menu. */
export const BULK_ACTION_FORMS: readonly CrmModuleKey[] = [...BULK_UPDATE_FORMS, 'development-projects'];

export const isBulkActionId = (id: string): id is BulkActionId => BULK_ACTION_CATALOG.some((d) => d.id === id);

/** The bulk actions a form's list can offer, in catalog order. */
export function bulkActionsOf(form: CrmModuleKey): BulkActionDef[] {
    return BULK_ACTION_CATALOG.filter((d) => {
        // Run workflow (CRM-637): the workflow modules, which are the Bulk update ones.
        if (d.id === 'update' || d.id === 'runWorkflow') return BULK_UPDATE_FORMS.includes(form);
        if (d.id === 'markActive' || d.id === 'markInactive') return form === 'organizations';
        return BULK_ACTION_FORMS.includes(form);
    });
}

export interface BulkActionsSetting {
    actions: { id: BulkActionId; shown: boolean }[];
    hiddenFields: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** The stored setting, read leniently. */
export function storedBulkActions(configs: FormConfigsPayload | null | undefined, form: CrmModuleKey): BulkActionsSetting {
    const raw = configs?.moduleSettings?.[form]?.[BULK_ACTIONS_SETTING];
    const value = isObject(raw) ? raw : {};
    const actions = Array.isArray(value.actions)
        ? value.actions.filter((e): e is { id: BulkActionId; shown?: unknown } => isObject(e) && isBulkActionId(String(e.id))).map((e) => ({ id: e.id, shown: e.shown !== false }))
        : [];
    const hiddenFields = Array.isArray(value.hiddenFields) ? value.hiddenFields.filter((k): k is string => typeof k === 'string') : [];
    return { actions, hiddenFields };
}

/**
 * The form's bulk actions in the admin's order, each with `shown`: the ones the setting names first, then any it
 * doesn't name (no setting yet, or an action added in a later release), shown, in catalog order.
 */
export function orderedBulkActions(form: CrmModuleKey, configs: FormConfigsPayload | null | undefined): Array<BulkActionDef & { shown: boolean }> {
    const available = new Map(bulkActionsOf(form).map((d) => [d.id, d]));
    const named = storedBulkActions(configs, form).actions.flatMap((e) => {
        const def = available.get(e.id);
        if (!def) return [];
        available.delete(e.id);
        return [{ ...def, shown: e.shown }];
    });
    return [...named, ...[...available.values()].map((d) => ({ ...d, shown: true }))];
}

/** The built-in setting: every action shown in catalog order, no field hidden. */
export const builtInBulkActions = (form: CrmModuleKey): BulkActionsSetting => ({
    actions: bulkActionsOf(form).map(({ id }) => ({ id, shown: true })),
    hiddenFields: [],
});
