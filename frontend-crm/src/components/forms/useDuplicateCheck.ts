'use client';

import React from 'react';
import { FIELD_CATALOG, type ValueKind } from '@/lib/duplicates/catalog';
import type { DupModule } from '@/lib/duplicates/rules';
import { duplicateService } from '@/services/duplicate.service';
import type { DuplicateCheckResult, DuplicateMatch } from '@/types/duplicates.types';
import { gstNumberProblem, PAN_REGEX } from '@/validations/common';

/**
 * Duplicate rules (DAT-01): the forms' as-you-type check. Matching runs only on the server
 * (POST /api/duplicates/check); this hook decides which values are complete enough to ask about, debounces, and
 * groups the answer by field. It never blocks a save: the save's own 409 does (see `useDuplicateConfirm`).
 */

export interface UseDuplicateCheckOptions {
    module: DupModule;
    /** The record being edited: the server compares with its stored values (rules that run only on a change). */
    recordId?: string;
    /**
     * Field → value: a string, a list of strings, or email rows (`{ email }`). Only fields in the module's rule
     * catalog, and the "Same value" fields in `valueFields`, are sent.
     */
    values: Record<string, unknown>;
    /** Other form fields a rule is on ("Same value", CRM-462), by key; their values come as text already. */
    valueFields?: ReadonlySet<string>;
    /** Field → the value the record was loaded with: on edit, an unchanged value isn't checked. */
    loaded?: Record<string, unknown>;
    /** Records never reported (e.g. a lead's own conversion records). */
    excludeRecords?: { module: DupModule; id: string }[];
    /** Off in view mode: no API calls. */
    enabled?: boolean;
    /** Default 350 ms. */
    debounceMs?: number;
}

export interface DuplicateCheckState {
    result: DuplicateCheckResult | null;
    /** The matches of each field (the saved record's field), in the server's order (blocks first). */
    byField: Record<string, DuplicateMatch[]>;
    /** A request for the current values is pending. */
    checking: boolean;
}

const DEFAULT_DEBOUNCE_MS = 350;
const MIN_PHONE_DIGITS = 7;
const MIN_NAME_LENGTH = 2;
const NO_MATCHES: Record<string, DuplicateMatch[]> = {};

/** The strings in a field value: a string, a list of strings, or email rows (`{ email }`). */
function texts(raw: unknown): string[] {
    if (typeof raw === 'string') return [raw.trim()].filter(Boolean);
    if (!Array.isArray(raw)) return [];
    return raw
        .map((item) => (typeof item === 'string' ? item : item && typeof item === 'object' && 'email' in item ? String((item as { email?: unknown }).email ?? '') : ''))
        .map((v) => v.trim())
        .filter(Boolean);
}

/** Whether a value is typed far enough to be worth checking (the thresholds the forms always used). */
export function isCompleteValue(kind: ValueKind, value: string): boolean {
    switch (kind) {
        case 'phone':
            return value.replace(/\D/g, '').length >= MIN_PHONE_DIGITS;
        case 'email':
            return value.includes('@');
        case 'gstNumber':
            return gstNumberProblem(value.replace(/\s/g, '').toUpperCase()) === null;
        case 'pan':
            return PAN_REGEX.test(value.replace(/\s/g, '').toUpperCase());
        case 'value':
            return value.length > 0;
        default:
            return value.length >= MIN_NAME_LENGTH;
    }
}

/** Comparable form of a value, for "unchanged since load" (case and spaces don't count). */
const comparable = (kind: ValueKind, value: string) =>
    kind === 'phone' ? value.replace(/\D/g, '') : kind === 'gstNumber' || kind === 'pan' ? value.replace(/\s/g, '').toUpperCase() : value.toLowerCase();

/** Values per list the check endpoint takes (POST /api/duplicates/check; the server's MAX_EMAILS_PER_RECORD). */
const MAX_LIST_VALUES = 20;

/** The values worth sending: complete, in the catalog and (on edit) changed since load. */
function valuesToCheck(
    module: DupModule,
    values: Record<string, unknown>,
    loaded: Record<string, unknown> | undefined,
    recordId: string | undefined,
    valueFields: ReadonlySet<string> | undefined,
) {
    const out: Record<string, string | string[]> = {};
    const catalog = FIELD_CATALOG[module];
    for (const [field, raw] of Object.entries(values)) {
        const kind: ValueKind | undefined = catalog[field]?.kind ?? (valueFields?.has(field) ? 'value' : undefined);
        if (!kind) continue;
        const before = recordId && loaded ? new Set(texts(loaded[field]).map((v) => comparable(kind, v))) : undefined;
        // At most as many values as the server takes per list (a record's email limit), so one long list can't turn the
        // whole request, mobile included, into a 400.
        const list = [...new Set(texts(raw))].filter((v) => isCompleteValue(kind, v) && !before?.has(comparable(kind, v))).slice(0, MAX_LIST_VALUES);
        if (list.length === 0) continue;
        out[field] = Array.isArray(raw) ? list.sort() : list[0];
    }
    return out;
}

/** Groups matches by the saved record's field. */
export function matchesByField(matches: readonly DuplicateMatch[]): Record<string, DuplicateMatch[]> {
    const out: Record<string, DuplicateMatch[]> = {};
    for (const match of matches) (out[match.field] ??= []).push(match);
    return out;
}

/**
 * Debounced POST /api/duplicates/check for a form's match fields (an `AbortController` per call). Values go out only
 * once complete: a phone number from 7 digits, an email with `@`, a full GST Number / PAN, a name from 2 characters. Only
 * answers for the current values are reported, so stale matches vanish as soon as the user edits. Offline or a
 * refused check shows nothing: the save still checks.
 */
export function useDuplicateCheck({
    module,
    recordId,
    values,
    valueFields,
    loaded,
    excludeRecords,
    enabled = true,
    debounceMs = DEFAULT_DEBOUNCE_MS,
}: UseDuplicateCheckOptions): DuplicateCheckState {
    const toCheck = valuesToCheck(module, values, loaded, recordId, valueFields);
    const body = Object.keys(toCheck).length > 0 ? { module, recordId, values: toCheck, excludeRecords: excludeRecords?.length ? excludeRecords : undefined } : null;
    const key = body ? JSON.stringify(body) : '';
    const active = enabled && Boolean(body);

    const [answer, setAnswer] = React.useState<{ key: string; result: DuplicateCheckResult | null }>({ key: '', result: null });

    React.useEffect(() => {
        if (!active) return;
        const controller = new AbortController();
        const request = JSON.parse(key) as Parameters<typeof duplicateService.check>[0];
        const timer = setTimeout(async () => {
            try {
                const result = await duplicateService.check(request, controller.signal);
                if (!controller.signal.aborted) setAnswer({ key, result });
            } catch {
                // Offline / timeout / no permission: it's only a heads-up, so show nothing.
                if (!controller.signal.aborted) setAnswer({ key, result: null });
            }
        }, debounceMs);
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [active, key, debounceMs]);

    const current = active && answer.key === key ? answer.result : null;
    const byField = React.useMemo(() => (current ? matchesByField(current.matches) : NO_MATCHES), [current]);
    return { result: current, byField, checking: active && answer.key !== key };
}
