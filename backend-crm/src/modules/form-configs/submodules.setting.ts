import { z } from 'zod';
import type { CrmModuleKey } from './formConfig.defaults.js';

/**
 * Form Builder › Submodules (CRM-280): which related submodules a form's detail view sidebar lists, and in what order.
 * Stored as `ModuleSetting (module, 'submodules')`: one entry per submodule, in the admin's order, with `shown`.
 * No row (or a submodule the row doesn't name, e.g. one added in a later release) means shown, in the built-in order,
 * so detail views look as they did until an admin saves the tab. A shown submodule is listed even with 0 records.
 */
export const SUBMODULES_SETTING_KEY = 'submodules';

/**
 * Submodule ids of each form's detail view, in the built-in order. Mirrors the frontend `SUBMODULES_OF`
 * (frontend-crm/src/config/relatedModules.config.tsx); the ids are the sidebar's own.
 */
export const SUBMODULES_OF: Readonly<Partial<Record<CrmModuleKey, readonly string[]>>> = {
    organizations: [
        'activities',
        'tickets',
        'contacts',
        'contracts',
        'history',
        'leads',
        'partner-contacts',
        'opportunities',
        'member-organizations',
        'documents',
        'products',
        'quotations',
        'partner-company',
        'security-groups',
    ],
    contacts: ['activities', 'tickets', 'contracts', 'organizations', 'opportunities', 'quotations', 'history'],
    leads: ['activities', 'notes', 'history', 'conversion-audit'],
    opportunities: ['activities', 'quotes', 'contracts', 'contacts', 'organizations', 'products', 'history'],
    quotations: ['activities', 'line-items', 'opportunities', 'organizations', 'contacts', 'history'],
    tickets: ['activities', 'organizations', 'contacts', 'history'],
    contracts: ['activities', 'organizations', 'contacts', 'opportunities', 'history'],
    products: ['quotations', 'opportunities', 'organizations', 'documents', 'history'],
};

/** The forms that have a Submodules tab (a detail view with a submodules sidebar). */
export const SUBMODULE_FORMS = Object.keys(SUBMODULES_OF) as CrmModuleKey[];

/** A form's `submodules` setting: its own submodule ids, each once, with `shown`. */
export function submodulesSchema(module: CrmModuleKey) {
    const ids = SUBMODULES_OF[module] ?? [];
    return z
        .array(
            z
                .object({
                    id: z.string().refine((id) => ids.includes(id), { message: 'Unknown submodule.' }),
                    shown: z.boolean({ error: 'Shown must be on or off.' }),
                })
                .strict(),
        )
        .max(ids.length)
        .superRefine((entries, ctx) => {
            const seen = new Set<string>();
            entries.forEach((e, i) => {
                if (seen.has(e.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `Submodule '${e.id}' is listed twice.` });
                seen.add(e.id);
            });
        });
}
