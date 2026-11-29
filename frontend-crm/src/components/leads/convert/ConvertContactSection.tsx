'use client';

import React, { useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Button, Link } from '@mui/material';
import { ROUTES } from '@/config/constants';
import { useFormContext, useWatch } from 'react-hook-form';

import { ConvertRecordSections } from './ConvertRecordSections';
import {
    FormField,
    LookupField,
    RhfCheckbox,
    RhfChipGroup,
    RhfEmailList,
    RhfSelect,
    RhfTextField,
    RhfPhoneField,
} from '@/components/forms';
import { LOOKUP_FIELD_SIZE } from '@/components/forms/fieldSizing';
import { RecordLookupModal } from '@/components/common/lookup';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { FormModeProvider } from '@/context/FormModeContext';
import { contactService, matchExistingContact } from '@/services';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { useRecordsByIds } from '@/hooks/queries/useListEngineQueries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import type { ContactLookupItem } from '@/services/recordLookup.service';
import type { Contact } from '@/types/contact.types';
import {
    COMMUNICATION_TYPES,
    CONTACT_DEPARTMENTS,
    CONTACT_DESIGNATIONS,
} from '@/types/contact.types';
import { CONVERT_FIELD_NAMES, type ConvertLeadFormValues } from '@/validations';
import { useDropdownOptionsGetter, useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { extraValuesFrom } from '@/utils/convertLeadFields';

type F = ConvertLeadFormValues;

const NO_CONTACTS: Contact[] = [];
const NO_IDS: string[] = [];

/** Everything an existing contact supplies (and that the lead's own values refill when the selection is cleared). */
const CONTACT_FIELDS = [
    'contactName',
    'contactMobile',
    'contactPhone3',
    'contactEmails',
    'designation',
    'department',
    'communicationType',
    'isPrimaryContact',
    'doNotCall',
    'contactDescription',
] as const satisfies readonly (keyof F)[];

const contactLabel = (c: Pick<Contact, 'name' | 'mobile'>) => `${c.name} (${c.mobile})`;

/**
 * "Create Contact OR Select Contact" section of the Convert Lead form. The fields follow the Contact form's
 * configuration (Form Builder). With an existing contact selected they show its details as saved, not editable:
 * conversion links that contact as it is.
 */
export function ConvertContactSection() {
    const getOptions = useDropdownOptionsGetter();
    const configs = useFormConfigs();
    const { setValue, control, formState } = useFormContext<F>();
    const mobile = useWatch({ control, name: 'contactMobile' });
    const existingContactId = useWatch({ control, name: 'existingContactId' });
    const [typed, setTyped] = useState('');
    const [pickerOpen, setPickerOpen] = useState(false);

    // Label → contact lookup for the "select existing" picker, from the server's suggestions for the typed text
    // (name, mobile, organization or email; CRM-153: no whole-table download). Contacts who left their job aren't
    // offered (the Contact Search popup's Left Job filter is locked to No).
    const suggestions = useLookupSuggestions('contact', typed, { match: 'any', pickable: true });
    const contactsByLabel = useMemo(
        () => new Map<string, ContactLookupItem>(suggestions.items.map((c) => [contactLabel(c), c] as const)),
        [suggestions.items]
    );
    // The selected contact's full record (POST /contacts/rows), for its name in the field and the alert.
    const selectedIds = useMemo(() => (existingContactId ? [existingContactId] : NO_IDS), [existingContactId]);
    const { byId: selectedById } = useRecordsByIds('contacts', selectedIds, { enabled: Boolean(existingContactId) });
    const selectedContact = existingContactId ? selectedById.get(existingContactId) : undefined;
    const locked = Boolean(existingContactId);
    // The label picked last: a full record that arrives after the user typed on is not applied.
    const pendingLabel = useRef('');

    const selectContact = (contact: Contact) => {
        const opts = { shouldDirty: true, shouldValidate: true } as const;
        setTyped(contactLabel(contact));
        setValue('existingContactId', contact.id, opts);
        setValue('contactName', contact.name, opts);
        setValue('contactMobile', contact.mobile, opts);
        setValue('contactPhone3', contact.phone3 ?? '', opts);
        setValue('contactEmails', contact.emailAddress, opts);
        setValue('designation', contact.designation ?? '', opts);
        setValue('department', contact.department ?? '', opts);
        setValue('communicationType', contact.communicationType ?? [], opts);
        setValue('isPrimaryContact', contact.isPrimaryContact, opts);
        setValue('doNotCall', contact.doNotCall, opts);
        setValue('contactDescription', contact.addDescription ?? '', opts);
        // The other fields an admin put on Convert Lead show the contact's own values.
        setValue('extraFields.contacts', extraValuesFrom(configs, 'contacts', contact as unknown as Record<string, unknown>), opts);
    };

    /** Selection cleared: back to creating a contact from the lead's details. */
    const releaseContact = () => {
        const defaults = (formState.defaultValues ?? {}) as Partial<F>;
        setValue('existingContactId', '');
        for (const field of CONTACT_FIELDS) setValue(field, defaults[field] as never, { shouldDirty: true });
        setValue('extraFields.contacts', defaults.extraFields?.contacts ?? {}, { shouldDirty: true });
    };

    /** Selects a contact by id with its full record (every field the form copies, custom fields included). */
    const selectById = (id: string, label: string, fallback?: Contact) => {
        pendingLabel.current = label;
        contactService
            .rows([id])
            .catch(() => [] as Contact[])
            .then(([contact]) => {
                if (pendingLabel.current !== label) return;
                const picked = contact ?? fallback;
                if (picked) selectContact(picked);
            });
    };

    const handleSelect = (label: string) => {
        setTyped(label);
        pendingLabel.current = '';
        const item = contactsByLabel.get(label);
        if (item) selectById(item.id, label);
        else if (existingContactId) releaseContact();
    };

    // The contact the API would link by mobile number when none is selected: contacts whose mobile contains the
    // number (one page, server-side), then the same exact digits-on-mobile rule as before.
    const settledMobile = useDebouncedValue((mobile ?? '').trim(), 300);
    const { data: mobileMatches = NO_CONTACTS } = useQuery({
        queryKey: [...queryKeys.contacts.lists(), 'convert-duplicate', settledMobile] as const,
        queryFn: async () =>
            (await contactService.query({ page: 1, limit: 20, criteria: { conditions: { mobile: { op: 'contains', value: settledMobile } } } })).data,
        enabled: !locked && /\d/.test(settledMobile),
        placeholderData: keepPreviousData,
    });
    const duplicate = useMemo(
        () => (!locked && mobile ? matchExistingContact(mobileMatches, mobile) : undefined),
        [mobileMatches, mobile, locked]
    );

    return (
        <>
            {/* Same picker as every other contact field: type-ahead plus the [ > ] Contact Search popup. */}
            <FormField label="Select Existing Contact" size={LOOKUP_FIELD_SIZE} fit={null} hint="Optional — leave blank to create new">
                <LookupField
                    value={selectedContact ? contactLabel(selectedContact) : typed}
                    onChange={handleSelect}
                    options={[...contactsByLabel.keys()]}
                    placeholder="Search existing contacts by name or mobile..."
                    onLookupClick={() => setPickerOpen(true)}
                    lookupTooltip="Select from Contacts"
                />
                <RecordLookupModal<'contact'>
                    kind="contact"
                    open={pickerOpen}
                    onClose={() => setPickerOpen(false)}
                    // The popup's row carries extra columns; link the contact record itself (fetched by id; falls
                    // back to the row if it can't be read).
                    onSelect={(record) => selectById(record.id, contactLabel(record), record)}
                    selectedValue={selectedContact?.name}
                />
            </FormField>

            {locked && (
                <Alert severity="info" sx={{ mb: 2 }}>
                    {selectedContact ? <>Existing contact “{selectedContact.name}” is selected</> : 'An existing contact is selected'}
                    {' '}and will be linked as it is, so its details can’t be edited here. Clear the selection above to create a new contact instead.
                </Alert>
            )}

            {/* The Contact form's own fields, sections, order and widths (see ConvertRecordSections). */}
            <FormConfigProvider module="contacts" fieldNames={CONVERT_FIELD_NAMES.contacts} borrowed>
                <FormModeProvider mode={locked ? 'view' : 'create'}>
                    <ConvertRecordSections
                        module="contacts"
                        fields={{
                            name: <RhfTextField<F> name="contactName" label="Name" required personName placeholder="e.g. Rajesh Kumar" />,
                            mobile: <RhfPhoneField<F> name="contactMobile" label="Mobile" required hint="Primary mobile" placeholder="e.g. 9876543210" />,
                            organizationName: (
                                <RhfTextField<F> name="organizationName" label="Organization Name" required disabled hint="Taken from the organization section below" />
                            ),
                            isPrimaryContact: <RhfCheckbox<F> name="isPrimaryContact" label="Is Primary Contact" alignWithInputs />,
                            phone3: <RhfPhoneField<F> name="contactPhone3" label="Phone 3" placeholder="Alternate direct number" />,
                            emailAddress: <RhfEmailList name="contactEmails" />,
                            designation: (
                                <RhfSelect<F> name="designation" label="Designation" options={getOptions('contact_designation', CONTACT_DESIGNATIONS)} placeholder="Select Designation" />
                            ),
                            department: (
                                <RhfSelect<F> name="department" label="Department" options={getOptions('contact_department', CONTACT_DEPARTMENTS)} placeholder="Select Department" />
                            ),
                            communicationType: (
                                <RhfChipGroup<F>
                                    name="communicationType"
                                    label="Communication Type"
                                    hint="Select preferred channels"
                                    options={getOptions('contact_communication_type', COMMUNICATION_TYPES)}
                                />
                            ),
                            doNotCall: <RhfCheckbox<F> name="doNotCall" label="Do Not Call (DND)" alignWithInputs />,
                            addDescription: (
                                <RhfTextField<F>
                                    name="contactDescription"
                                    label="Add Description"
                                    multiline
                                    placeholder="Enter additional contact details, background, notes, or special instructions..."
                                />
                            ),
                        }}
                    />
                </FormModeProvider>
            </FormConfigProvider>

            {duplicate && (
                <Alert
                    severity="warning"
                    sx={{ mt: 2 }}
                    action={
                        <Button color="inherit" size="small" onClick={() => selectContact(duplicate)} sx={{ fontWeight: 700 }}>
                            Use this contact
                        </Button>
                    }
                >
                    This Number Already Exists! Existing contact “
                    <Link
                        href={ROUTES.CONTACT_DETAIL(duplicate.id)}
                        target="_blank"
                        rel="noopener"
                        title="View contact (new tab)"
                        sx={{ fontWeight: 700, color: 'inherit', textDecorationColor: 'currentColor' }}
                    >
                        {duplicate.name}
                    </Link>
                    ” will be linked instead of creating a duplicate.
                </Alert>
            )}
        </>
    );
}
