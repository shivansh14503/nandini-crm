'use client';

import React from 'react';
import { useFormState, useWatch, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import type { DupModule } from '@/lib/duplicates/rules';
import type { TaxIdField, TaxIdOwner } from '@/services/taxId.service';
import type { DuplicateCheckResult } from '@/types/duplicates.types';
import { ExistingRecordMatches } from '../ExistingRecordMatches';
import { duplicateMatchMessage } from '../duplicateMatchDisplay';
import { useDuplicateCheck } from '../useDuplicateCheck';

const DUPLICATE_ERROR = 'duplicate';
const CHECK_DEBOUNCE_MS = 300;
const OWNER_MODULE: Record<TaxIdOwner, DupModule> = { organization: 'organizations', partnerCompany: 'partnerCompanies', lead: 'leads' };
const NOTICE_TITLE: Record<TaxIdField, string> = { gstNumber: 'GSTIN already in CRM', panNumber: 'PAN already in CRM' };

export interface UseTaxIdDuplicateCheckOptions {
    owner: TaxIdOwner;
    /** The record being edited: its stored GSTIN / PAN is the "before" value, and it is never reported. */
    excludeId?: string;
    /** Which of the two identifiers the form has (leads have no PAN). */
    fields?: TaxIdField[];
    /** Off in view mode. */
    enabled?: boolean;
}

export interface TaxIdDuplicateCheck {
    /** Warn / Allow matches per field, as an `ExistingRecordMatches` note to show under the input. */
    notices: Partial<Record<TaxIdField, React.ReactNode>>;
    result: DuplicateCheckResult | null;
}

/**
 * Checks a GSTIN / PAN against the duplicate rules (DAT-01) as soon as it is completely typed (it matches the full
 * format), over POST /api/duplicates/check. A **block** match sets an error of type `duplicate` on the field (the form
 * then can't be saved; re-applied if validation clears it while the value is unchanged). Warn and Allow matches come
 * back as `notices` the form shows under the input: the save asks to confirm a warn match. A value equal to the one
 * the record was loaded with isn't checked (legacy shared values stay editable).
 */
export function useTaxIdDuplicateCheck<T extends FieldValues>(
    methods: UseFormReturn<T>,
    { owner, excludeId, fields = ['gstNumber', 'panNumber'], enabled = true }: UseTaxIdDuplicateCheckOptions
): TaxIdDuplicateCheck {
    const { control, setError, clearErrors } = methods;
    const names = fields as unknown as Path<T>[];
    const watched = useWatch({ control, name: names }) as unknown[];
    const { errors, defaultValues } = useFormState({ control, name: names });

    const values = Object.fromEntries(fields.map((field, i) => [field, typeof watched[i] === 'string' ? (watched[i] as string).trim().toUpperCase() : '']));
    const loaded = (defaultValues as Record<string, unknown> | undefined) ?? undefined;
    const { result, byField } = useDuplicateCheck({
        module: OWNER_MODULE[owner],
        recordId: excludeId,
        values,
        loaded,
        enabled,
        debounceMs: CHECK_DEBOUNCE_MS,
    });

    const blockMessages = fields.map((field) => {
        const block = (byField[field] ?? []).find((m) => m.action === 'block');
        return block ? duplicateMatchMessage(block) : '';
    });
    const errorTypes = fields.map((field) => (errors as Record<string, { type?: string; message?: string } | undefined>)[field]);

    React.useEffect(() => {
        fields.forEach((field, i) => {
            const name = field as unknown as Path<T>;
            const message = blockMessages[i];
            const current = errorTypes[i];
            if (message) {
                // Don't hide a format / required error behind ours; otherwise (re-)apply it.
                if (!current || (current.type === DUPLICATE_ERROR && current.message !== message)) {
                    setError(name, { type: DUPLICATE_ERROR, message });
                }
            } else if (current?.type === DUPLICATE_ERROR) {
                clearErrors(name);
            }
        });
    });

    const notices = React.useMemo(() => {
        const out: Partial<Record<TaxIdField, React.ReactNode>> = {};
        for (const field of fields) {
            const soft = (byField[field] ?? []).filter((m) => m.action !== 'block');
            if (soft.length > 0) out[field] = React.createElement(ExistingRecordMatches, { matches: soft, title: NOTICE_TITLE[field] });
        }
        return out;
        // `fields` is a literal per caller; the notes follow the answer.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [byField]);

    return { notices, result };
}
