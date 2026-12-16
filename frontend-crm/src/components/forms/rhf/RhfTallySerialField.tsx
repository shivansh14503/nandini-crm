'use client';

import React, { useMemo } from 'react';
import type { FieldPath, FieldValues } from 'react-hook-form';
import { useOrganizationTallySerials } from '@/hooks/queries/useOrganizationTallySerials';
import { FIELD_MAX_LENGTH } from '@/config/fieldLimits';
import { serialSuggestionDetail } from '@/utils/tallySerial';
import { RhfSuggestField } from './RhfSuggestField';

/** The Tally Serial No field's checks (Form Builder › Validations, CRM-449), from `useFieldChecks(module, 'tallySerialNo')`. */
interface TallySerialRules {
    hint?: string;
    digitsOnly?: boolean;
    maxLength?: number;
}

export interface RhfTallySerialFieldProps<T extends FieldValues> {
    name: FieldPath<T>;
    /** The form's organization: its serials are offered (none: the serial is typed). */
    organizationId?: string | null;
    rules: TallySerialRules;
    /** Replaces the hint built from the rules (e.g. "Filled from the opportunity"). */
    hint?: React.ReactNode;
    label?: string;
}

/**
 * A record's Tally Serial No (contracts, development projects; CRM-569): like a line item's serial, every serial already
 * linked to the form's organization opens as a list when the field is focused and filters as you type; pick one, or
 * type a new serial, which is checked by the field's rules on save.
 */
export function RhfTallySerialField<T extends FieldValues>({ name, organizationId, rules, hint, label = 'Tally Serial No' }: RhfTallySerialFieldProps<T>) {
    const { serials, loading } = useOrganizationTallySerials(organizationId);
    const suggestions = useMemo(() => serials.map((s) => ({ value: s.serialNo, detail: serialSuggestionDetail(s) })), [serials]);
    const listHint = organizationId && serials.length ? 'Pick one of the organization’s serials or type a new one' : '';
    return (
        <RhfSuggestField<T>
            name={name}
            label={label}
            suggestions={suggestions}
            loading={loading && !serials.length}
            hint={hint ?? ([listHint, rules.hint].filter(Boolean).join('. ') || undefined)}
            placeholder={serials.length ? 'Pick or type a serial' : 'e.g. 765432109'}
            numericOnly={rules.digitsOnly}
            maxLength={rules.maxLength ?? FIELD_MAX_LENGTH.tallySerialNo}
            fieldSize="sm"
            showAllOnFocus
        />
    );
}
