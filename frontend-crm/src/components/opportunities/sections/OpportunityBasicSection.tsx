'use client';

import React, { useEffect, useRef } from 'react';
import { Box, Typography } from '@mui/material';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import { useFormContext, useWatch, type Path } from 'react-hook-form';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import MonetizationOnOutlinedIcon from '@mui/icons-material/MonetizationOnOutlined';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';

import {
    FIELD_MAX_LENGTH,
    FormField,
    FormGrid,
    FormGridItem,
    FormSection,
    RhfAmountField,
    RhfDateTimeField,
    RhfEmailField,
    RhfFileUpload,
    RhfLookup,
    RhfMultiAutocomplete,
    RhfPhoneField,
    RhfSelect,
    RhfTextField,
    ReadOnlyField,
    RhfUppercaseField,
    LockedInputs,
    PICKED_CONTACT_HINT,
    usePickedContactLocks,
    usePickerAutofill,
    PartnerCompanyLookup,
    ReferredByLookup,
} from '@/components/forms';
import { useQueryClient } from '@tanstack/react-query';
import { resolveLookupRecords } from '@/hooks/queries/useRecordLookups';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { isPickableContact, organizationContactLookupFilters } from '@/components/common/lookup';
import { useFieldRecords } from '@/components/forms/rhf/useFieldRecords';
import { useOrgContactSuggestions } from '@/components/forms/rhf/useOrgContactSuggestions';
import { useProductCategoryLineGuard } from '@/components/forms/rhf/useProductCategoryLineGuard';
import type { Contact } from '@/types/contact.types';
import type { OpportunityFormData } from '@/types/opportunity.types';
import {
    APPROVAL_PENDING_STAGE,
    OPPORTUNITY_SALES_STAGES,
    OPPORTUNITY_TYPES,
    OPPORTUNITY_COMMISSIONS,
    OPPORTUNITY_COMMISSION_TYPES,
    OPPORTUNITY_DOCUMENT_OPTIONS,
} from '@/types/opportunity.types';
import {
    PRODUCT_CATEGORIES,
    LEAD_SOURCES,
    FOLLOWUP_TYPES,
} from '@/types/lead.types';
import { useDropdownOptionsGetter } from '@/hooks/queries/useFormConfigs';
import { useFormMode } from '@/context/FormModeContext';
import { useFieldOverride } from '@/context/FormConfigContext';
import { RecordLink } from '@/components/common/RecordLink';
import { ROUTES } from '@/config/constants';
import { useOpportunityBilling } from '@/hooks/queries/useSubOpportunities';
import type { SubOpportunityListRow } from '@/types/subOpportunity.types';
import { LINE_ITEM_TOTAL_LABELS } from '@/lib/line-items';
import { fmtDayOrRaw, fmtMoney } from '@/utils/formats';
import { LINE_ITEM_CARD_AMOUNTS } from '@/components/common/scorecard/stageScorecard';
import { CUSTOMER_RESPONSES, FieldGlow, useFollowUpDecision } from '@/components/forms/FollowUpDecision';
import { CLOSED_LOST_STAGE, CLOSED_STAGES, useOpportunityResponseConfig } from '@/utils/opportunityResponseRules';
import { FOLLOW_UP_ACTIVITY_HINT, FOLLOW_UP_ACTIVITY_SHORT_HINT, useFollowUpActivitiesOn } from '@/utils/followUpActivities';

type F = OpportunityFormData;

const BILLED_IN_PARTS_HINT = 'Billed in parts: each sub-opportunity has its own invoice';
const NOT_SET = 'Not set yet';

