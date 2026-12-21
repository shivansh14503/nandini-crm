'use client';

import React from 'react';
import { useFormContext, type FieldPath, type FieldValues, type PathValue } from 'react-hook-form';
import { RhfLookup, usePickerAutofill } from './rhf';
import { FIELD_MAX_LENGTH } from '@/config/fieldLimits';

export interface ReferredByLookupProps<T extends FieldValues> {
    /** The field holding the referral's name (`referredBy`). */
    name: FieldPath<T>;
    /** The sibling field holding the referral's id (`referredById`). */
    idName: FieldPath<T>;
}

/**
 * Referred By of a lead, an opportunity, an organization or the Convert Lead form's opportunity: an Active referral of the Referrals
 * module, picked from the Referral Search popup (or typed until it matches one). The name is shown and stored as
 * `name`, the referral's id as `idName`; typing anything else drops the id, and the server then accepts only the
 * value the record already had (a Referred By typed before the Referrals module existed) or an active referral's name.
 * When it is shown and required is up to the form's Field Rules (Lead Source CA / Reference to start with).
 */
export function ReferredByLookup<T extends FieldValues>({ name, idName }: ReferredByLookupProps<T>) {
    const { setValue } = useFormContext<T>();
    // Editing the text away from the linked referral (or emptying it, e.g. a Field Rule hiding the field) unlinks it.
    usePickerAutofill<T>(null, { linkedIds: { [name]: idName } as Partial<Record<FieldPath<T>, FieldPath<T>>> });

    return (
        <RhfLookup<T, 'referral'>
            name={name}
            label="Referred By"
            lookupType="referral"
            hint="Active referral (Referrals module)"
            placeholder="Search or select referral..."
            nameCase={false}
            maxLength={FIELD_MAX_LENGTH.organizationName}
            onSelectRecord={(referral) => setValue(idName, referral.id as PathValue<T, FieldPath<T>>, { shouldDirty: true })}
        />
    );
}
