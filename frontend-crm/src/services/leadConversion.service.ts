import type { Lead } from '../types/lead.types';
import type { ExtendedOrganization } from '../types/organization.types';
import type { Contact } from '../types/contact.types';
import type { Opportunity } from '../types/opportunity.types';
import { CONVERT_FIELD_NAMES, type ConvertLeadFormValues, type ConvertModule } from '../validations/convertLead.schema';
import type { ApiResponse } from '../types/api.types';
import { leadService } from './lead.service';
import { notifyCrmUpdate } from './crmSync';
import { apiClient } from './apiClient';
import { getFormConfigs } from './masterData.store';
import { builtInDropdownDefaults, isEmptyValue } from '../utils/formConfig';

/**
 * A record the conversion linked that the user can't open (linked by name / mobile while a duplicate rule refuses a
 * second one, DAT-01): only its id comes back, never its name or details.
 */
export interface HiddenLinkedRecord {
    visible: false;
    id: string;
}

export interface LeadConversionResult {
    organization: (ExtendedOrganization & { visible?: true }) | HiddenLinkedRecord;
    contact: (Contact & { visible?: true }) | HiddenLinkedRecord;
    /** Null when the conversion skipped creating one (`createOpportunity: false`). */
    opportunity: Opportunity | null;
    organizationCreated: boolean;
    contactCreated: boolean;
}

/** POST /api/leads/:id/convert/preview body: the Convert Lead values that decide which records are linked. */
export interface ConversionPreviewRequest {
    organizationName?: string;
    existingOrganizationId?: string;
    contactMobile?: string;
    existingContactId?: string;
}

/** How the linked organization was found: picked on the screen, its exact name, or the same name written differently. */
export type ConversionOrganizationMatchKind = 'selected' | 'exact' | 'canonical';

/**
 * What Convert will link (DAT-01): the server decides it with the same function the save uses, so the screen shows
 * exactly what the save does. An organization (or contact) the user can't open is linked but comes back `visible: false`.
 */
export interface ConversionPreview {
    organization:
        | {
              visible: true;
              id: string;
              code: string;
              name: string;
              matchKind: ConversionOrganizationMatchKind;
              matchedField: 'organizationName' | 'tradeName' | null;
          }
        | { visible: false; matchKind: ConversionOrganizationMatchKind }
        | null;
    /**
     * The contact linked instead of creating one: exactly one visible contact has the exact mobile, or (while a duplicate
     * rule blocks a second contact with it) the oldest one, which comes back `visible: false` when the user can't open it.
     */
    contact: { visible: true; id: string; code: string; name: string } | { visible: false } | null;
    /** Visible live contacts with exactly this mobile (at most 5), for "Use this contact". */
    contactCandidates: { id: string; code: string; name: string; organizationName: string }[];
}

/** POST /api/leads/:id/convert/preview: read-only, which organization and contact the conversion would link. */
export async function previewConversion(leadId: string, body: ConversionPreviewRequest, signal?: AbortSignal): Promise<ConversionPreview> {
    const res = await apiClient.post<ApiResponse<ConversionPreview>>(
        `${leadService.endpoint}/${encodeURIComponent(leadId)}/convert/preview`,
        body,
        { signal }
    );
    return res.data;
}

/** Form fields that start from the lead's own value: it keeps them, the admin's dropdown defaults only fill gaps. */
const LEAD_CARRIED_FIELDS: readonly (keyof ConvertLeadFormValues)[] = [
    'designation',
    'department',
    'leadSource',
    'opportunityLeadSource',
    'opportunityPartnerCompany',
    'productCategory',
    'followupType',
];

/**
 * `values` with each built-in dropdown of the contact / organization / opportunity forms on the admin's default
 * option (Form Builder › Dropdowns › ☆), as a new record of those forms starts. A dropdown without a default
 * starts empty so its placeholder shows. Values the lead supplied are kept.
 */
export function withAdminDropdownDefaults(values: ConvertLeadFormValues): ConvertLeadFormValues {
    const configs = getFormConfigs();
    if (!configs) return values;
    const result: Record<string, unknown> = { ...values };
    const current = values as Record<string, unknown>;
    for (const formModule of Object.keys(CONVERT_FIELD_NAMES) as ConvertModule[]) {
        const names: Record<string, string> = CONVERT_FIELD_NAMES[formModule];
        const base = Object.fromEntries(Object.entries(names).map(([fieldKey, name]) => [fieldKey, current[name]]));
        for (const [fieldKey, value] of Object.entries(builtInDropdownDefaults(configs, formModule, base))) {
            const name = names[fieldKey];
            const carried = (LEAD_CARRIED_FIELDS as readonly string[]).includes(name) && !isEmptyValue(current[name]);
            if (!carried) result[name] = value;
        }
    }
    return result as ConvertLeadFormValues;
}

