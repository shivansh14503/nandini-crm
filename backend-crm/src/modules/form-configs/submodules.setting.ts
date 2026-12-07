import { z } from 'zod';
import type { CrmModuleKey } from './formConfig.defaults.js';

/**
 * Form Builder › Submodules (CRM-280): which related submodules a form's detail view sidebar lists, and in what order.
 * Stored as `ModuleSetting (module, 'submodules')`: one entry per submodule, in the admin's order, with `shown`.
 * No row (or a submodule the row doesn't name, e.g. one added in a later release) means the form's built-in list:
 * its own submodules shown in their order, the others off, so detail views look as they did until an admin saves the tab. A shown submodule is listed even with 0 records.
 */
export const SUBMODULES_SETTING_KEY = 'submodules';

/**
 * Every submodule id of the application (frontend `SUBMODULE_CATALOG` in
 * frontend-crm/src/config/relatedModules.config.tsx). Each form with a detail view offers all of them; the ones
 * outside the form's built-in list start off.
 */
export const SUBMODULE_IDS = [
    'activities',
    'notes',
    'history',
    'organizations',
    'member-organizations',
    'contacts',
    'partner-contacts',
    'leads',
    'opportunities',
    'quotations',
    'products',
    'contracts',
    'tickets',
    'documents',
    'partner-company',
    'security-groups',
    'conversion-audit',
] as const;

/** The forms that have a Submodules tab (a detail view with a submodules sidebar). */
export const SUBMODULE_FORMS: readonly CrmModuleKey[] = ['organizations', 'contacts', 'leads', 'opportunities', 'quotations', 'tickets', 'contracts', 'products'];

/** A form's `submodules` setting: submodule ids, each once, with `shown`. */
export const submodulesSchema = z
    .array(
        z
            .object({
                id: z.enum(SUBMODULE_IDS, { error: 'Unknown submodule.' }),
                shown: z.boolean({ error: 'Shown must be on or off.' }),
            })
            .strict(),
    )
    .max(SUBMODULE_IDS.length)
    .superRefine((entries, ctx) => {
        const seen = new Set<string>();
        entries.forEach((e, i) => {
            if (seen.has(e.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `Submodule '${e.id}' is listed twice.` });
            seen.add(e.id);
        });
    });
