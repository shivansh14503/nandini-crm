'use client';

import React from 'react';
import type { FieldPath, FieldValues } from 'react-hook-form';
import { RhfLookup } from './rhf';
import { PARTNER_CUSTOMER_TYPE } from '@/config/constants';
import type { LookupCopy, LookupFilterValues } from '@/types/lookup.types';

/** The organization picker shows partner organizations only: its Customer Type filter is locked to Partner. */
const PARTNER_FILTERS: LookupFilterValues = { customerType: PARTNER_CUSTOMER_TYPE };

/** The picker reads as a partner company search (its Customer Type column is dropped: every row is a Partner). */
const PARTNER_COPY: LookupCopy = {
    title: 'Partner Company Search',
    subtitle: 'Select a partner company. Click a row to choose it.',
    emptyMessage: 'No partner companies found matching search criteria',
    recordLabel: { one: 'partner company', other: 'partner companies' },
    filters: { organizationName: { label: 'Partner Company Name', placeholder: 'Type partner company name...' } },
    columns: { organizationName: 'Partner Company', customerType: null },
};

export interface PartnerCompanyLookupProps<T extends FieldValues> {
    name: FieldPath<T>;
    /** Names never offered (the Organization form leaves out the organization being edited). */
    excludeValues?: string[];
}

/**
 * Partner Company of a lead, an opportunity or an organization (shown and required for Lead Source Partner by the form's Field Rules): an organization picked from the organization
 * picker, worded as a Partner Company Search and with Customer Type locked to Partner, as the Organization form's Partner Company field did. Typing suggests partner organizations only (RhfLookup asks the server with the locked Customer Type, names containing the text then similar legal names); the name is stored (uppercase).
 */
export function PartnerCompanyLookup<T extends FieldValues>({ name, excludeValues }: PartnerCompanyLookupProps<T>) {
    return (
        <RhfLookup<T, 'organization'>
            name={name}
            label="Partner Company"
            lookupType="organization"
            hint="Organization with Customer Type Partner"
            placeholder="Search or select partner company..."
            lockedLookupFilters={PARTNER_FILTERS}
            lookupCopy={PARTNER_COPY}
            excludeValues={excludeValues}
        />
    );
}