const hasText = (value: unknown) => typeof value === 'string' && value.trim() !== '';

/**
 * Convert Lead fields whose value comes from the lead itself (not a form or admin default): shown read-only, as the
 * lead is their source. Organization Name stays editable, since it is how an existing organization is picked, and
 * so does the next follow-up, which schedules the new opportunity's next step.
 */
export function leadPrefilledFields(lead: Lead): Set<string> {
    const defaults = buildConvertLeadDefaults(lead);
    const fromLead: Record<string, unknown> = {
        contactName: lead.name,
        contactMobile: lead.mobile,
        contactPhone3: lead.otherPhone,
        contactEmails: lead.emailAddress?.some((e) => hasText(e.email)) ? 'yes' : '',
        designation: lead.designation,
        department: lead.department,
        leadSource: lead.leadSource,
        opportunityLeadSource: lead.leadSource,
        productCategory: lead.productCategory?.length ? 'yes' : '',
        referredBy: lead.referredBy,
        opportunityPartnerCompany: lead.partnerCompany,
        followupType: lead.followupType,
        opportunityDescription: lead.remarks,
    };
    for (const [key, value] of Object.entries(defaults.extraFields.organizations)) fromLead[`extraFields.organizations.${key}`] = value;
    return new Set(Object.keys(fromLead).filter((name) => hasText(fromLead[name])));
}

/** Maps a lead onto the initial values of the Convert Lead form. */
export function buildConvertLeadDefaults(lead: Lead): ConvertLeadFormValues {
    return withAdminDropdownDefaults({
        existingOrganizationId: '',
        organizationName: lead.organizationName ?? '',
        mailingName: lead.mailingName ?? '',
        natureOfBusiness: '',
        typeOfEntity: '',
        customerType: '',
        natureOfPartner: '',
        leadSource: lead.leadSource ?? '',
        memberOf: '',
        organizationDescription: '',

        existingContactId: '',
        contactName: lead.name,
        contactMobile: lead.mobile,
        contactPhone3: lead.otherPhone ?? '',
        contactEmails: lead.emailAddress?.length
            ? lead.emailAddress
            : [{ id: 'eml-1', email: '', isPrimary: true, isOptedOut: false, isInvalidBounce: false }],
        isPrimaryContact: true,
        designation: lead.designation ?? '',
        department: lead.department ?? '',
        communicationType: ['Call', 'Email'],
        doNotCall: false,
        contactDescription: '',

        createOpportunity: true,
        productCategory: lead.productCategory ?? [],
        referredBy: lead.referredBy ?? '',
        referredById: lead.referredById ?? '',
        opportunityPartnerCompany: lead.partnerCompany ?? '',
        type: 'New Business',
        nextFollowupDate: lead.nextFollowupDate,
        nextFollowupTime: lead.nextFollowupTime ?? '',
        followupType: lead.followupType ?? '',
        opportunityDescription: lead.remarks ?? '',
        opportunityLeadSource: lead.leadSource ?? '',
        // Other fields an admin may put on Convert Lead start from what the conversion would carry over from the lead.
        extraFields: {
            contacts: {},
            organizations: {
                // As on the Organization form, Trade Name starts as the organization name (and follows it while they match).
                tradeName: lead.tradeName || lead.organizationName || '',
                billingAddress: lead.primaryAddress ?? '',
                billingCity: lead.primaryCity ?? '',
                billingState: lead.primaryState ?? '',
                billingPostalCode: lead.primaryPostalCode ?? '',
                billingCountry: lead.primaryCountry ?? '',
                registrationType: lead.registrationType ?? '',
                gstNumber: lead.gstNumber ?? '',
            },
            opportunities: {},
        },
    });
}

/**
 * POST /api/leads/:id/convert: reuses or creates the Organization and Contact, creates the Opportunity linked to
 * both (unless `createOpportunity` is off) and marks the lead Converted, all in one database transaction (nothing is left half-converted).
 * `options.duplicateAck`: tokens of duplicate warnings the user confirmed (DAT-01).
 */
export async function convertLead(
    leadId: string,
    values: ConvertLeadFormValues,
    options?: { duplicateAck?: string[] }
): Promise<LeadConversionResult> {
    const res = await apiClient.post<ApiResponse<LeadConversionResult>>(`${leadService.endpoint}/${encodeURIComponent(leadId)}/convert`, values, {
        duplicateAck: options?.duplicateAck,
    });
    // Up to four entities changed: QueryProvider maps 'leadConversion' to each of them (crmSyncInvalidation.ts).
    notifyCrmUpdate('leadConversion', leadId);
    return res.data;
}