export interface OpportunityBasicSectionProps {
    /** Top-right toast of the form (e.g. "previous follow-up has expired"). */
    notify?: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
    /** Told while the user still owes the next follow-up decision; the form refuses to save until it's made. */
    onDecisionPendingChange?: (pending: boolean) => void;
    /** The saved Sales Stage (edit): changing it needs a Customer Response (CRM-608). */
    savedStage?: string;
    /** The stored Customer Response (edit): the form opens without one, and a deal that is lost keeps it. */
    lastResponse?: string;
    /**
     * The BASIC tab of a sub-opportunity (view only): the parent's Billing Details, Commission and Documentation sections
     * are left out (CRM-617); its own Billing Details section (`subOpportunityInvoice`, Invoice No / Invoice Date) takes the
     * parent's Billing Details' place (CRM-656, named so since CRM-662). The two are separate cards: the sub-opportunity's
     * renders outside the opportunity's Form Builder settings, so renaming or removing the parent's never touches it.
     */
    asSubOpportunity?: boolean;
    /** A sub-opportunity's own Billing Details section (Invoice No / Invoice Date), shown where the opportunity has its own. */
    subOpportunityInvoice?: React.ReactNode;
}

/** One Invoice No / Invoice Date of a part: the field's admin label, "Not set yet" (muted) until it is filled in. */
function PartInvoiceValue({ name, label, value }: { name: 'invoiceNo' | 'invoiceDate'; label: string; value: string }) {
    const override = useFieldOverride(name, { label });
    if (override?.hidden) return null;
    return (
        <ReadOnlyField
            label={override?.label ?? label}
            clamp={false}
            value={value || <Box component="span" sx={{ color: 'var(--mui-palette-text-muted)', fontWeight: 500 }}>{NOT_SET}</Box>}
            sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
        />
    );
}

/**
 * Invoice No / Invoice Date of a deal billed in parts (CRM-616), grouped by sub-opportunity (CRM-628): one small block
 * per live sub-opportunity (oldest first), its number once as the heading (a link to it), then its own Invoice No and
 * Invoice Date. Read only in the view and the edit form: the deal's own fields stay empty while it is billed in parts.
 */
function PartInvoices({ subs }: { subs: readonly SubOpportunityListRow[] }) {
    const { mode } = useFormMode();
    const editing = mode !== 'view';
    return (
        <FormGridItem span="full">
            {editing && (
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mb: 1 }}>{BILLED_IN_PARTS_HINT}</Typography>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))', gap: 1.5 }}>
                {subs.map((sub) => (
                    <Box
                        key={sub.id}
                        sx={{
                            minWidth: 0,
                            p: 1.5,
                            borderRadius: '10px',
                            border: '1px solid var(--mui-palette-border-main)',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                        }}
                    >
                        {/* The edit form opens it in a new tab so the changes being made aren't lost. */}
                        <RecordLink
                            href={ROUTES.SUB_OPPORTUNITY_DETAIL(sub.id)}
                            newTab={editing}
                            sx={{ display: 'inline-block', mb: 1, fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-text-blue-700)', overflowWrap: 'anywhere' }}
                        >
                            {sub.subOpportunityCode}
                        </RecordLink>
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 2, rowGap: 1 }}>
                            <PartInvoiceValue name="invoiceNo" label="Invoice No" value={sub.invoiceNo ?? ''} />
                            <PartInvoiceValue name="invoiceDate" label="Invoice Date" value={sub.invoiceDate ? fmtDayOrRaw(sub.invoiceDate) : ''} />
                        </Box>
                    </Box>
                ))}
            </Box>
        </FormGridItem>
    );
}

// Stable fallbacks while the lists load, so memoized suggestions don't recompute every render.

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const primaryEmail = (c: Contact) => (c.emailAddress.find((e) => e.isPrimary) ?? c.emailAddress[0])?.email ?? '';

/**
 * BASIC tab of the Opportunity form, built from the shared React Hook Form fields (as the Lead, Ticket and Convert
 * Lead forms are), so every field shows its own error and the lookups search the CRM's own records.
 * Must be rendered inside a `FormProvider<OpportunityFormData>`.
 */
/**
 * Actual (Before Tax) of the deal (Total Taxable Amount − Lump Sum Discount, as the list column and the line items'
 * summary), shown in the detail view only: the line items work it out, so it is never typed in. `name` lets the
 * Form Builder place, relabel or hide it like any built-in field.
 */
