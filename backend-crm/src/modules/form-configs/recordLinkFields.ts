import type { CrmModuleKey } from './formConfig.defaults.js';

/**
 * Fields whose value is another record that has a page of its own (Jira CRM-380): the Form Builder offers them the
 * "Open linked record in a new tab" switch (`FormFieldDefinition.opensRecordInNewTab`), and with it on, a click on the
 * value in a list, a drawer or the record page opens that record's page in a new tab.
 *
 * `idKey` is the record's own key holding the linked record's id (a field typed by name with no record picked has
 * none, so it stays plain text). The linked module is fixed (`module`) or read from the record (`moduleKey`, an
 * activity's Related To). A field that stores only a name (Member of, Partner Company, Prepared For) or a user
 * (Assigned to) links to no page and isn't listed. A new field that links to a record is added here, and the switch
 * appears for it in the Form Builder on its own. The frontend reads this through each field's `recordLink`.
 */
export interface RecordLinkSpec {
    /** The record's key holding the linked record's id; with `inValue`, the key of the field's own value object. */
    idKey: string;
    /**
     * The id is inside the field's own value (`{ id, label }`): a custom "Record link" field (Jira CRM-395), whose
     * value is `customFields[fieldKey]`.
     */
    inValue?: boolean;
    /** The linked record's module, when fixed (Documents too: a module with pages but no form of its own). */
    module?: RecordLinkTargetModule;
    /** The record's key holding the linked record's module (polymorphic links). */
    moduleKey?: string;
}

const ORGANIZATION: RecordLinkSpec = { idKey: 'organizationId', module: 'organizations' };
const CONTACT: RecordLinkSpec = { idKey: 'contactId', module: 'contacts' };
const REFERRAL: RecordLinkSpec = { idKey: 'referredById', module: 'referrals' };

export const RECORD_LINK_FIELDS: Readonly<Partial<Record<CrmModuleKey, Readonly<Record<string, RecordLinkSpec>>>>> = {
    leads: { referredBy: REFERRAL },
    opportunities: { organizationName: ORGANIZATION, contact: CONTACT, referredBy: REFERRAL },
    quotations: { organizationName: ORGANIZATION, contact: CONTACT },
    contacts: { organizationName: ORGANIZATION },
    organizations: { referredBy: REFERRAL },
    tickets: { organizationName: ORGANIZATION, contact: CONTACT },
    contracts: { organizationName: ORGANIZATION, contact: CONTACT, opportunity: { idKey: 'opportunityId', module: 'opportunities' } },
    'development-projects': { organizationName: ORGANIZATION, contact: CONTACT },
    activities: { organizationName: ORGANIZATION, contact: CONTACT, relatedTo: { idKey: 'relatedId', moduleKey: 'relatedModule' } },
};

/**
 * Modules a custom "Record link" field may point to (CRM-395, all of them since CRM-397): every module with a record
 * page, Documents included. Chosen when the field is created (`validationRules.linkModule`) and fixed after that. Their
 * records are picked through `GET /api/lookups/record-targets` (lookups/recordTargets.ts).
 */
export const RECORD_LINK_TARGET_MODULES = [
    'leads',
    'opportunities',
    // Sub-opportunities (CRM-474) have a record page of their own (their own permissions since CRM-639).
    'sub-opportunities',
    'quotations',
    'organizations',
    'contacts',
    'products',
    'tickets',
    'contracts',
    'development-projects',
    'activities',
    'referrals',
    'documents',
] as const satisfies readonly (CrmModuleKey | 'documents' | 'sub-opportunities')[];
export type RecordLinkTargetModule = (typeof RECORD_LINK_TARGET_MODULES)[number];

export const isRecordLinkTarget = (value: unknown): value is RecordLinkTargetModule =>
    typeof value === 'string' && (RECORD_LINK_TARGET_MODULES as readonly string[]).includes(value);

/** The module a custom "Record link" field points to, from its validation rules; null for any other field. */
export function recordLinkTargetOf(field: { isSystem: boolean; fieldType: string; validationRules: Record<string, unknown> | null }): RecordLinkTargetModule | null {
    if (field.isSystem || field.fieldType !== 'recordlink') return null;
    const target = field.validationRules?.linkModule;
    return isRecordLinkTarget(target) ? target : null;
}

/**
 * The record a field links to, or null when its value is not a record with a page: a built-in field listed above, or
 * a custom "Record link" field (its value `{ id, label }` holds the id).
 */
export function recordLinkFor(field: {
    module: string;
    fieldKey: string;
    isSystem: boolean;
    fieldType: string;
    validationRules: Record<string, unknown> | null;
}): RecordLinkSpec | null {
    if (!field.isSystem) {
        const target = recordLinkTargetOf(field);
        return target ? { idKey: 'id', module: target, inValue: true } : null;
    }
    return RECORD_LINK_FIELDS[field.module as CrmModuleKey]?.[field.fieldKey] ?? null;
}
