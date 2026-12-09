'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, CircularProgress, FormHelperText, TextField, Typography } from '@mui/material';
import { useController, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormField, fieldSx } from '../FormField';
import { LOOKUP_FIELD_SIZE, resolveFieldSize, type FieldSize } from '../fieldSizing';
import { RecordLink } from '@/components/common/RecordLink';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { useFormMode } from '@/context/FormModeContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { recordLookupService, type RecordTargetItem } from '@/services/recordLookup.service';
import type { RecordLinkTarget } from '@/types/formConfig.types';
import { recordLinkValueOf, type RecordLinkValue } from '@/utils/formConfig';

const SEARCH_DELAY_MS = 250;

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
 * A custom "Record link" field (Jira CRM-395 / CRM-397): picks a record of `target`, any module with a record page,
 * from `GET /api/lookups/record-targets` (records the user may view, searched by number or name) and stores it as
 * `{ id, label }`. A typed name is never saved: the record is always picked. The read-only value links to its page.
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
    const [open, setOpen] = useState(false);
    const [input, setInput] = useState('');
    const search = useDebouncedValue(input.trim(), SEARCH_DELAY_MS);
    const size = resolveFieldSize(name, 'lookup', fieldSize ?? LOOKUP_FIELD_SIZE);

    const { data: options = [], isFetching } = useQuery<RecordTargetItem[]>({
        queryKey: ['record-targets', target.module, search],
        queryFn: ({ signal }) => recordLookupService.recordTargets({ module: target.module, search: search || undefined, limit: 20 }, signal),
        enabled: open && mode !== 'view',
        staleTime: 30_000,
    });

    // The picked record as an option, so the input shows its name while the list is closed.
    const pickedId = picked?.id;
    const pickedLabel = picked?.label ?? '';
    const value = useMemo<RecordTargetItem | null>(
        () => (pickedId ? { id: pickedId, code: '', label: pickedLabel, detail: '' } : null),
        [pickedId, pickedLabel]
    );

    if (mode === 'view') {
        const href = pickedId ? (recordHref(target.module, pickedId) ?? undefined) : undefined;
        const viewValue =
            href && opensInNewTab ? (
                <RecordLink href={href} newTab sx={{ fontWeight: 'inherit', fontSize: 'inherit' }}>
                    {pickedLabel}
                </RecordLink>
            ) : (
                pickedLabel
            );
        return (
            <FormField name={name} label={label} viewValue={viewValue}>
                {null}
            </FormField>
        );
    }

    const pick = (record: RecordTargetItem | null) => {
        const next: RecordLinkValue | null = record ? { id: record.id, label: record.label } : null;
        field.onChange(next);
    };
    const article = /^[aeiou]/i.test(target.label) ? 'an' : 'a';

    return (
        <FormField name={name} label={label} required={required} hint={hint} size={size} fit={null}>
            <Autocomplete<RecordTargetItem, false, false, false>
                size="small"
                open={open}
                onOpen={() => setOpen(true)}
                onClose={() => {
                    setOpen(false);
                    setInput('');
                }}
                value={value}
                options={options}
                loading={isFetching}
                filterOptions={(x) => x}
                getOptionLabel={(o) => o.label}
                getOptionKey={(o) => o.id}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                inputValue={open ? input : pickedLabel}
                onInputChange={(_, next, reason) => {
                    if (reason === 'input') setInput(next);
                    if (reason === 'clear') setInput('');
                }}
                onChange={(_, record) => {
                    pick(record);
                    setInput('');
                }}
                onBlur={field.onBlur}
                noOptionsText={search ? 'No matching records' : `No ${target.moduleLabel.toLowerCase()} to link`}
                renderOption={(props, option) => {
                    const { key, ...rest } = props as typeof props & { key: React.Key };
                    return (
                        <Box component="li" key={key} {...rest} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start !important', gap: 0.1 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, minWidth: 0, maxWidth: '100%' }}>
                                {option.code && (
                                    <Typography component="span" sx={{ fontSize: '0.7rem', fontWeight: 700, fontFamily: 'monospace', color: 'var(--mui-palette-text-secondary)', flexShrink: 0 }}>
                                        {option.code}
                                    </Typography>
                                )}
                                <Typography component="span" noWrap sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                                    {option.label}
                                </Typography>
                            </Box>
                            {option.detail && (
                                <Typography noWrap sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', maxWidth: '100%' }}>
                                    {option.detail}
                                </Typography>
                            )}
                        </Box>
                    );
                }}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        name={name}
                        inputRef={field.ref}
                        placeholder={placeholder ?? `Search ${article} ${target.label.toLowerCase()} by name or number...`}
                        error={Boolean(fieldState.error)}
                        sx={fieldSx}
                        slotProps={{
                            ...params.slotProps,
                            input: {
                                ...params.slotProps.input,
                                endAdornment: (
                                    <>
                                        {isFetching && open ? <CircularProgress size={16} /> : null}
                                        {params.slotProps.input.endAdornment}
                                    </>
                                ),
                            },
                        }}
                    />
                )}
            />
            {fieldState.error && (
                <FormHelperText error sx={{ mx: 1.75 }}>
                    {fieldState.error.message}
                </FormHelperText>
            )}
        </FormField>
    );
}
