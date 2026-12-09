'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FormHelperText } from '@mui/material';
import { useController, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormField } from '../FormField';
import { LookupField } from '../LookupField';
import { LOOKUP_FIELD_SIZE, resolveFieldSize, type FieldSize } from '../fieldSizing';
import { RecordLookupModal, LOOKUP_DISPLAY_VALUE } from '@/components/common/lookup';
import { resolveLookupRecordValue } from '@/components/common/lookup/RecordLookupModal';
import { RecordLink } from '@/components/common/RecordLink';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { useFormMode } from '@/context/FormModeContext';
import type { RecordLinkTarget } from '@/types/formConfig.types';
import type { LookupRecordMap } from '@/types/lookup.types';
import { recordLinkValueOf, type RecordLinkValue } from '@/utils/formConfig';

/** How long typing must pause before typed text is matched to its record. */
const RESOLVE_TYPING_DELAY_MS = 250;

type TargetKind = RecordLinkTarget['lookup'];

export interface RhfRecordLinkFieldProps<T extends FieldValues> {
    name: FieldPath<T>;
    label: string;
    /** The module the field links to (the field's `validationRules.linkModule`). */
    target: RecordLinkTarget;
    required?: boolean;
    hint?: React.ReactNode;
    placeholder?: string;
    fieldSize?: FieldSize;
    /** The Form Builder's "Open linked record in new tab" switch: the read-only value opens the record in a new tab. */
    opensInNewTab?: boolean;
}

/**
 * A custom "Record link" field (Jira CRM-395): picks a record of `target` (suggestions while typing, or the picker
 * behind the `[ > ]` button) and stores it as `{ id, label }`. Only a picked record counts: text that names no record
 * is replaced by the picked record's name (or cleared) when the field loses focus. The read-only value links to the record's page.
 */
export function RhfRecordLinkField<T extends FieldValues>({
    name,
    label,
    target,
    required,
    hint,
    placeholder,
    fieldSize,
    opensInNewTab = false,
}: RhfRecordLinkFieldProps<T>) {
    const { mode } = useFormMode();
    const { field, fieldState } = useController<T>({ name });
    const picked = recordLinkValueOf(field.value);
    const kind: TargetKind = target.lookup;
    const [text, setText] = useState(picked?.label ?? '');
    const [modalOpen, setModalOpen] = useState(false);
    const [interacted, setInteracted] = useState(false);
    const queryClient = useQueryClient();
    const latestRef = useRef<string | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const size = resolveFieldSize(name, 'lookup', fieldSize ?? LOOKUP_FIELD_SIZE);

    // A value loaded or reset from outside (an existing record, Discard) shows its name.
    const pickedLabel = picked?.label ?? '';
    const [shownLabel, setShownLabel] = useState(pickedLabel);
    if (shownLabel !== pickedLabel) {
        setShownLabel(pickedLabel);
        setText(pickedLabel);
    }
    useEffect(
        () => () => {
            if (timerRef.current) clearTimeout(timerRef.current);
        },
        []
    );

    const suggestions = useLookupSuggestions(kind, text, { enabled: interacted && mode !== 'view', pickable: kind === 'contact' ? true : undefined });

    const pick = (record: { id: string } | undefined, name: string) => {
        const next: RecordLinkValue | null = record ? { id: record.id, label: name } : null;
        if (JSON.stringify(next) !== JSON.stringify(picked)) field.onChange(next);
    };

    const handleSelect = (record: LookupRecordMap[TargetKind]) => {
        if (timerRef.current) clearTimeout(timerRef.current);
        latestRef.current = null;
        const display = (LOOKUP_DISPLAY_VALUE[kind] as (r: LookupRecordMap[TargetKind]) => string)(record);
        setText(display);
        pick(record as { id: string }, display);
    };

    const handleChange = (next: string) => {
        setText(next);
        if (timerRef.current) clearTimeout(timerRef.current);
        if (!next.trim()) {
            latestRef.current = null;
            pick(undefined, '');
            return;
        }
        // A suggestion picked from the list resolves at once; typed text once typing pauses.
        const suggested = suggestions.findByName(next);
        if (suggested) {
            latestRef.current = null;
            pick(suggested as { id: string }, next);
            return;
        }
        latestRef.current = next;
        timerRef.current = setTimeout(() => {
            resolveLookupRecordValue(queryClient, kind, next)
                .then((match) => {
                    if (latestRef.current !== next) return;
                    latestRef.current = null;
                    // Text that names no record leaves the picked record as it is (shown again on blur).
                    if (match) pick(match as { id: string }, (LOOKUP_DISPLAY_VALUE[kind] as (r: unknown) => string)(match));
                })
                .catch(() => undefined);
        }, RESOLVE_TYPING_DELAY_MS);
    };

    // Leaving the field settles typed text: it becomes the record it names, else the picked record shows again.
    const handleBlur = (e: React.FocusEvent<HTMLSpanElement>) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        field.onBlur();
        if (timerRef.current) clearTimeout(timerRef.current);
        const typed = text;
        if (!typed.trim() || typed === pickedLabel) {
            latestRef.current = null;
            return;
        }
        latestRef.current = typed;
        resolveLookupRecordValue(queryClient, kind, typed)
            .then((match) => {
                if (latestRef.current !== typed) return;
                latestRef.current = null;
                if (match) pick(match as { id: string }, (LOOKUP_DISPLAY_VALUE[kind] as (r: unknown) => string)(match));
                else setText(pickedLabel);
            })
            .catch(() => setText(pickedLabel));
    };

    const href = picked ? (recordHref(target.module, picked.id) ?? undefined) : undefined;
    const viewValue =
        picked && href && opensInNewTab ? (
            <RecordLink href={href} newTab sx={{ fontWeight: 'inherit', fontSize: 'inherit' }}>
                {picked.label}
            </RecordLink>
        ) : (
            pickedLabel
        );

    return (
        <FormField name={name} label={label} required={required} hint={hint} size={size} fit={null} viewValue={viewValue}>
            {/* `display: contents` keeps the layout; focusing the field starts its server suggestions. */}
            <span style={{ display: 'contents' }} onFocus={!interacted ? () => setInteracted(true) : undefined} onBlur={handleBlur}>
                <LookupField
                    value={text}
                    onChange={handleChange}
                    uppercase={kind === 'organization'}
                    options={suggestions.names}
                    placeholder={placeholder ?? `Type or pick ${/^[aeiou]/i.test(target.label) ? 'an' : 'a'} ${target.label.toLowerCase()}...`}
                    required={required}
                    onLookupClick={() => setModalOpen(true)}
                    matchMode="none"
                    optionsLoading={suggestions.isFetching}
                />
            </span>
            {fieldState.error && (
                <FormHelperText error sx={{ mx: 1.75 }}>
                    {fieldState.error.message}
                </FormHelperText>
            )}
            <RecordLookupModal<TargetKind>
                kind={kind}
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                onSelect={handleSelect}
                selectedValue={pickedLabel}
            />
        </FormField>
    );
}
