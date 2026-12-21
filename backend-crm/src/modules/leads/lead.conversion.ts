import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { assertActionApproved } from '../approvals/approval.lock.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { toContactDto, type ContactDto, type ContactRow } from '../contacts/contact.mapper.js';
import { contactInclude, createContactRecord, findLinkableContact, type ConversionContactRule } from '../contacts/contact.service.js';
import { contactInputSchema } from '../contacts/contact.validator.js';
import { createOpportunityRecord } from '../opportunities/opportunity.service.js';
import { opportunityInputSchema } from '../opportunities/opportunity.validator.js';
import { loadCommissionDefault } from '../opportunities/opportunity.defaults.js';
import type { OpportunityDto } from '../opportunities/opportunity.mapper.js';
import { toOrganizationDto, type OrganizationDto, type OrganizationRow } from '../organizations/organization.mapper.js';
import { checkModulePayload, loadModuleFieldConfig, throwFieldIssues, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { CONVERT_FIELD_NAMES, convertFieldUnavailableReason, type ConvertModuleKey } from '../form-configs/formConfig.defaults.js';
import type { ApiFieldError } from '../../utils/httpError.js';
import { createOrganizationRecord, findConversionOrganization, findLiveOrganizationById, type ConversionOrganizationRule } from '../organizations/organization.service.js';
import type { OrgNameMatchField } from '../../utils/organizationName.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { loadDuplicateRules } from '../duplicates/duplicateRules.setting.js';
import { organizationInputSchema } from '../organizations/organization.validator.js';
import { assertRecordAccess, buildAccessScopeWhere, canAccessRecord } from '../shared/accessControl.js';
import { activityOnlyTypeIssues } from '../shared/followupTypes.js';
import { normalizeEmails } from '../shared/entityEmails.js';
import { lockRecords, runSerializable } from '../shared/transactions.js';
import { leadInclude, leadNotFound } from './lead.service.js';
import type { LeadRow } from './lead.mapper.js';
import { CONVERTED_STATUS, convertLeadSchema, convertPreviewSchema, type ConvertLeadInput } from './lead.validator.js';
import { assertNotInPast, businessToday, nextFollowupCheck } from '../../validators/notInPast.js';
import { toDateOnly } from '../../utils/mappers.js';
import { frozenRatingColumns } from './lead.followUp.js';
import { queueEmailVerification } from '../email-verification/emailVerification.service.js';
import { loadFollowUpContext } from '../activities/activity.system.js';
import type { ActivityCommitRow } from '../activities/activity.service.js';
import { afterFollowUpCommit, LEAD_FOLLOW_UP_SELECT, leadFollowUpTarget, NO_OUTCOME, reconcileRecordFollowUp, retryOnceOnUniqueViolation } from '../activities/activity.followUp.js';

/**
 * A record the conversion linked that the user can't open (linked by name / mobile while a block rule refuses a second
 * one, DAT-01 V8): only its id, never its name, tax numbers, addresses, emails or owner.
 */
export interface HiddenLinkedRecord {
    visible: false;
    id: string;
}

/** `LeadConversionResult` from frontend-crm/src/services/leadConversion.service.ts. */
export interface LeadConversionResult {
    organization: (OrganizationDto & { visible?: true }) | HiddenLinkedRecord;
    contact: (ContactDto & { visible?: true }) | HiddenLinkedRecord;
    /** Null when the conversion skipped it (`createOpportunity: false`). */
    opportunity: OpportunityDto | null;
    organizationCreated: boolean;
    contactCreated: boolean;
}

/**
 * Built-in fields whose "required" setting Convert Lead doesn't check: names the conversion fills in itself and
 * checkboxes with their own defaults. Mirrors NOT_CHECKED_FOR_REQUIRED in frontend-crm convertLead.schema.ts.
 */
const NOT_CHECKED_FOR_REQUIRED = new Set(['organizationName', 'mailingName', 'isPrimaryContact', 'doNotCall']);

/** Fields of a record that Convert Lead shows beyond its own inputs (Form Builder › Convert Lead). */
function extraFieldDefs(config: ModuleFieldConfig, module: ConvertModuleKey) {
    return config.fields.filter(
        (f) => f.isActive && f.isVisibleInConvert && !(f.isSystem && f.fieldKey in CONVERT_FIELD_NAMES[module]) && !convertFieldUnavailableReason(module, f),
    );
}

/**
 * A record's payload with the extra Convert Lead values merged in: built-in fields onto the payload, custom fields
 * into `customFields`. Values of fields not shown on Convert Lead are ignored.
 */
function withExtraFields<T extends Record<string, unknown>>(payload: T, config: ModuleFieldConfig, module: ConvertModuleKey, extras: Record<string, unknown>) {
    const builtIn: Record<string, unknown> = {};
    const customFields: Record<string, unknown> = {};
    for (const field of extraFieldDefs(config, module)) {
        if (!(field.fieldKey in extras)) continue;
        (field.isSystem ? builtIn : customFields)[field.fieldKey] = extras[field.fieldKey];
    }
    return { ...payload, ...builtIn, customFields };
}

/**
 * Checks a new record against its own form's rules for the fields Convert Lead shows (required, formats, options,
 * field rules), as that form would. Issues name the Convert Lead form's fields. Returns the custom fields to store and
 * the built-in values its field rules empty (`clears`, CRM-410), or the issues.
 */
function checkConvertRecord(
    config: ModuleFieldConfig,
    module: ConvertModuleKey,
    payload: Record<string, unknown> & { customFields?: Record<string, unknown> },
): { customFields: Record<string, unknown>; clears: Record<string, unknown>; issues: ApiFieldError[] } {
    // Convert Lead's own visibility and "required" (when an admin set one; else the form's) stand in for the form's;
    // a few names it fills itself are never "required".
    const shown: ModuleFieldConfig = {
        ...config,
        fields: config.fields.map((f) => ({
            ...f,
            isVisibleInForm: f.isVisibleInConvert && (!f.isSystem || f.fieldKey in CONVERT_FIELD_NAMES[module] || !convertFieldUnavailableReason(module, f)),
            isRequired: (f.convertIsRequired ?? f.isRequired) && !(f.isSystem && NOT_CHECKED_FOR_REQUIRED.has(f.fieldKey)),
        })),
    };
    const names: Record<string, string> = CONVERT_FIELD_NAMES[module];
    try {
        const cleared: Record<string, unknown> = { ...payload };
        const customFields = checkModulePayload(shown, payload, payload.customFields, { clearInto: cleared });
        const clears = Object.fromEntries(Object.entries(cleared).filter(([key, value]) => value !== payload[key]));
        return { customFields, clears, issues: [] };
    } catch (err) {
        const errors = err instanceof HttpError ? err.errors : undefined;
        if (!errors) throw err;
        const issues = errors.map((issue) => {
            const [first, second] = issue.path.map(String);
            const fieldKey = first === 'customFields' ? second : first;
            const path = first !== 'customFields' && names[fieldKey] ? [names[fieldKey]] : ['extraFields', module, fieldKey];
            return { ...issue, path };
        });
        return { customFields: {}, clears: {}, issues };
    }
}

const NEW_OPPORTUNITY_STAGE = 'Qualification';
/** Converted always closes a lead (no need to read the "Closes the lead" statuses for its follow-up activity). */
const CONVERTED_ONLY: ReadonlySet<string> = new Set([CONVERTED_STATUS]);

/** Leads and organizations share one Registration Type dropdown (shared_registration_type): carried over as-is. */
function registrationTypeFor(lead: LeadRow): string | undefined {
    return lead.registrationType?.trim() || undefined;
}

/**
 * The new organization's Referred By and Partner Company (CRM-657): the ones Convert Lead gives the opportunity, else the
 * lead's own. The organization form's Field Rules keep them only for the Lead Source that asks for them.
 */
function organizationLeadSourceDetails(values: ConvertLeadInput, lead: LeadRow) {
    const referral = values.referredBy?.trim()
        ? { referredBy: values.referredBy, referredById: values.referredById }
        : { referredBy: lead.referredBy ?? undefined, referredById: lead.referredById ?? undefined };
    return { ...referral, partnerCompany: values.opportunityPartnerCompany?.trim() ? values.opportunityPartnerCompany : (lead.partnerCompany ?? undefined) };
}

/** Port of `toOrganizationPayload`; the organization goes to the lead's own Assigned To. */
function organizationPayload(values: ConvertLeadInput, lead: LeadRow) {
    return {
        organizationName: values.organizationName,
        mailingName: values.mailingName,
        // Carry over a trade name the user set on the lead; otherwise the organization defaults it to its name.
        tradeName: lead.tradeName && lead.tradeName !== lead.organizationName ? lead.tradeName : undefined,
        natureOfBusiness: values.natureOfBusiness,
        accountStatus: 'Active',
        typeOfEntity: values.typeOfEntity,
        customerType: values.customerType,
        natureOfPartner: values.natureOfPartner,
        leadSource: values.leadSource,
        ...organizationLeadSourceDetails(values, lead),
        memberOf: values.memberOf,
        addDescriptionAndScope: values.organizationDescription,
        accountVerified: false,
        provideSupport: 'No',
        assignedTo: lead.assignedTo,
        billingAddress: lead.primaryAddress,
        billingCity: lead.primaryCity,
        billingState: lead.primaryState,
        billingPostalCode: lead.primaryPostalCode,
        billingCountry: lead.primaryCountry,
        registrationType: registrationTypeFor(lead),
        gstNumber: lead.gstNumber ?? undefined,
    };
}

/** Port of `toContactPayload`; the contact goes to the lead's own Assigned To. */
function contactPayload(values: ConvertLeadInput, lead: LeadRow, organization: Pick<OrganizationDto, 'id' | 'organizationName'>) {
    return {
        name: values.contactName,
        organizationName: organization.organizationName,
        organizationId: organization.id,
        mobile: values.contactMobile,
        phone3: values.contactPhone3,
        emailAddress: values.contactEmails,
        assignedTo: lead.assignedTo,
        isPrimaryContact: values.isPrimaryContact,
        designation: values.designation,
        department: values.department,
        leftJob: 'No',
        communicationType: values.communicationType,
        doNotCall: values.doNotCall,
        addDescription: values.contactDescription,
    };
}

/**
 * Port of `toOpportunityPayload`, with fallbacks for two fields the opportunity requires but the convert form
 * may leave empty: Add Description falls back to the lead's (required) description, and Lead Given By to the
 * lead's creator. `commission`: the admin's default Commission option (Convert Lead doesn't ask for one), or none when
 * the dropdown has no default, so the opportunity's form asks for it on the first edit (CRM-495).
 */
function opportunityPayload(values: ConvertLeadInput, lead: LeadRow, organization: OrganizationDto | null, contact: ContactDto | null, commission: string | undefined) {
    const primaryEmail = normalizeEmails(values.contactEmails).find((row) => row.isPrimary)?.email;
    const description = values.opportunityDescription;
    return {
        productCategory: values.productCategory,
        contact: contact?.name,
        contactId: contact?.id,
        organizationName: organization?.organizationName,
        organizationId: organization?.id,
        contactNumber: contact?.mobile,
        contactEmail: primaryEmail,
        referredBy: values.referredBy,
        referredById: values.referredById,
        partnerCompany: values.opportunityPartnerCompany,
        type: values.type,
        salesStage: NEW_OPPORTUNITY_STAGE,
        leadSource: values.opportunityLeadSource,
        leadGivenBy: values.referredBy || lead.createdBy,
        nextFollowupDate: values.nextFollowupDate,
        nextFollowupTime: values.nextFollowupTime,
        followupType: values.followupType,
        remarks: description && description.length >= 3 ? description : (lead.remarks ?? undefined),
        description,
        assignedTo: lead.assignedTo,
        commission,
        lineItems: [],
        lumpSumDiscount: 0,
    };
}

// ── Which existing records a conversion links (DAT-01 §7.1) ──────────────────

/** The Convert Lead values that decide the links. */
export interface ConversionLinkInput {
    organizationName?: string;
    existingOrganizationId?: string;
    contactMobile?: string;
    existingContactId?: string;
}

/** How the linked organization was found: picked by the user, or matched by name. */
export type ConversionOrganizationMatchKind = 'selected' | 'exact' | 'canonical';

export interface ConversionLinks {
    /** The live organization the conversion links instead of creating one; `visible` is whether the user may view it. */
    organization: { row: OrganizationRow; visible: boolean; matchKind: ConversionOrganizationMatchKind; matchedField: OrgNameMatchField | null } | null;
    /** The live contact the conversion links instead of creating one; `visible` is whether the user may view it. */
    contact: { row: ContactRow; visible: boolean } | null;
    /** Visible live contacts with exactly this mobile (at most 5, oldest first), for "Use this contact"; only on request. */
    contactCandidates: ContactRow[];
}

/** The compiled duplicate rules a conversion's links read. */
export interface ConversionRules {
    organizations: readonly ConversionOrganizationRule[];
    contacts?: readonly ConversionContactRule[];
}

/** Contacts offered on Convert Lead for the mobile typed there. */
const CONTACT_CANDIDATE_LIMIT = 5;

/** 403 for an explicit link to a record the user may not view, marking the Convert Lead field it came from. */
function forbiddenLink(path: string, noun: string): HttpError {
    const message = `You do not have permission to open the selected ${noun}.`;
    return new HttpError(message, 403, { code: 'FORBIDDEN', errors: [{ message, path: [path] }] });
}

/**
 * The one place that decides which existing organization and contact a conversion links, used by the save
 * (`convertLead`) and, read-only, by the Convert Lead screen (POST /api/leads/:id/convert/preview), so the screen shows
 * exactly what the save will do.
 *  1. An explicit `existingOrganizationId` / `existingContactId` (picked on the screen) must be a record the user may
 *     view, else 403 (a deleted one is ignored and the name / mobile decide, as before).
 *  2. Otherwise the organization is matched by name as the duplicate rules say (`findConversionOrganization`: an exact
 * *     legal name always; a trade name or "Pvt Ltd" twin while `organizations.name` blocks and its targets include the
 *     column that matched), even one the user can't view (`visible: false`).
 *  3. The contact is matched by its exact mobile (`findLinkableContact`): while a block rule refuses a second contact
 *     with it, the oldest one, even one the user can't view (`visible: false`); otherwise only when exactly one live
 *     contact the user may view has it, else the conversion creates it and the `contacts.mobile` rule warns.
 * `rules` are the compiled organization and contact duplicate rules.
 */
export async function resolveConversionLinks(
    tx: TransactionClient,
    input: ConversionLinkInput,
    user: AuthUser,
    rules: ConversionRules,
    { candidates = false }: { candidates?: boolean } = {},
): Promise<ConversionLinks> {
    let organization: ConversionLinks['organization'] = null;
    if (input.existingOrganizationId) {
        const row = await findLiveOrganizationById(tx, input.existingOrganizationId);
        if (row) {
            if (!canAccessRecord(user, row, 'organizations', 'view')) throw forbiddenLink('organizationName', 'organization');
            organization = { row, visible: true, matchKind: 'selected', matchedField: null };
        }
    }
    if (!organization && input.organizationName?.trim()) {
        const match = await findConversionOrganization(tx, input.organizationName, rules.organizations);
        if (match) {
            organization = { row: match.row, visible: canAccessRecord(user, match.row, 'organizations', 'view'), matchKind: match.matchKind, matchedField: match.matchedField };
        }
    }

    let contact: ConversionLinks['contact'] = null;
    if (input.existingContactId) {
        const row = await tx.contact.findFirst({ where: { id: input.existingContactId, isDeleted: false }, include: contactInclude });
        if (row) {
            if (!canAccessRecord(user, row, 'contacts', 'view')) throw forbiddenLink('contactMobile', 'contact');
            contact = { row, visible: true };
        }
    }
    const mobile = input.contactMobile?.trim() ?? '';
    if (!contact && mobile) contact = await findLinkableContact(tx, mobile, user, rules.contacts ?? []);

    let contactCandidates: ContactRow[] = [];
    if (candidates && mobile) {
        const rows = await tx.contact.findMany({
            where: { mobile, isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'contacts', 'view')] },
            include: contactInclude,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: CONTACT_CANDIDATE_LIMIT,
        });
        contactCandidates = rows.filter((row) => canAccessRecord(user, row, 'contacts', 'view'));
    }
    return { organization, contact, contactCandidates };
}

