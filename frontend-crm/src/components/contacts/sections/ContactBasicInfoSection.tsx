'use client';

import React from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { FormGrid, RhfTextField, RhfPhoneField, RhfLookup, RhfCheckbox, RhfSelect, usePickerAutofill } from '@/components/forms';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import type { ContactFormData } from '@/types/contact.types';

/**
 * Basic contact identity & organization association, plus primary-contact and left-job status.
 * Must be rendered inside a `FormProvider<ContactFormData>`.
 * `notices`: per field (Name, Mobile, Office Phone), the duplicate rules' note (`useDuplicateFieldCheck` in the form).
 */
export function ContactBasicInfoSection({ notices = {} }: { notices?: Partial<Record<string, React.ReactNode>> } = {}) {
    const { setValue, control } = useFormContext<ContactFormData>();
    // Server suggestions for the typed name, same / similar legal names included (CRM-153: no whole-table download).
    const organizationName = useWatch({ control, name: 'organizationName' }) ?? '';
    const { names: organizationNames } = useLookupSuggestions('organization', organizationName, { similar: true });
    // Typing another organization name (or clearing it) unlinks the picked organization, so the API doesn't keep the
    // old one's name in place of the new one (an organization id wins over the typed name).
    usePickerAutofill<ContactFormData>(null, { linkedIds: { organizationName: 'organizationId' } });

    return (
        <FormGrid columns={3}>
            <RhfTextField<ContactFormData> name="name" label="Name" required personName placeholder="e.g. Rajesh Kumar" notice={notices.name} />
            <RhfPhoneField<ContactFormData> name="mobile" label="Mobile" required hint="Primary mobile" placeholder="e.g. 9876543210" notice={notices.mobile} />
            <RhfPhoneField<ContactFormData> name="officePhone" label="Office Phone" placeholder="e.g. 0112345678" notice={notices.officePhone} />
            {/* Every field is a plain cell (as on the lead form), so the form builder's order and Width apply to all. */}
            <RhfLookup<ContactFormData>
                name="organizationName"
                label="Organization Name"
                required
                hint="Parent company / account"
                options={organizationNames}
                placeholder="Search or select organization..."
                lookupType="organization"
                onSelectRecord={(org) => setValue('organizationId', org.id, { shouldDirty: true })}
            />
            <RhfSelect<ContactFormData> name="leftJob" alwaysSet label="Left Job" options={['No', 'Yes']} placeholder="Select" />
            <RhfCheckbox<ContactFormData> name="isPrimaryContact" label="Is Primary Contact" alignWithInputs />
        </FormGrid>
    );
}
