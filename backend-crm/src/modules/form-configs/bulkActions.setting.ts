import { z } from 'zod';
import type { CrmModuleKey } from './formConfig.defaults.js';

/**
 * Form Builder › Bulk Actions (Jira CRM-468): which actions a form's list offers in its "Bulk action" menu, in what
 * order, and which fields its Bulk update dialog (CRM-467) offers. Stored as `ModuleSetting (module, 'bulkActions')`:
 * `{ actions: [{ id, shown }], hiddenFields: string[] }`.
 * No row (or an action the row doesn't name, e.g. one added in a later release) means the action is shown, after the
 * named ones, in catalog order; a field the row doesn't hide is offered. A role still needs the action's permission
 * (Edit for Bulk update and Mark Active / Inactive, Delete for Delete, the Automation admin area for Run workflow): the
 * setting only hides what the role allows.
 * Mirrors frontend `config/bulkActions.config.ts`.
 */
export const BULK_ACTIONS_SETTING_KEY = 'bulkActions';

/** Every bulk action of the application, in catalog order. */
export const BULK_ACTION_IDS = ['update', 'markActive', 'markInactive', 'runWorkflow', 'delete'] as const;
export type BulkActionId = (typeof BULK_ACTION_IDS)[number];

/** Forms whose records a Bulk update can change (the Mass Update modules: not Development Projects). */
const BULK_UPDATE_FORMS: readonly CrmModuleKey[] = [
    'leads',
    'contacts',
    'organizations',
    'opportunities',
    'quotations',
    'contracts',
    'tickets',
    'referrals',
    'activities',
    'products',
];

/** The forms whose list has a Bulk action menu (every form: each list can delete its selection). */
export const BULK_ACTION_FORMS: readonly CrmModuleKey[] = [...BULK_UPDATE_FORMS, 'development-projects'];

/** The bulk actions a form's list can offer, in catalog order. */
export function bulkActionsOf(form: CrmModuleKey): BulkActionId[] {
    return BULK_ACTION_IDS.filter((id) => {
        if (id === 'update') return BULK_UPDATE_FORMS.includes(form);
        if (id === 'markActive' || id === 'markInactive') return form === 'organizations';
        // Delete, and Run workflow (CRM-637): every form's list, each a workflow module (development projects since CRM-638).
        return true;
    });
}

export interface BulkActionsSetting {
    actions: { id: BulkActionId; shown: boolean }[];
    hiddenFields: string[];
}

const FIELD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,99}$/;

/** A form's `bulkActions` setting: the actions that form can offer, each once, with `shown`, and the hidden fields. */
export const bulkActionsSchemaFor = (form: CrmModuleKey) =>
    z
        .object({
            actions: z
                .array(
                    z
                        .object({
                            id: z.enum(BULK_ACTION_IDS, { error: 'Unknown bulk action.' }),
                            shown: z.boolean({ error: 'Shown must be on or off.' }),
                        })
                        .strict(),
                )
                .max(BULK_ACTION_IDS.length)
                .superRefine((entries, ctx) => {
                    const seen = new Set<string>();
                    const allowed = bulkActionsOf(form);
                    entries.forEach((e, i) => {
                        if (seen.has(e.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `Bulk action '${e.id}' is listed twice.` });
                        else if (!allowed.includes(e.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `Bulk action '${e.id}' isn't available on this form.` });
                        seen.add(e.id);
                    });
                }),
            hiddenFields: z
                .array(z.string().trim().regex(FIELD_KEY, { message: 'Field keys use letters, digits and underscores.' }))
                .max(500)
                .transform((keys) => [...new Set(keys)])
                .default([]),
        })
        .strict();

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** The stored setting, read leniently (missing / malformed parts fall back to the defaults). */
export function storedBulkActions(raw: unknown): BulkActionsSetting {
    const value = isObject(raw) ? raw : {};
    const actions = Array.isArray(value.actions)
        ? value.actions
              .filter((e): e is { id: BulkActionId; shown?: unknown } => isObject(e) && (BULK_ACTION_IDS as readonly string[]).includes(String(e.id)))
              .map((e) => ({ id: e.id, shown: e.shown !== false }))
        : [];
    const hiddenFields = Array.isArray(value.hiddenFields) ? value.hiddenFields.filter((k): k is string => typeof k === 'string') : [];
    return { actions, hiddenFields };
}

/** Whether the form's list offers the action (a form that can't offer it: false). */
export function bulkActionShown(moduleSettings: Partial<Record<CrmModuleKey, Record<string, unknown>>> | undefined, form: CrmModuleKey, id: BulkActionId): boolean {
    if (!bulkActionsOf(form).includes(id)) return false;
    const entry = storedBulkActions(moduleSettings?.[form]?.[BULK_ACTIONS_SETTING_KEY]).actions.find((a) => a.id === id);
    return entry ? entry.shown : true;
}

/** The fields an admin took out of the form's Bulk update dialog. */
export function bulkUpdateHiddenFields(moduleSettings: Partial<Record<CrmModuleKey, Record<string, unknown>>> | undefined, form: CrmModuleKey): ReadonlySet<string> {
    return new Set(storedBulkActions(moduleSettings?.[form]?.[BULK_ACTIONS_SETTING_KEY]).hiddenFields);
}