/** POST /api/leads/:id/convert/preview response: what the conversion will link, with hidden records redacted. */
export interface ConversionPreview {
    organization:
        | { visible: true; id: string; code: string; name: string; matchKind: ConversionOrganizationMatchKind; matchedField: OrgNameMatchField | null }
        | { visible: false; matchKind: ConversionOrganizationMatchKind }
        | null;
    contact: { visible: true; id: string; code: string; name: string } | { visible: false } | null;
    contactCandidates: { id: string; code: string; name: string; organizationName: string }[];
}

export function toConversionPreview(links: ConversionLinks): ConversionPreview {
    const org = links.organization;
    return {
        organization: !org
            ? null
            : org.visible
              ? { visible: true, id: org.row.id, code: org.row.accountCode, name: org.row.organizationName, matchKind: org.matchKind, matchedField: org.matchedField }
              : { visible: false, matchKind: org.matchKind },
        contact: !links.contact
            ? null
            : links.contact.visible
              ? { visible: true, id: links.contact.row.id, code: links.contact.row.contactCode, name: links.contact.row.name }
              : { visible: false },
        contactCandidates: links.contactCandidates.map((row) => ({ id: row.id, code: row.contactCode, name: row.name, organizationName: row.organizationName ?? '' })),
    };
}

/**
 * POST /api/leads/:id/convert/preview — read-only: which organization and contact `convertLead` would link for these
 * values (`resolveConversionLinks`), plus the visible contacts that have the typed mobile. Same access as the
 * conversion's lead check (Leads › Edit on this lead).
 */
