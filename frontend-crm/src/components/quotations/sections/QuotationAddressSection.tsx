'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Box, Typography } from '@mui/material';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import { useFormContext, useWatch } from 'react-hook-form';

import {
    FIELD_MAX_LENGTH,
    FormGrid,
    LockedField,
    LockedInputs,
    PICKED_CONTACT_HINT,
    usePickedContactLocks,
    FormSection,
    RhfLookup,
    RhfAddressSection,
    RhfPhoneField,
    RhfEmailField,
} from '@/components/forms';
import type { QuotationFormData } from '@/types/quotation.types';
import { getSubdivisionsByCountry } from '@/data/addressMaster';
import { countryIso2OrDefault } from '@/components/forms/AddressPrimitives';
import { resolveQuoteAddress } from '@/services/quotation.service';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { currentContactsFirst, organizationContactLookupFilters } from '@/components/common/lookup';
import { sameName, useFieldRecords } from '@/components/forms/rhf/useFieldRecords';
import { useOrgContactSuggestions } from '@/components/forms/rhf/useOrgContactSuggestions';
import type { Contact } from '@/types/contact.types';

type AddressField =
    | 'billingAddress' | 'billingCity' | 'billingState' | 'billingPostalCode' | 'billingCountry'
    | 'shippingAddress' | 'shippingCity' | 'shippingState' | 'shippingPostalCode' | 'shippingCountry';

const primaryEmail = (c: Contact) => (c.emailAddress.find((e) => e.isPrimary) ?? c.emailAddress[0])?.email ?? '';

export function QuotationAddressSection() {
    const { control, setValue, getValues, getFieldState } = useFormContext<QuotationFormData>();

    const organizationName = useWatch({ control, name: 'organizationName' });
    const contactName = useWatch({ control, name: 'contact' });
    const gstNumber = useWatch({ control, name: 'gstNumber' });
    const organizationId = useWatch({ control, name: 'organizationId' });
    const [billingAddress, billingCity, billingState, billingPostalCode, billingCountry] = useWatch({
        control,
        name: ['billingAddress', 'billingCity', 'billingState', 'billingPostalCode', 'billingCountry'],
    });

    const prevOrgRef = useRef(organizationName);
    const prevContactRef = useRef(contactName);
    // Set once the user changes the organization in this form; from then on every organization refills the address.
    const orgChangedByUserRef = useRef(false);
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

    // ── Address follows the organization (CRM-245) ─────────────────────────────
    // Read-only while the quotation is linked to an organization record, like GST Number. Editable only when it would
    // otherwise block saving: no organization record (a typed name), the organization has no complete billing
    // address on file, or the quotation's own billing address is incomplete (an older quotation).
    const linkedOrg = organizationId ? orgRecords.records.find((o) => o.id === organizationId) : undefined;
    const orgAddressIncomplete = Boolean(linkedOrg) && !resolveQuoteAddress(linkedOrg).hasCompleteAddress;
    const billingHasStates = getSubdivisionsByCountry(countryIso2OrDefault(billingCountry ?? '')).length > 0;
    const quoteBillingComplete = Boolean(
        billingAddress?.trim() && billingCity?.trim() && billingPostalCode?.trim() && (!billingHasStates || billingState?.trim())
    );
    // Once found incomplete for this organization, the address stays editable until the organization changes, so it
    // doesn't lock halfway through the user typing it.
    const [unlockedFor, setUnlockedFor] = useState<string | null>(null);
    if (organizationId && !quoteBillingComplete && unlockedFor !== organizationId) setUnlockedFor(organizationId);
    const addressLocked = Boolean(organizationId) && !orgAddressIncomplete && quoteBillingComplete && unlockedFor !== organizationId;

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

        // A saved quotation (or one made from an opportunity) keeps the address it was loaded with: only an
        // organization the user picked here refills it.
        if (getFieldState('organizationName').isDirty) orgChangedByUserRef.current = true;
        if (org && orgChangedByUserRef.current) {
            // The address is read-only and follows the organization (CRM-245): always overwritten, blank where the
            // organization has nothing, so a previous organization's address never stays behind. Shipping is the
            // organization's own shipping address, falling back to its billing address.
            const opts = { shouldDirty: true, shouldValidate: true } as const;
            const addr = resolveQuoteAddress(org);
            const fill = (name: AddressField, value: string) => {
                if ((getValues(name) ?? '') !== value) setValue(name, value, opts);
            };
            setUnlockedFor(null);
            if (getValues('copyAddressFromBilling')) setValue('copyAddressFromBilling', false, { shouldDirty: true });
            // Country is set before state so the state field validates against the right country.
            fill('billingCountry', addr.billingCountry);
            fill('billingState', addr.billingState);
            fill('billingCity', addr.billingCity);
            fill('billingPostalCode', addr.billingPostalCode);
            fill('billingAddress', addr.billingStreet);
            fill('shippingCountry', addr.shippingCountry);
            fill('shippingState', addr.shippingState);
            fill('shippingCity', addr.shippingCity);
            fill('shippingPostalCode', addr.shippingPostalCode);
            fill('shippingAddress', addr.shippingStreet);
        }
    }, [organizationName, orgRecords.settledFor, orgRecords.records, getValues, getFieldState, setValue]);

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
            <FormSection icon={<BusinessOutlinedIcon />} label="ACCOUNT & CONTACT CONTEXT">
                <FormGrid columns={3}>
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
            </FormSection>

            {/* ── Bottom Section: Reusable Billing & Shipping Address Grid ── */}
            {organizationId && orgAddressIncomplete && !addressLocked && (
                <Typography sx={{ mt: 2.5, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    The organization has no complete address on file, so enter it here (or complete it on the organization).
                </Typography>
            )}
            <RhfAddressSection<QuotationFormData>
                required
                locked={addressLocked}
                lockedNote="From the organization"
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