function ActualBeforeTaxField({ name }: { name: 'actualBeforeTax' }) {
    const { mode } = useFormMode();
    const { control } = useFormContext<F>();
    const [actualBeforeTax, subtotal, lumpSumDiscount] = useWatch({ control, name: [name, 'subtotal', 'lumpSumDiscount'] });
    if (mode !== 'view') return null;
    const amount = LINE_ITEM_CARD_AMOUNTS.actualBeforeTax.of({ actualBeforeTax: actualBeforeTax || null, subtotal, lumpSumDiscount });
    return (
        <FormField name={name} label={LINE_ITEM_TOTAL_LABELS.actualBeforeTax} viewValue={fmtMoney(amount, { minDecimals: 0, maxDecimals: 2 })}>
            {null}
        </FormField>
    );
}

export function OpportunityBasicSection({ notify, onDecisionPendingChange, savedStage = '', lastResponse = '', asSubOpportunity = false, subOpportunityInvoice }: OpportunityBasicSectionProps) {
    const getOptions = useDropdownOptionsGetter('opportunities');
    const { control, getValues, setValue, formState } = useFormContext<F>();
    const { mode } = useFormMode();
    const isEdit = mode === 'edit';
    const editable = mode !== 'view';
    // Billed in parts: each sub-opportunity (In Process / Closed Won) holds an invoice, so the deal's own Invoice No
    // / Date stay empty and show the parts' instead (CRM-616). A sub-opportunity's own BASIC tab shows its own.
    const recordId = useWatch({ control, name: 'id' as Path<F> }) as string | undefined;
    const { data: billing } = useOpportunityBilling(mode !== 'create' && !asSubOpportunity ? recordId : undefined);
    const partInvoices = [...(billing?.subOpportunities ?? [])].reverse();
    const billedInParts = partInvoices.length > 0;

    // Sales Stage → the Customer Responses that fit it → keep or reschedule the next follow-up (FollowUpDecision).
    // Closed Won / Lost take no follow-up; Closed Won no response either, Closed Lost any of them, as what the deal was
    // lost on. A "no follow-up" response (Do Not Contact) clears the follow-up. Same rules on the server (opportunity.followUp.ts); admins set them in Form Builder › Response Rules.
    const responseRules = useOpportunityResponseConfig();
    const stage = useWatch({ control, name: 'salesStage' }) ?? '';
    const response = useWatch({ control, name: 'customerResponse' }) ?? '';
    const closed = editable && CLOSED_STAGES.has(stage);
    /** A lost deal may say what it was lost on: a response of its own, else its last one stays. */
    const lost = isEdit && stage === CLOSED_LOST_STAGE;
    const skipsFollowUp = isEdit && !closed && responseRules.noFollowUp(response);
    // An edit records a follow-up only with a Customer Response (CRM-608, as on leads): left empty, it changes details
    // only. A new Sales Stage (other than Closed Won / Lost) needs one.
    const stageChanged = isEdit && stage.trim().toLowerCase() !== savedStage.trim().toLowerCase();
    const responseRequired = isEdit && !closed && stageChanged;
    const followUpLocked = isEdit && !response.trim();
    const followUpActivities = useFollowUpActivitiesOn();
    const { setAnchor: setResponseAnchor, onResponseChange, onSuspendChange, glow: followUpGlow, popper: followUpPopper } = useFollowUpDecision({
        enabled: isEdit,
        notify,
        onPendingChange: onDecisionPendingChange,
        // Cleared again (e.g. a stage change drops it): the saved follow-up comes back.
        responseOptional: true,
        suspended: closed,
    });
    const stageResponses = responseRules.responseCategory ? responseRules.responsesFor(lost ? '' : stage) : CUSTOMER_RESPONSES;
    // A stored response from an older list still reads in view mode.
    const customerResponseOptions = !isEdit && response && !stageResponses.includes(response) ? [...stageResponses, response] : stageResponses;
    const onPickResponse = (next: string, previous: string) => {
        // Do Not Contact: nothing to keep or reschedule, the follow-up goes on save.
        if (responseRules.noFollowUp(next)) onResponseChange('', previous);
        else onResponseChange(next, previous);
    };
    const onStageChange = (next: string, previous: string) => {
        if (!isEdit) return;
        const current = getValues('customerResponse') ?? '';
        if (CLOSED_STAGES.has(next)) {
            if (current && next !== CLOSED_LOST_STAGE) setValue('customerResponse', '', { shouldDirty: true });
            onSuspendChange(true);
            return;
        }
        if (current && !responseRules.allows(current, next)) {
            setValue('customerResponse', '', { shouldDirty: true });
            onResponseChange('', current);
            notify?.(`"${current}" doesn't fit Sales Stage ${next}. Pick a Customer Response for this stage.`, 'info');
        }
        // Reopened with a response picked meanwhile: keep or reschedule, unless it takes no follow-up.
        if (CLOSED_STAGES.has(previous) && !responseRules.noFollowUp(getValues('customerResponse') ?? '')) onSuspendChange(false);
    };
    const productCategory = useWatch({ control, name: 'productCategory' }) ?? [];

    // Organizations and contacts from the CRM (as on the Ticket form), asked of the server for what the fields say
    // (CRM-153: no whole-table download). Contact suggestions narrow to the chosen organization's people when it has
    // any on file.
    const queryClient = useQueryClient();
    const organizationName = useWatch({ control, name: 'organizationName' }) ?? '';
    const contactName = useWatch({ control, name: 'contact' }) ?? '';
    const settledOrganizationName = useDebouncedValue(organizationName.trim(), 250);
    // Namesakes at the chosen organization first (the one the locks and the pick take).
    const preferOrganization = settledOrganizationName
        ? { conditions: { organizationName: { op: 'contains' as const, value: settledOrganizationName } } }
        : null;
    const contactRecords = useFieldRecords('contact', contactName, { enabled: editable, limit: 5, prefer: preferOrganization });
    const contacts = contactRecords.records;
    // Which commission, payee bank and document fields show, are required and are emptied when hidden, Add Document
    // locked to Yes at Sales Stage PO, and Commission Type filled in (and locked) from the Commission Amount, come from
    // the form's Field Rules (Form Builder › Field Rules, CRM-410, CRM-607).
    // Contacts who left their job aren't offered (the Contact Search popup's Left Job filter is locked to No).
    const { names: contactNames } = useOrgContactSuggestions(contactName, { organizationName, enabled: editable });

    // Number, email and organization taken from the picked contact are locked (as Convert Lead locks the lead's values).
    const locks = usePickedContactLocks<F>(control, contacts, { contact: 'contact', number: 'contactNumber', email: 'contactEmail', organization: 'organizationName' });

    // What the contact fills in (number, email, organization) goes again when the contact does (cleared, typed over, or
    // another picked), wherever the user hasn't changed it (CRM-568); on a saved opportunity the number and email count
    // as its contact's.
    const autofill = usePickerAutofill<F>(null, { loadedFills: { contact: ['contactNumber', 'contactEmail'] } });

    // A contact who belongs to a different organization no longer applies: once the typed name is an organization
    // on file, a contact of another organization is cleared. Only once the name is edited: a saved record opens as it is.
    const savedOrganizationName = formState.defaultValues?.organizationName ?? '';
    const organizationEdited = editable && !sameName(organizationName, savedOrganizationName);
    // Is the typed name an organization on file? Asked once typing pauses (exact name only, as before).
    const organizationRecords = useFieldRecords('organization', organizationName, { enabled: organizationEdited, limit: 5 });
    // The organization name this check last ran for, so it runs once per name (not again when the contact changes).
    const checkedOrganizationRef = useRef('');
    useEffect(() => {
        if (!organizationEdited) return;
        const typed = organizationName.trim();
        if (!typed || checkedOrganizationRef.current === typed) return;
        // Wait for the answers for this exact text (a late answer for older text is ignored).
        if (organizationRecords.settledFor !== typed || settledOrganizationName !== typed) return;
        const currentContact = getValues('contact')?.trim();
        if (currentContact && contactRecords.settledFor !== currentContact) return;
        checkedOrganizationRef.current = typed;
        if (!organizationRecords.records.some((o) => sameName(o.organizationName, typed))) return;
        if (!currentContact) return;
        const match = contactRecords.records.find((c) => sameName(c.name, currentContact));
        // What the contact filled in goes with it.
        if (match?.organizationName && !sameName(match.organizationName, typed)) setValue('contact', '', { shouldDirty: true });
    }, [organizationEdited, organizationName, settledOrganizationName, organizationRecords, contactRecords, getValues, setValue]);

    // Picking a contact fills in their number, email and organization. When people at several companies share the
    // name, the one at the organization already chosen wins (the suggestions list that organization's people first),
    // unless they left their job: the pickers don't offer them, so they never replace the contact picked.
    const handleContactPicked = (picked: Contact) => {
        const org = getValues('organizationName')?.trim();
        const fill = (contact: Contact) => {
            autofill.pick('contact', { contactNumber: contact.mobile, contactEmail: primaryEmail(contact), organizationName: contact.organizationName });
        };
        const atOrg = (c: Contact) => isPickableContact(c) && sameName(c.name, picked.name) && sameName(c.organizationName ?? '', org ?? '');
        if (!org || atOrg(picked)) return fill(picked);
        // A namesake at the chosen organization? Ask the server for that name's contacts (that organization's first).
        void resolveLookupRecords(queryClient, 'contact', picked.name, {
            limit: 5,
            prefer: { conditions: { organizationName: { op: 'contains', value: org } } },
        })
            .then((found) => found.find(atOrg))
            .catch(() => undefined)
            .then((namesake) => {
                // Ignore the answer when the Contact field moved on meanwhile.
                if (!sameName(getValues('contact') ?? '', picked.name)) return;
                fill(namesake ?? picked);
            });
    };

    // Line items follow the Product Category (CRM-173): removing a category that still has lines asks first.
    const categoryGuard = useProductCategoryLineGuard();

    return (
        <Box sx={{ p: { xs: 2.5, md: 3.5 } }}>
            {categoryGuard.dialog}
            {/* ══════════════════════════════════════════════════════════════════════ */}
            {/* PRIMARY OPPORTUNITY DETAILS                                           */}
            {/* ══════════════════════════════════════════════════════════════════════ */}
            <FormSection icon={<ArticleOutlinedIcon sx={{ fontSize: 18 }} />} label="Primary Opportunity Details">
                <FormGrid columns={3}>
                    {/* ── Customer ── */}
                    <LockedInputs locked={locks.organization}>
                        {/* Plain text, not an organization picker: the API still links the opportunity to the organization
                            of that name when there is one. */}
                        <RhfTextField<F>
                            name="organizationName"
                            label="Organization name"
                            required
                            uppercase
                            hint={locks.organization ? PICKED_CONTACT_HINT : 'Client company name'}
                            placeholder="Enter legal / trading organization name"
                            maxLength={FIELD_MAX_LENGTH.organizationName}
                        />
                    </LockedInputs>

                    <RhfLookup<F, 'contact'>
                        name="contact"
                        label="Contact"
                        required
                        hint="Primary decision maker"
                        lookupType="contact"
                        lockedLookupFilters={organizationContactLookupFilters(organizationName)}
                        options={contactNames}
                        onSelectRecord={handleContactPicked}
                        placeholder="Type or select contact..."
                        maxLength={FIELD_MAX_LENGTH.personName}
                    />

                    <LockedInputs locked={locks.number}>
                        <RhfPhoneField<F>
                            name="contactNumber"
                            label="Contact Number"
                            hint={locks.number ? PICKED_CONTACT_HINT : 'Mobile / direct phone'}
                            placeholder="e.g. 9800000000"
                        />
                    </LockedInputs>

                    <LockedInputs locked={locks.email}>
                        <RhfEmailField<F>
                            name="contactEmail"
                            label="Contact Email"
                            hint={locks.email ? PICKED_CONTACT_HINT : 'Official contact email'}
                            placeholder="corporate.contact@company.com"
                        />
                    </LockedInputs>

                    {/* An active referral; shown and required for Lead Source CA / Reference by the Field Rules (as on the Lead form). */}
                    <ReferredByLookup<F> name="referredBy" idName="referredById" />

                    {/* A partner organization (picker opens on Customer Type = Partner); shown and required for Lead Source Partner by the Field Rules. */}
                    <PartnerCompanyLookup<F> name="partnerCompany" />

                    {/* Starts empty. Picks the CRM user who brought the deal in (stored by username, like Assigned to); an outside referrer can still be typed. */}
                    <RhfLookup<F, 'user'>
                        name="leadGivenBy"
                        label="Lead Given By"
                        required
                        hint="Referrer or internal sponsor"
                        lookupType="user"
                        userPool="people"
                        freeText
                        placeholder="Internal sponsor or external referrer..."
                        maxLength={FIELD_MAX_LENGTH.organizationName}
                    />

                    {/* ── Pipeline ── */}
                    <RhfSelect<F>
                        name="type"
                        label="Type"
                        required
                        hint="Nature of deal"
                        options={getOptions('opportunity_type', OPPORTUNITY_TYPES)}
                        placeholder="Select Type"
                    />

                    <RhfSelect<F>
                        name="leadSource"
                        label="Lead Source"
                        required
                        options={getOptions('shared_lead_source', LEAD_SOURCES)}
                        placeholder="Select Lead Source"
                    />

                    {/* View only: the deal's Actual (Before Tax) from its line items, just before Sales Stage (CRM-241). */}
                    <ActualBeforeTaxField name="actualBeforeTax" />

                    <RhfSelect<F>
                        name="salesStage"
                        alwaysSet
                        label="Sales Stage"
                        required
                        hint="Pipeline phase"
                        options={getOptions('opportunity_sales_stage', OPPORTUNITY_SALES_STAGES)}
                        disabledOptions={[APPROVAL_PENDING_STAGE]}
                        placeholder="Select Sales Stage"
                        onValueChange={onStageChange}
                    />

                    {/* Shown, required and capped at Actual (Before Tax) by the Field Rules (Form Builder, CRM-387/388). */}
                    <RhfAmountField<F> name="advanceAmount" label="Advance Amount" hint="Advance received from the customer (₹)" />

                    {/* ── Follow-up & ownership ── */}
                    <RhfSelect<F>
                        name="followupType"
                        label="Followup Type"
                        hint="Default: Call"
                        options={getOptions('shared_followup_type', FOLLOWUP_TYPES)}
                        placeholder="Select Type"
                    />

                    {/* Picked to record a follow-up (a new opportunity has none to report on yet), from the responses that
                        fit the Sales Stage; left empty, the edit changes details only. Needed when the Sales Stage
                        changes. A deal that is lost may take one, as what it was lost on; a won one takes none. */}
                    {mode !== 'create' && (!closed || lost) && (
                        <Box ref={setResponseAnchor} sx={{ minWidth: 0, '&& > *': { mb: 0 } }}>
                            <RhfSelect<F>
                                name="customerResponse"
                                label="Customer Response"
                                required={responseRequired}
                                hint={!isEdit ? 'From the last follow-up' : lost ? 'What the deal was lost on' : responseRequired ? `Sales Stage changed: pick one for ${stage}` : 'Leave empty to change details only'}
                                options={customerResponseOptions}
                                // Already the admin's list, narrowed to the Sales Stage (Response Rules): the field's
                                // whole list would offer responses the stage doesn't allow (CRM-192).
                                keepOptions
                                placeholder="Select customer response"
                                onValueChange={onPickResponse}
                            />
                        </Box>
                    )}

                    {closed ? (
                        <FollowUpNote>
                            {stage === CLOSED_LOST_STAGE
                                ? `A lost deal takes no next follow-up: it is cleared when you save.${lost && !response && lastResponse ? ` "${lastResponse}" stays as what it was lost on, unless you pick another Customer Response.` : ''}`
                                : 'A won deal keeps no Customer Response or next follow-up: both are cleared when you save.'}
                        </FollowUpNote>
                    ) : skipsFollowUp ? (
                        <FollowUpNote>{`"${response}" takes no more follow-ups: the next follow-up is removed when you save.`}</FollowUpNote>
                    ) : (
                        // Locked (same look as every locked input) until a Customer Response is picked.
                        <LockedInputs locked={followUpLocked}>
                            <FieldGlow active={followUpGlow}>
                                <RhfDateTimeField<F>
                                    dateName="nextFollowupDate"
                                    timeName="nextFollowupTime"
                                    label="Next Followup Date"
                                    required
                                    disabled={followUpLocked}
                                    hint={
                                        followUpLocked ? (
                                            'Pick a Customer Response to change it'
                                        ) : followUpActivities ? (
                                            <span title={FOLLOW_UP_ACTIVITY_HINT}>{FOLLOW_UP_ACTIVITY_SHORT_HINT}</span>
                                        ) : (
                                            'Next touchpoint'
                                        )
                                    }
                                />
                            </FieldGlow>
                        </LockedInputs>
                    )}

                    <RhfLookup<F, 'user'>
                        name="assignedTo"
                        label="Assigned to"
                        required
                        hint="Account executive"
                        lookupType="user"
                        placeholder="Assign to user..."
                    />

                    {followUpPopper}

                    {/* Product Category (multi-select chips, full row) */}
                    <RhfMultiAutocomplete<F>
                        name="productCategory"
                        label="Product Category"
                        required
                        hint={`${productCategory.length} category selected`}
                        options={getOptions('shared_product_category', PRODUCT_CATEGORIES)}
                        placeholder="Search and select products..."
                        onBeforeChange={categoryGuard.onBeforeChange}
                    />
                </FormGrid>

                {/* ── Notes: full width ── */}
                <FormGrid columns={1} sx={{ mt: 2.5 }}>
                    <FormGridItem>
                        <RhfTextField<F>
                            name="remarks"
                            label="Remarks"
                            hint="Stage summary & action items"
                            multiline
                            placeholder="Provide current milestone details or immediate actions..."
                        />
                    </FormGridItem>
                </FormGrid>
            </FormSection>

            {/* Billing Details, Commission and Documentation are the opportunity's own: a sub-opportunity shows its own
                Billing Details section (Invoice No / Date) where the parent's is (CRM-656); Commission and Documentation stay on the parent (CRM-617). */}
            {asSubOpportunity ? subOpportunityInvoice : (
                <>
                    {/* ══════════════════════════════════════════════════════════════════════ */}
                    {/* BILLING DETAILS                                                       */}
                    {/* ══════════════════════════════════════════════════════════════════════ */}
                    <FormSection icon={<ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />} label="Billing Details">
                        <FormGrid columns={3}>
                            {billedInParts ? (
                                <PartInvoices subs={partInvoices} />
                            ) : (
                                <>
                                    <RhfTextField<F>
                                        name="invoiceNo"
                                        label="Invoice No"
                                        hint="Reference number"
                                        placeholder="e.g. INV-2026-0982"
                                        fieldSize="sm"
                                        maxLength={FIELD_MAX_LENGTH.shortCode}
                                    />

                                    <RhfTextField<F> name="invoiceDate" label="Invoice Date" hint="Billing issue date" type="date" fieldSize="sm" allowPastDates />
                                </>
                            )}
                        </FormGrid>
                    </FormSection>

                    {/* ══════════════════════════════════════════════════════════════════════ */}
                    {/* COMMISSION                                                            */}
                    {/* ══════════════════════════════════════════════════════════════════════ */}
                    <FormSection icon={<MonetizationOnOutlinedIcon sx={{ fontSize: 18 }} />} label="Commission">
                        <FormGrid columns={3}>
                            <RhfSelect<F>
                                name="commission"
                                label="Commission"
                                required
                                hint="Sales / partner commission"
                                options={getOptions('opportunity_commission', OPPORTUNITY_COMMISSIONS)}
                                placeholder="Select Commission"
                                fieldSize="sm"
                            />

                            <RhfAmountField<F> name="commissionAmount" label="Commission Amount" hint="Commission payable on this deal (₹)" fieldSize="sm" />

                            {/* Filled in and locked from the Commission Amount by the Field Rules (Self up to ₹1,000, Other above by default). */}
                            <RhfSelect<F>
                                name="commissionType"
                                label="Commission Type"
                                hint="Filled in from the Commission Amount"
                                options={getOptions('opportunity_commission_type', OPPORTUNITY_COMMISSION_TYPES)}
                                placeholder="Select Commission Type"
                                fieldSize="sm"
                            />

                            {/* The commission payee's bank details (shown for Commission Type Other by the Field Rules). Same fields as on the Organization form. */}
                            <RhfTextField<F>
                                name="accountName"
                                label="Account Name"
                                hint="Payee's account holder name"
                                placeholder="e.g. Rohit Verma"
                                maxLength={FIELD_MAX_LENGTH.organizationName}
                            />
                            <RhfTextField<F>
                                name="accountNo"
                                label="Account No"
                                placeholder="e.g. 50200012345678"
                                numericOnly
                                maxLength={FIELD_MAX_LENGTH.bankAccount}
                            />
                            <RhfTextField<F>
                                name="bankName"
                                label="Bank Name"
                                placeholder="e.g. HDFC Bank, ICICI Bank, SBI"
                                maxLength={FIELD_MAX_LENGTH.personName}
                            />
                            <RhfUppercaseField<F> name="ifscCode" label="IFSC Code" placeholder="e.g. HDFC0001234" maxLength={FIELD_MAX_LENGTH.ifsc} />
                            <RhfUppercaseField<F>
                                name="panNumber"
                                label="PAN Number"
                                hint="10-character PAN"
                                placeholder="e.g. ABCDE1234F"
                                maxLength={FIELD_MAX_LENGTH.pan}
                            />
                        </FormGrid>
                    </FormSection>

                    {/* ══════════════════════════════════════════════════════════════════════ */}
                    {/* DOCUMENTATION                                                         */}
                    {/* ══════════════════════════════════════════════════════════════════════ */}
                    <FormSection icon={<FolderOutlinedIcon sx={{ fontSize: 18 }} />} label="Documentation">
                        <FormGrid columns={3}>
                            {/* Set to Yes and locked at Sales Stage PO by the Field Rules; its fields show while it is Yes. */}
                            <RhfSelect<F>
                                name="addDocument"
                                label="Add Document"
                                hint="Documents / PO attached"
                                options={getOptions('opportunity_add_document', OPPORTUNITY_DOCUMENT_OPTIONS)}
                                placeholder="Select"
                                fieldSize="sm"
                            />

                            <RhfTextField<F>
                                name="documentNo"
                                label="Document No"
                                hint="PO / document reference"
                                placeholder="e.g. PO-2026-0188"
                                fieldSize="sm"
                                maxLength={FIELD_MAX_LENGTH.shortCode}
                            />

                            <RhfTextField<F> name="documentDate" label="Document Date" hint="Date on the document" type="date" fieldSize="sm" allowPastDates />

                            <RhfFileUpload<F> name="documentFile" label="Upload Doc" module="opportunities" hint="PDF, image, Word or Excel" />
                        </FormGrid>
                    </FormSection>
                </>
            )}
        </Box>
    );
}

/** Stands in for the Next Followup Date when the save schedules none (closed deal, Do Not Contact). */
function FollowUpNote({ children }: { children: React.ReactNode }) {
    return (
        <Box
            sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1,
                alignSelf: 'start',
                minWidth: 0,
                mt: 3,
                p: 1.25,
                borderRadius: '8px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-subtle)',
            }}
        >
            <EventBusyOutlinedIcon sx={{ fontSize: 18, mt: 0.1, color: 'var(--mui-palette-text-muted)' }} />
            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>{children}</Typography>
        </Box>
    );
}