export async function previewLeadConversion(leadId: string, body: unknown, user: AuthUser): Promise<ConversionPreview> {
    const values = convertPreviewSchema.parse(body ?? {});
    const lead = await prisma.lead.findFirst({ where: { id: leadId, isDeleted: false }, select: { assignedTo: true, createdBy: true } });
    if (!lead) throw leadNotFound();
    assertRecordAccess(user, lead, 'leads', 'edit');
    const rules = await loadDuplicateRules();
    const links = await runWithDuplicatePolicy({ exclude: [{ module: 'leads', id: leadId }] }, () =>
        resolveConversionLinks(prisma, values, user, rules.modules, { candidates: true }),
    );
    return toConversionPreview(links);
}

/**
 * The conversion's response never carries a linked record the user can't open (DAT-01 V8): a hidden organization or
 * contact comes back as `{ visible: false, id }`, and a new contact shows the typed organization name rather than the
 * hidden organization's legal name. The full DTOs are used only inside the transaction.
 */
export function redactHiddenLinks(
    records: { organization: OrganizationDto; contact: ContactDto },
    links: ConversionLinks,
    typedOrganizationName: string,
): Pick<LeadConversionResult, 'organization' | 'contact'> {
    const hiddenOrganization = Boolean(links.organization && !links.organization.visible);
    const hiddenContact = Boolean(links.contact && !links.contact.visible);
    const organization: LeadConversionResult['organization'] = hiddenOrganization
        ? { visible: false, id: records.organization.id }
        : { ...records.organization, visible: true };
    const contact: LeadConversionResult['contact'] = hiddenContact
        ? { visible: false, id: records.contact.id }
        : { ...records.contact, ...(hiddenOrganization ? { organizationName: typedOrganizationName } : {}), visible: true };
    return { organization, contact };
}

