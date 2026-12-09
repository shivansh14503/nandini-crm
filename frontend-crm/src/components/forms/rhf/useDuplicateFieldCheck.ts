'use client';

import React from 'react';
import { useFormState, useWatch, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { FIELD_CATALOG } from '@/lib/duplicates/catalog';
import type { DupModule } from '@/lib/duplicates/rules';
import type { DuplicateCheckResult, DuplicateMatch } from '@/types/duplicates.types';
import { ExistingRecordMatches } from '../ExistingRecordMatches';
import { DUPLICATE_ERROR } from '../FieldNotice';
import { duplicateMatchMessage } from '../duplicateMatchDisplay';
import { useDuplicateCheck } from '../useDuplicateCheck';

const CHECK_DEBOUNCE_MS = 300;
/** The note's header per catalog field label, e.g. "Mobile already in CRM" (GSTIN / PAN keep their own words). */
const TITLE_OVERRIDES: Record<string, string> = { gstNumber: 'GSTIN already in CRM', panNumber: 'PAN already in CRM' };
const UPPERCASE_KINDS = new Set(['gstin', 'pan']);

export interface UseDuplicateFieldCheckOptions {
    /** The duplicate rules module of the form (its FIELD_CATALOG). */
    module: DupModule;
    /**
     * The form's fields a duplicate rule can be on (FIELD_CATALOG keys, the same names as the form's fields). Scalar
     * fields get a note under the input; list fields (email rows) a note per address.
     */
    fields: readonly string[];
    /** The record being edited: its stored values are the "before", and it is never reported. */
    recordId?: string;
    /** Off in view mode: no API calls. */
    enabled?: boolean;
}

export interface DuplicateFieldCheck {
    /**
     * Scalar fields: every match as an `ExistingRecordMatches` note to show under the input (red with a Block, which
     * the field shows in place of its duplicate error, so the matched record can be opened).
     */
    notices: Partial<Record<string, React.ReactNode>>;
    /** List fields (emails): per lower-cased value, a note of every match (Block in red). */
    listNotices: Partial<Record<string, Record<string, React.ReactNode>>>;
    result: DuplicateCheckResult | null;
}

/**
 * Duplicate rules (DAT-01, CRM-357): the one as-you-type check every record form uses, over POST /api/duplicates/check.
 * It sends every listed field that is typed far enough, so **every** enabled rule of the module, the admin's own
 * included, shows on the form the same way:
 *
 * - **Block** on a scalar field sets an error of type `duplicate` on it (the form can't be saved; re-applied if
 *   validation clears it while the value is unchanged); the field shows the red note of the matched records with
 *   links in place of the error's sentence. On an email row it is a red note; the save refuses it.
 * - **Warn** and **Allow** are notes with links to the matched records; a Warn match makes the save ask "Save anyway?"
 *   (`useDuplicateConfirm`).
 *
 * The server's save check is the authority: this only shows early what it will say. On edit, a value equal to the one
 * the record was loaded with isn't checked (legacy shared values stay editable).
 */
export function useDuplicateFieldCheck<T extends FieldValues>(
    methods: UseFormReturn<T>,
    { module, fields, recordId, enabled = true }: UseDuplicateFieldCheckOptions
): DuplicateFieldCheck {
    const { control, setError, clearErrors } = methods;
    const catalog = FIELD_CATALOG[module];
    const names = fields as unknown as Path<T>[];
    const watched = useWatch({ control, name: names }) as unknown[];
    const { errors, defaultValues } = useFormState({ control, name: names });

    const values: Record<string, unknown> = {};
    const listFields = new Set<string>();
    fields.forEach((field, i) => {
        const raw = watched[i];
        if (Array.isArray(raw)) {
            listFields.add(field);
            values[field] = raw;
        } else if (typeof raw === 'string') {
            values[field] = UPPERCASE_KINDS.has(catalog[field]?.kind ?? '') ? raw.trim().toUpperCase() : raw;
        }
    });
    const { result, byField } = useDuplicateCheck({
        module,
        recordId,
        values,
        loaded: (defaultValues as Record<string, unknown> | undefined) ?? undefined,
        enabled,
        debounceMs: CHECK_DEBOUNCE_MS,
    });

    const scalarFields = fields.filter((field) => !listFields.has(field));
    const blockMessages = scalarFields.map((field) => {
        const block = (byField[field] ?? []).find((m) => m.action === 'block');
        return block ? duplicateMatchMessage(block) : '';
    });
    const fieldErrors = errors as Record<string, { type?: string; message?: string } | undefined>;

    React.useEffect(() => {
        scalarFields.forEach((field, i) => {
            const name = field as unknown as Path<T>;
            const message = blockMessages[i];
            const current = fieldErrors[field];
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

    const listKey = [...listFields].sort().join('|');
    const { notices, listNotices } = React.useMemo(() => {
        const scalar: Partial<Record<string, React.ReactNode>> = {};
        const lists: Partial<Record<string, Record<string, React.ReactNode>>> = {};
        for (const field of fields) {
            const matches = byField[field] ?? [];
            if (matches.length === 0) continue;
            const title = TITLE_OVERRIDES[field] ?? `${catalog[field]?.label ?? field} already in CRM`;
            if (listFields.has(field)) {
                const byValue: Record<string, DuplicateMatch[]> = {};
                for (const match of matches) (byValue[match.value.toLowerCase()] ??= []).push(match);
                lists[field] = Object.fromEntries(
                    Object.entries(byValue).map(([value, list]) => [value, React.createElement(ExistingRecordMatches, { key: value, matches: list, title })]),
                );
            } else {
                scalar[field] = React.createElement(ExistingRecordMatches, { matches, title });
            }
        }
        return { notices: scalar, listNotices: lists };
        // `fields` is a literal per caller and `listKey` stands for the list fields; the notes follow the answer.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [byField, listKey, module]);

    return { notices, listNotices, result };
}
