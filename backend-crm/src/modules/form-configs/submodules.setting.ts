import { z } from 'zod';
import type { CrmModuleKey } from './formConfig.defaults.js';

/**
 * Form Builder › Submodules (CRM-280): which related submodules a form's detail view sidebar lists, and in what order.
 * Stored as `ModuleSetting (module, 'submodules')`: one entry per submodule, in the admin's order, with `shown`.
 * No row (or a submodule the row doesn't name, e.g. one added in a later release) means the form's built-in list:
 * its own submodules shown in their order, the others off, so detail views look as they did until an admin saves the
 * tab. A shown submodule is listed even with 0 records. A row saved before CRM-299 names `history` and not `changes`:
 * the detail view reads that entry as Email History and Changes, in its place, until the tab is saved again.
 */
export const SUBMODULES_SETTING_KEY = 'submodules';

/**
 * Every submodule id of the application (frontend `SUBMODULE_CATALOG` in
 * frontend-crm/src/config/relatedModules.config.tsx). `history` is Email History and `changes` the record's change
 * log (CRM-299; until then `history` was the change log). Security Groups and Conversion Audit are no longer
 * submodules (CRM-299, CRM-303): a row saved earlier may still name them, and the detail view skips them.
 */
export const SUBMODULE_IDS = [
    'activities',
    'notes',
    'history',
    'changes',
    'organizations',
    'member-organizations',
    'customers',
    'contacts',
    'leads',
    'opportunities',
    'sub-opportunities',
    'quotations',
    'products',
    'contracts',
    'tickets',
    'documents',
] as const;

export type SubmoduleId = (typeof SUBMODULE_IDS)[number];

/** The forms that have a Submodules tab (a detail view with a submodules sidebar). */
export const SUBMODULE_FORMS: readonly CrmModuleKey[] = ['organizations', 'contacts', 'leads', 'opportunities', 'quotations', 'tickets', 'contracts', 'products', 'referrals'];

/**
 * A module is never its own submodule (CRM-299, CRM-303): the submodule each form can't list. A form without an entry
 * has no submodule of its own kind. Mirrors frontend `OWN_SUBMODULE`.
 */
export const OWN_SUBMODULE: Readonly<Partial<Record<CrmModuleKey, SubmoduleId>>> = {
    organizations: 'organizations',
    contacts: 'contacts',
    leads: 'leads',
    opportunities: 'opportunities',
    quotations: 'quotations',
    tickets: 'tickets',
    contracts: 'contracts',
    products: 'products',
};

/** The forms whose records have emails, so Email History (`history`) can be listed. Mirrors frontend `EMAIL_HISTORY_OF`. */
export const EMAIL_HISTORY_FORMS: readonly CrmModuleKey[] = ['leads', 'contacts', 'opportunities', 'quotations', 'tickets', 'referrals'];

/**
 * The submodules a referral's detail view can list: the customers it gave us (CRM-659), its emails (CRM-666) and its
 * change log.
 */
export const REFERRAL_SUBMODULES: readonly SubmoduleId[] = ['customers', 'history', 'changes'];

/**
 * Whether a form's detail view can list a submodule (frontend `submoduleFits`): Sub-opportunities only on an
 * opportunity (CRM-621), Customers only on an organization or a referral, and a referral only those (CRM-659).
 */
export function submoduleFits(form: CrmModuleKey, id: SubmoduleId): boolean {
    if (OWN_SUBMODULE[form] === id) return false;
    if (form === 'referrals') return REFERRAL_SUBMODULES.includes(id);
    if (id === 'sub-opportunities') return form === 'opportunities';
    if (id === 'customers') return form === 'organizations';
    if (id === 'history') return EMAIL_HISTORY_FORMS.includes(form);
    return true;
}

/**
 * A sub-opportunity's record page has a submodules sidebar of its own (CRM-660), set on the Opportunities form's
 * Submodules tab ("Submodules of" Sub-opportunities) and stored as `ModuleSetting ('opportunities',
 * 'subOpportunitySubmodules')`, read like `submodules`.
 */
export const SUB_OPPORTUNITY_SUBMODULES_SETTING_KEY = 'subOpportunitySubmodules';

/**
 * The submodules a sub-opportunity's record page can list (frontend `SUB_OPPORTUNITY_SUBMODULES`, CRM-660): the
 * opportunity's own list without Sub-opportunities (its own module) and Changes (CRM-620). Contacts, Organizations and
 * Products are its own; Activities, Quotations, Contracts, Leads and Email History (CRM-667) its parent's.
 */
export const SUB_OPPORTUNITY_SUBMODULES: readonly SubmoduleId[] = ['activities', 'quotations', 'contracts', 'contacts', 'organizations', 'leads', 'products', 'history'];

/** A setting's entries: the submodule ids it may list (`fits`), each once, with `shown`. */
const submoduleEntriesSchema = (fits: (id: SubmoduleId) => boolean, ownModule?: SubmoduleId) =>
    z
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
                else if (ownModule === e.id) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: "A module can't be its own submodule." });
                else if (!fits(e.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `Submodule '${e.id}' isn't available on this form.` });
                seen.add(e.id);
            });
        });

/** A form's `submodules` setting: the submodule ids that form can list, each once, with `shown`. */
export const submodulesSchemaFor = (form: CrmModuleKey) => submoduleEntriesSchema((id) => submoduleFits(form, id), OWN_SUBMODULE[form]);

/** The sub-opportunity record page's setting (CRM-660). */
export const subOpportunitySubmodulesSchema = submoduleEntriesSchema((id) => SUB_OPPORTUNITY_SUBMODULES.includes(id), 'sub-opportunities');