/**
 * POST /api/leads/:id/convert — the frontend's `convertLead` as one serializable transaction: find or create the
 * Organization (by id, then name) and the Contact (by id, then mobile; `resolveConversionLinks`), create the Opportunity (unless
 * `createOpportunity` is off), mark the lead Converted with links to them, and audit it. Any failure rolls the whole conversion back. The lead's record
 * lock (shared with lead edits) also makes concurrent conversions of one lead queue instead of deadlocking.
 */
export async function convertLead(leadId: string, body: unknown, user: AuthUser): Promise<LeadConversionResult> {
    const values = convertLeadSchema.parse(body);
    // A lead that isn't approved is converted only once it is, when its approval process holds converting (CRM-653).
    await assertActionApproved('leads', leadId, 'convert');
    // The new opportunity's follow-up is a fresh value, so it can't be in the past.
    if (values.createOpportunity) assertNotInPast([nextFollowupCheck(values)]);
    // Loaded before the transaction (a cache miss queries through the shared client).
    const [contactConfig, organizationConfig, opportunityConfig, followUpContext, commissionDefault] = await Promise.all([
        loadModuleFieldConfig('contacts'),
        loadModuleFieldConfig('organizations'),
        loadModuleFieldConfig('opportunities'),
        loadFollowUpContext(),
        loadCommissionDefault(),
    ]);

    // The lead is still open while its contact / organization are created: the duplicate rules never report it (its own
    // mobile, email and GST Number would match). The engine's locks are app locks, safe inside the serializable transaction,
    // and a duplicate refusal isn't a unique violation, so it isn't retried.
    const notThisLead = { exclude: [{ module: 'leads' as const, id: leadId }] };
    const { result, followUpRows } = await runWithDuplicatePolicy(notThisLead, () => retryOnceOnUniqueViolation(() => runSerializable(async (tx) => {
        const followUpRows: ActivityCommitRow[] = [];
        await lockRecords(tx, 'lead', [leadId]);
        const lead = await tx.lead.findFirst({ where: { id: leadId, isDeleted: false }, include: leadInclude });
        if (!lead) throw leadNotFound();
        assertRecordAccess(user, lead, 'leads', 'edit');
        if (lead.status === CONVERTED_STATUS) throw HttpError.conflict('This lead has already been converted.');

        const rules = await loadDuplicateRules(tx);
        const links = await resolveConversionLinks(tx, values, user, rules.modules);
        const existingOrganization = links.organization?.row ?? null;
        const existingContact = links.contact?.row ?? null;
        // Each new record is held to its own form's rules for the fields Convert Lead shows, with the extra fields an
        // admin put there merged in. An existing contact or organization is linked as it is, so it isn't checked.
        const extras = values.extraFields;
        const contactDraft = withExtraFields(contactPayload(values, lead, { id: '', organizationName: values.organizationName }), contactConfig, 'contacts', extras.contacts);
        const organizationDraft = withExtraFields(organizationPayload(values, lead), organizationConfig, 'organizations', extras.organizations);
        const contactCheck = existingContact ? null : checkConvertRecord(contactConfig, 'contacts', contactDraft);
        const organizationCheck = existingOrganization ? null : checkConvertRecord(organizationConfig, 'organizations', organizationDraft);
        const opportunityCheck = values.createOpportunity
            ? checkConvertRecord(
                  opportunityConfig,
                  'opportunities',
                  withExtraFields(opportunityPayload(values, lead, null, null, commissionDefault), opportunityConfig, 'opportunities', extras.opportunities),
              )
            : null;
        // Nature of Partner, Referred By, Partner Company and the like are each form's field rules (CRM-410).
        throwFieldIssues([
            ...(contactCheck?.issues ?? []),
            ...(organizationCheck?.issues ?? []),
            ...(opportunityCheck?.issues ?? []),
            // The new opportunity's Followup Type can't be Task or Note (Activities only).
            ...(values.createOpportunity ? activityOnlyTypeIssues(values.followupType) : []),
        ]);

        const organization = existingOrganization
            ? toOrganizationDto(existingOrganization, { isMyAccount: existingOrganization.assignedTo === user.username, isRecentlyViewed: false })
            : await createOrganizationRecord(
                  tx,
                  organizationInputSchema.parse({
                      ...withExtraFields(organizationPayload(values, lead), organizationConfig, 'organizations', extras.organizations),
                      ...organizationCheck?.clears,
                      customFields: organizationCheck?.customFields,
                  }),
                  user,
                  // The new records keep the lead's assignee, whatever the assignment rules say (SEC-07).
                  { inheritedAssignee: lead.assignedTo },
                  { referredBy: lead.referredBy, referredById: lead.referredById },
              );

        // The contact's organization is never reported as its duplicate: a new one was created a moment ago in this
        // transaction (Corporate Emails put on Convert Lead would match the contact's email), a linked one is its own.
        const contact = existingContact
            ? toContactDto(existingContact)
            : await runWithDuplicatePolicy({ exclude: [{ module: 'organizations', id: organization.id }] }, () =>
                  createContactRecord(
                      tx,
                      contactInputSchema.parse({
                          ...withExtraFields(contactPayload(values, lead, organization), contactConfig, 'contacts', extras.contacts),
                          ...contactCheck?.clears,
                          customFields: contactCheck?.customFields,
                      }),
                      user,
                      { inheritedAssignee: lead.assignedTo },
                  ),
              );

        const opportunity = opportunityCheck
            ? await createOpportunityRecord(
                  tx,
                  opportunityInputSchema.parse({
                      ...withExtraFields(opportunityPayload(values, lead, organization, contact, commissionDefault), opportunityConfig, 'opportunities', extras.opportunities),
                      ...opportunityCheck.clears,
                      customFields: opportunityCheck.customFields,
                  }),
                  user,
                  { inheritedAssignee: lead.assignedTo },
                  { referredBy: lead.referredBy, referredById: lead.referredById },
                  // The lead's open follow-up activity moves to the opportunity (no calendar churn), then follows its slot.
                  { context: followUpContext, notify: true, rows: followUpRows, relinkFrom: { module: 'leads', id: leadId } },
              )
            : null;

        // Converting closes the lead (the opportunity carries the follow-up on): its Rating stays as it is today and
        // stops ageing, and its own next follow-up goes.
        const frozen = frozenRatingColumns(lead, businessToday());
        await tx.lead.update({
            where: { id: leadId },
            data: {
                status: CONVERTED_STATUS,
                convertedAt: new Date(),
                convertedBy: user.username,
                convertedOrganizationId: organization.id,
                convertedContactId: contact.id,
                convertedOpportunityId: opportunity?.id ?? null,
                ...frozen,
                nextFollowupDate: null,
                nextFollowupTime: null,
                updatedBy: user.username,
            },
        });
        await auditService.record(tx, {
            entityType: 'Lead',
            entityId: leadId,
            action: 'CONVERT',
            changedBy: user.username,
            changes: {
                status: { from: lead.status, to: CONVERTED_STATUS },
                ...(frozen.rating !== lead.rating ? { rating: { from: lead.rating ?? '', to: frozen.rating ?? '' } } : {}),
                previousFollowUp: { date: toDateOnly(lead.nextFollowupDate), time: lead.nextFollowupTime ?? '' },
                organizationId: organization.id,
                organizationCreated: !existingOrganization,
                contactId: contact.id,
                contactCreated: !existingContact,
                opportunityId: opportunity?.id ?? null,
                opportunityCreated: Boolean(opportunity),
            },
        });

        // The lead is closed now: its own reconcile finds nothing open (moved to the opportunity) or, when no
        // opportunity was created, cancels its follow-up activity.
        const converted = await tx.lead.findUniqueOrThrow({ where: { id: leadId }, select: LEAD_FOLLOW_UP_SELECT });
        followUpRows.push(
            ...(await reconcileRecordFollowUp(tx, leadFollowUpTarget(converted, CONVERTED_ONLY), NO_OUTCOME, user.username, new Date(), { context: followUpContext, notify: true })).rows,
        );

        const result: LeadConversionResult = {
            ...redactHiddenLinks({ organization, contact }, links, values.organizationName),
            opportunity,
            organizationCreated: !existingOrganization,
            contactCreated: !existingContact,
        };
        return { result, followUpRows };
    })));

    await Promise.all([
        cacheService.invalidateEntityCaches('leads'),
        ...(result.opportunity ? [cacheService.invalidateEntityCaches('opportunities')] : []),
        ...(result.organizationCreated ? [cacheService.invalidateEntityCaches('organizations')] : []),
        ...(result.contactCreated ? [cacheService.invalidateEntityCaches('contacts')] : []),
    ]);
    await afterFollowUpCommit(followUpRows, user);
    if (result.organizationCreated) queueEmailVerification({ organizationId: result.organization.id });
    if (result.contactCreated) queueEmailVerification({ contactId: result.contact.id });
    return result;
}
