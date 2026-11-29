'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';
import type { FieldValues, KeepStateOptions, Path, UseFormReturn } from 'react-hook-form';

/**
 * `reset` options for a record that refreshed under an open form: the fields the user changed keep their values (and
 * the form stays dirty, with its errors and touched state); every other field takes the fresh value, and the fresh
 * record becomes the form's defaults.
 */
export const KEEP_USER_EDITS: KeepStateOptions = {
    keepDirtyValues: true,
    keepDirty: true,
    keepErrors: true,
    keepTouched: true,
    keepIsSubmitted: true,
    keepSubmitCount: true,
};

/**
 * `values` for a `KEEP_USER_EDITS` reset, with every list the user has changed (line items) kept whole. RHF keeps dirty
 * values per leaf (`lineItems.2.rate`), so a refresh would otherwise mix the user's lines with the record's: a removed
 * line coming back, or one line's edit landing on a list the record reordered. Use it for forms whose lists are written
 * with `setValue` (not registered fields, which RHF already keeps whole).
 */
export function keepEditedLists<V extends FieldValues>(values: V, form: Pick<UseFormReturn<V>, 'getValues' | 'getFieldState'>): V {
    const current = form.getValues();
    let next: V | undefined;
    for (const key of Object.keys(current)) {
        if (!Array.isArray(current[key]) || !form.getFieldState(key as Path<V>).isDirty) continue;
        next ??= { ...values };
        (next as Record<string, unknown>)[key] = current[key];
    }
    return next ?? values;
}

/** The parts of a record's `useQuery` result (`useLead(id, { placeholderFromList: true })`…) the form reads. */
export interface RecordFormQuery<T> {
    data: T | null | undefined;
    isPlaceholderData: boolean;
    isError: boolean;
    refetch: () => unknown;
}

export interface RecordFormApplyInfo {
    /**
     * The same record refreshed (or its list row was replaced by the record itself): reset with `KEEP_USER_EDITS`.
     * False for the first values of a record id: a plain reset.
     */
    keepEdits: boolean;
    /** The record itself, not a list row standing in for it. */
    complete: boolean;
}

export interface RecordFormLoad {
    /** Nothing to show yet: the form shows skeleton fields. */
    loading: boolean;
    /**
     * The record itself has loaded (not only its list row): Save is allowed and line items can be shown. Always true
     * without a record id (a new record).
     */
    complete: boolean;
    /** The record's load failed and only its list row (or nothing) is on hand. */
    failed: boolean;
    /** Asks for the record again. */
    retry: () => void;
}

/**
 * Feeds an edit / view form from the record's query (the one its page and drawer share, CRM-157): the list row while
 * the record loads (the form draws at once), then the record, then any background refresh. `apply` puts the values
 * on the form and runs before the browser paints: a plain reset for the first values of a record id; for later ones
 * (`keepEdits`) a reset with `KEEP_USER_EDITS`, so a refresh never wipes what the user has typed.
 *
 * ```ts
 * const leadQuery = useLead(leadId, { placeholderFromList: true });
 * const load = useRecordFormSync(leadId, leadQuery, (found, { keepEdits }) => reset(toValues(found), keepEdits ? KEEP_USER_EDITS : undefined));
 * <CommonFormLayout loading={load.loading} saveDisabled={mode === 'edit' && !load.complete} … />
 * ```
 */
export function useRecordFormSync<T>(
    id: string | undefined,
    query: RecordFormQuery<T>,
    apply: (record: T, info: RecordFormApplyInfo) => void
): RecordFormLoad {
    const { data, isPlaceholderData, isError, refetch } = query;
    const applyRef = useRef(apply);
    useLayoutEffect(() => {
        applyRef.current = apply;
    });
    // The record id and value last put on the form. Structural sharing keeps the value's identity when a refetch
    // returns the same record, so an unchanged refresh doesn't reset anything.
    const applied = useRef<{ id: string; data: T } | null>(null);
    useLayoutEffect(() => {
        if (!id || data == null) return;
        const last = applied.current;
        if (last?.id === id && last.data === data) return;
        applied.current = { id, data };
        applyRef.current(data, { keepEdits: last?.id === id, complete: !isPlaceholderData });
    }, [id, data, isPlaceholderData]);

    const retry = useCallback(() => void refetch(), [refetch]);
    const complete = !id || (data != null && !isPlaceholderData);
    return {
        loading: Boolean(id) && data === undefined && !isError,
        complete,
        failed: Boolean(id) && isError && !complete,
        retry,
    };
}

/**
 * `CommonFormLayout` props that keep Save off on an edit form until the record itself has loaded, so a save never
 * sends values built from a list row (lean rows leave line items out). Combine with the form's own reasons.
 */
export function recordSaveGate(mode: 'create' | 'edit' | 'view', load: RecordFormLoad): { saveDisabled: boolean; saveDisabledTooltip?: string } {
    if (mode !== 'edit' || load.complete) return { saveDisabled: false };
    return {
        saveDisabled: true,
        saveDisabledTooltip: load.failed ? "Couldn't load this record. Try again or reload the page to save." : 'Loading the latest version of this record…',
    };
}
