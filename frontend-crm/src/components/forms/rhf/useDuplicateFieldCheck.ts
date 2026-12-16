'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { get, useFormState, useWatch, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { FIELD_CATALOG, type ValueType } from '@/lib/duplicates/catalog';
import type { DupModule } from '@/lib/duplicates/rules';
import { duplicateService } from '@/services/duplicate.service';
import type { DuplicateCheckResult, DuplicateMatch, DuplicateRuleField } from '@/types/duplicates.types';
import { ExistingRecordMatches } from '../ExistingRecordMatches';
import { DUPLICATE_ERROR } from '../FieldNotice';
import { duplicateMatchMessage } from '../duplicateMatchDisplay';
import { useDuplicateCheck } from '../useDuplicateCheck';

const CHECK_DEBOUNCE_MS = 300;
/** The note's header per catalog field label, e.g. "Mobile already in CRM" (GST Number / PAN keep their own words). */
const TITLE_OVERRIDES: Record<string, string> = { gstNumber: 'GST Number already in CRM', panNumber: 'PAN already in CRM' };
const UPPERCASE_KINDS = new Set(['gstNumber', 'pan']);
/** How long a form keeps the module's rule fields before asking again. */
const RULE_FIELDS_STALE_MS = 60_000;

/**
 * A "Same value" field's value as the check endpoint takes it (CRM-462): text, a number or date as text, a ticked box
 * as `true` (an unticked one is no value), a linked record as its id, a multi-select as one JSON list. Null: no value.
 */
export function ruleFieldText(valueType: ValueType, raw: unknown): string | null {
    if (raw === null || raw === undefined) return null;
    switch (valueType) {
        case 'options': {
            const list = (Array.isArray(raw) ? raw : String(raw).split(',')).map((o) => String(o ?? '').trim()).filter(Boolean);
            return list.length > 0 ? JSON.stringify([...new Set(list)].sort()) : null;
        }
        case 'record':
            if (typeof raw === 'object') return typeof (raw as { id?: unknown }).id === 'string' ? (raw as { id: string }).id.trim() || null : null;
            return String(raw).trim() || null;
        case 'yesNo':
            return raw === true || /^(true|yes|1|on)$/i.test(String(raw).trim()) ? 'true' : null;
        default:
            if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString();
            if (typeof raw === 'object') return null;
            return String(raw).trim() || null;
    }
}

/** A rule field's name on the form: a custom field lives under `customFields`. */
const formNameOf = (field: Pick<DuplicateRuleField, 'key' | 'custom'>) => (field.custom ? `customFields.${field.key}` : field.key);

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
     * Scalar fields, by form name (`customFields.<key>` for custom fields): every match as an `ExistingRecordMatches`
     * note to show under the input (red with a Block, which the field shows in place of its duplicate error, so the
     * matched record can be opened). Give them to `DuplicateNoticesProvider` so every field shows its own.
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
 * Besides the `fields` the form lists (the fixed catalog's), it checks every other field an enabled rule is on (any
 * form field may have a "Same value" rule, CRM-462; GET /api/duplicates/rule-fields), custom fields included.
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

    // The other fields the module's enabled rules are on ("Same value" rules, CRM-462).
    const ruleFieldsQuery = useQuery({
        queryKey: ['duplicates', 'rule-fields', module],
        queryFn: ({ signal }) => duplicateService.ruleFields(module, signal),
        enabled,
        staleTime: RULE_FIELDS_STALE_MS,
    });
    const valueDefs = React.useMemo(
        () => (ruleFieldsQuery.data ?? []).filter((f) => f.valueType && !fields.includes(f.key)),
        [ruleFieldsQuery.data, fields]
    );
    const keys = React.useMemo(() => [...fields, ...valueDefs.map((f) => f.key)], [fields, valueDefs]);
    const nameByKey = React.useMemo(() => new Map<string, string>([...fields.map((f) => [f, f] as const), ...valueDefs.map((f) => [f.key, formNameOf(f)] as const)]), [fields, valueDefs]);
    const defByKey = React.useMemo(() => new Map(valueDefs.map((f) => [f.key, f])), [valueDefs]);
    const names = keys.map((key) => nameByKey.get(key)!) as unknown as Path<T>[];
    const watched = useWatch({ control, name: names }) as unknown[];
    const { errors, defaultValues } = useFormState({ control, name: names });

    const values: Record<string, unknown> = {};
    const loaded: Record<string, unknown> = {};
    const listFields = new Set<string>();
    keys.forEach((key, i) => {
        const raw = watched[i];
        const def = defByKey.get(key);
        const before = get(defaultValues ?? {}, nameByKey.get(key)!);
        if (def?.valueType) {
            values[key] = ruleFieldText(def.valueType, raw);
            loaded[key] = ruleFieldText(def.valueType, before);
        } else if (Array.isArray(raw)) {
            listFields.add(key);
            values[key] = raw;
            loaded[key] = before;
        } else if (typeof raw === 'string') {
            values[key] = UPPERCASE_KINDS.has(catalog[key]?.kind ?? '') ? raw.trim().toUpperCase() : raw;
            loaded[key] = before;
        }
    });
    const valueFields = React.useMemo(() => new Set(defByKey.keys()), [defByKey]);
    const { result, byField } = useDuplicateCheck({
        module,
        recordId,
        values,
        valueFields,
        loaded,
        enabled,
        debounceMs: CHECK_DEBOUNCE_MS,
    });

    const scalarKeys = keys.filter((key) => !listFields.has(key));
    const blockMessages = scalarKeys.map((key) => {
        const block = (byField[key] ?? []).find((m) => m.action === 'block');
        return block ? duplicateMatchMessage(block) : '';
    });

    React.useEffect(() => {
        scalarKeys.forEach((key, i) => {
            const name = nameByKey.get(key)! as unknown as Path<T>;
            const message = blockMessages[i];
            const current = get(errors, name) as { type?: string; message?: string } | undefined;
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
        for (const key of keys) {
            const matches = byField[key] ?? [];
            if (matches.length === 0) continue;
            const title = TITLE_OVERRIDES[key] ?? `${catalog[key]?.label ?? defByKey.get(key)?.label ?? key} already in CRM`;
            if (listFields.has(key)) {
                const byValue: Record<string, DuplicateMatch[]> = {};
                for (const match of matches) (byValue[match.value.toLowerCase()] ??= []).push(match);
                lists[key] = Object.fromEntries(
                    Object.entries(byValue).map(([value, list]) => [value, React.createElement(ExistingRecordMatches, { key: value, matches: list, title })]),
                );
            } else {
                scalar[nameByKey.get(key)!] = React.createElement(ExistingRecordMatches, { matches, title });
            }
        }
        return { notices: scalar, listNotices: lists };
        // `listKey` stands for the list fields; the notes follow the answer and the fields checked.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [byField, listKey, module, keys, nameByKey, defByKey]);

    return { notices, listNotices, result };
}
