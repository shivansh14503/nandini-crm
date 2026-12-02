'use client';

import React, { useEffect, useRef } from 'react';
import { Box, Divider } from '@mui/material';
import { useFormContext, useWatch } from 'react-hook-form';

import {
    FIELD_MAX_LENGTH,
    FormGrid,
    LockedField,
    LockedInputs,
    PICKED_CONTACT_HINT,
    usePickedContactLocks,
    SectionLabel,
    RhfLookup,
    RhfAddressSection,
    RhfPhoneField,
    RhfEmailField,
} from '@/components/forms';
import type { QuotationFormData } from '@/types/quotation.types';
import { normalizeLegacyStateName } from '@/data/addressMaster';
import { normalizeCountryValue } from '@/utils/address';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { currentContactsFirst, organizationContactLookupFilters } from '@/components/common/lookup';
import { sameName, useFieldRecords } from '@/components/forms/rhf/useFieldRecords';
import { useOrgContactSuggestions } from '@/components/forms/rhf/useOrgContactSuggestions';
import type { Contact } from '@/types/contact.types';

const primaryEmail = (c: Contact) => (c.emailAddress.find((e) => e.isPrimary) ?? c.emailAddress[0])?.email ?? '';

export function QuotationAddressSection() {
    const { control, setValue, getValues, getFieldState } = useFormContext<QuotationFormData>();

    const organizationName = useWatch({ control, name: 'organizationName' });
    const contactName = useWatch({ control, name: 'contact' });
    const gstNumber = useWatch({ control, name: 'gstNumber' });

    const prevOrgRef = useRef(organizationName);
    const prevContactRef = useRef(contactName);
    // The contact last picked in the Contact field (Search popup or an exact match), so a namesake can't replace it.
    const pickedContactRef = useRef<Contact | null>(null);

    // Organization and Contact options: server suggestions for the typed text (CRM-153: no whole-table download).
    // As on the Opportunity, Ticket and Contract forms: organizations include similar legal names, and contacts narrow
    // to the chosen organization's people when it has any (contacts who left their job are never offered).
    const { names: orgOptions } = useLookupSuggestions('organization', organizationName ?? '', { similar: true });
    const { names: contactOptions } = useOrgContactSuggestions(contactName, { organizationName });
    // The organization and the contacts the fields name, for the autofill and the locks below.
    const orgRecords = useFieldRecords('organization', organizationName);
    // The organization once typing pauses: a contact's answer isn't asked again on every keystroke of the organization.
    const settledOrganizationName = useDebouncedValue((organizationName ?? '').trim(), 250);
    const contactRecords = useFieldRecords('contact', contactName, {
        limit: 5,
        // Namesakes at this organization first, so the lock finds the one at the chosen organization.
        prefer: settledOrganizationName ? { conditions: { organizationName: { op: 'contains', value: settledOrganizationName } } } : null,
    });
    const contacts = contactRecords.records;
    // Number and email filled from a picked contact are locked, as on Convert Lead.
    const contactLocks = usePickedContactLocks<QuotationFormData>(control, contacts, { contact: 'contact', number: 'contactNumber', email: 'contactEmail', organization: 'organizationName' });

    // Trade Name is the organization's, read-only (CRM-242): shown from the organization record, never saved on the quotation.
    const tradeName = orgRecords.records.find((o) => sameName(o.organizationName, organizationName ?? ''))?.tradeName?.trim() ?? '';

    // ── Mailing name always equals the organization name (shown locked below) ─────
    // Dirty only when the user changed the organization, so opening an older quotation whose saved
    // mailing name differs doesn't flag the form as edited.
    useEffect(() => {
        if ((getValues('mailingName') ?? '') === (organizationName ?? '')) return;
        setValue('mailingName', organizationName ?? '', { shouldDirty: getFieldState('organizationName').isDirty });
    }, [organizationName, getValues, getFieldState, setValue]);

    // ── When Organization changes, auto-fill gstNo & addresses ─────
    useEffect(() => {
        if (organizationName === prevOrgRef.current) return;
        if (!organizationName?.trim()) {
            // Cleared: the quotation is no longer linked to the previous organization, nor carries its GSTIN.
            prevOrgRef.current = organizationName;
            if (getValues('organizationId')) setValue('organizationId', '', { shouldDirty: true });
            if (getValues('gstNumber')) setValue('gstNumber', '', { shouldDirty: true });
            return;
        }
        // Wait for the server's answer for this exact text (a late answer for older text is ignored).
        if (orgRecords.settledFor !== organizationName.trim()) return;
        prevOrgRef.current = organizationName;

        // Exact name only (resolve also returns the same legal name written differently; the form never filled from those).
        const org = orgRecords.records.find((o) => sameName(o.organizationName, organizationName));

        // The link follows the name: an organization of that name, or none (never the previous organization's id).
        if ((getValues('organizationId') ?? '') !== (org?.id ?? '')) setValue('organizationId', org?.id ?? '', { shouldDirty: true });

        // GST Number is read-only (CRM-207): the organization's GSTIN, blank when it is unregistered or not a CRM record.
        const orgGst = org?.gstNumber?.trim() ?? '';
        if ((getValues('gstNumber') ?? '') !== orgGst) setValue('gstNumber', orgGst, { shouldDirty: true, shouldValidate: true });

        if (org) {
            const opts = { shouldDirty: true, shouldValidate: true } as const;

            // Country is set before state so the state field validates against the right country.
            const billingCountry = normalizeCountryValue(org.billingCountry);
            const shippingCountry = normalizeCountryValue(org.shippingCountry || org.billingCountry);

            const billingStreet = org.billingStreet || org.billingAddress;
            if (billingStreet) setValue('billingAddress', billingStreet, opts);
            setValue('billingCountry', billingCountry, opts);
            if (org.billingState) setValue('billingState', normalizeLegacyStateName(org.billingState, billingCountry), opts);
            if (org.billingCity) setValue('billingCity', org.billingCity, opts);
            if (org.billingPostalCode) setValue('billingPostalCode', org.billingPostalCode, opts);

            const shippingStreet = org.shippingStreet || org.shippingAddress;
            if (shippingStreet) setValue('shippingAddress', shippingStreet, opts);
            setValue('shippingCountry', shippingCountry, opts);
            if (org.shippingState) setValue('shippingState', normalizeLegacyStateName(org.shippingState, shippingCountry), opts);
            if (org.shippingCity) setValue('shippingCity', org.shippingCity, opts);
            if (org.shippingPostalCode) setValue('shippingPostalCode', org.shippingPostalCode, opts);
        }
    }, [organizationName, orgRecords.settledFor, orgRecords.records, getValues, setValue]);

    // ── When Contact changes, auto-fill mobile & email ──────────────────────────
    useEffect(() => {
        if (contactName === prevContactRef.current) return;
        if (!contactName?.trim()) {
            // Cleared: the quotation is no longer linked to the previous contact.
            prevContactRef.current = contactName;
            if (getValues('contactId')) setValue('contactId', '', { shouldDirty: true });
            return;
        }
        if (contactRecords.settledFor !== contactName.trim()) return;
        prevContactRef.current = contactName;

        // A contact picked in the Contact Search popup keeps that exact record; otherwise the namesake at the chosen
        // organization, and a namesake who left their job loses a tie to the contact still in it.
        const picked = pickedContactRef.current;
        const org = getValues('organizationName') ?? '';
        const named = currentContactsFirst(contacts).filter((c) => sameName(c.name, contactName));
        const contact =
            (picked && sameName(picked.name, contactName) ? picked : undefined) ??
            named.find((c) => sameName(c.organizationName ?? '', org)) ??
            named[0];

        // The link follows the name: that contact, or none (never the previous contact's id).
        if ((getValues('contactId') ?? '') !== (contact?.id ?? '')) setValue('contactId', contact?.id ?? '', { shouldDirty: true });

        if (contact) {
            const opts = { shouldDirty: true, shouldValidate: true } as const;
            if (contact.mobile) setValue('contactNumber', contact.mobile, opts);
            const email = contact.emailAddress?.[0]?.email;
            if (email) setValue('contactEmail', email, opts);
        }
    }, [contactName, contactRecords.settledFor, contacts, getValues, setValue]);

    // Picking a contact fills in their number, email and organization (as on the Opportunity and Ticket forms); the
    // organization's change then fills its GST number and addresses.
    const touch = { shouldDirty: true, shouldValidate: true } as const;
    const handleContactPicked = (picked: Contact) => {
        pickedContactRef.current = picked;
        setValue('contactId', picked.id, { shouldDirty: true });
        setValue('contactNumber', picked.mobile || '', touch);
        setValue('contactEmail', primaryEmail(picked), touch);
        if (picked.organizationName) setValue('organizationName', picked.organizationName, touch);
    };
    const handleContactCleared = () => {
        pickedContactRef.current = null;
        setValue('contactId', '', { shouldDirty: true });
        setValue('contactNumber', '', touch);
        setValue('contactEmail', '', touch);
    };

    return (
        <Box sx={{ p: { xs: 2.5, md: 3.5 } }}>
            {/* ── Top Section: Organization & Contact Header Grid ── */}
            <SectionLabel label="ACCOUNT & CONTACT CONTEXT" sx={{ mb: 3 }} />

            <FormGrid columns={3} sx={{ mb: 4 }}>
                {/* ── Account ── */}
                <LockedInputs locked={contactLocks.organization}>
                    <RhfLookup<QuotationFormData, 'organization'>
                        name="organizationName"
                        label="Organization Name"
                        options={orgOptions}
                        lookupType="organization"
                        placeholder="Search or select organization..."
                        hint={contactLocks.organization ? PICKED_CONTACT_HINT : 'Linked client organization'}
                        maxLength={FIELD_MAX_LENGTH.organizationName}
                    />
                </LockedInputs>
                {/* Organization, Trade and Mailing Name on one row (CRM-242); Trade Name follows the organization. */}
                <LockedField
                    name="tradeName"
                    label="Trade Name"
                    value={tradeName}
                    placeholder="Not set"
                    hint="From the organization"
                />
                <LockedField
                    name="mailingName"
                    label="Mailing Name"
                    value={organizationName ?? ''}
                    hint="As on billing documents • follows Organization"
                />
                {/* Read-only (CRM-207): follows the organization's GSTIN, blank when it is unregistered. */}
                <LockedField
                    name="gstNumber"
                    label="GST Number"
                    value={gstNumber ?? ''}
                    placeholder="Unregistered"
                    hint="From the organization"
                />

                {/* ── Recipient ── */}
                <RhfLookup<QuotationFormData, 'contact'>
                    name="contact"
                    label="Contact"
                    required
                    options={contactOptions}
                    lookupType="contact"
                    lockedLookupFilters={organizationContactLookupFilters(organizationName)}
                    onSelectRecord={handleContactPicked}
                    onClearRecord={handleContactCleared}
                    placeholder="Search or select contact..."
                    hint="Signatory / quote recipient"
                    fieldSize="md"
                    maxLength={FIELD_MAX_LENGTH.personName}
                />
                <LockedInputs locked={contactLocks.number}>
                    <RhfPhoneField<QuotationFormData>
                        name="contactNumber"
                        label="Contact Number"
                        placeholder="e.g. 9800000000"
                        hint={contactLocks.number ? PICKED_CONTACT_HINT : 'Direct phone / WhatsApp'}
                    />
                </LockedInputs>
                <LockedInputs locked={contactLocks.email}>
                    <RhfEmailField<QuotationFormData>
                        name="contactEmail"
                        label="Contact Email"
                        placeholder="contact@company.com"
                        hint={contactLocks.email ? PICKED_CONTACT_HINT : 'Receives the quotation PDF'}
                    />
                </LockedInputs>
            </FormGrid>

            <Divider sx={{ my: 3.5, borderColor: 'var(--mui-palette-border-light)' }} />

            {/* ── Bottom Section: Reusable Billing & Shipping Address Grid ── */}
            <RhfAddressSection<QuotationFormData>
                required
                billingTitle="BILLING ADDRESS"
                shippingTitle="SHIPPING ADDRESS"
                streetLabel="Street"
                shippingStreetLabel="Street"
                copyLabel="Copy address from left"
            />
        </Box>
    );
}

export default QuotationAddressSection;
