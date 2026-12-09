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
    /** The record's key holding the linked record's id. */
    idKey: string;
    /** The linked record's module, when fixed. */
    module?: CrmModuleKey;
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
    tickets: { organizationName: ORGANIZATION, contact: CONTACT },
    contracts: { organizationName: ORGANIZATION, contact: CONTACT, opportunity: { idKey: 'opportunityId', module: 'opportunities' } },
    'development-projects': { organizationName: ORGANIZATION, contact: CONTACT },
    activities: { organizationName: ORGANIZATION, contact: CONTACT, relatedTo: { idKey: 'relatedId', moduleKey: 'relatedModule' } },
};

/** The record a field links to, or null when its value is not a record with a page. */
export function recordLinkFor(module: string, fieldKey: string): RecordLinkSpec | null {
    return RECORD_LINK_FIELDS[module as CrmModuleKey]?.[fieldKey] ?? null;
}
