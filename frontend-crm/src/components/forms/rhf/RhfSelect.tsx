'use client';

import React from 'react';
import { type SxProps, type Theme } from '@mui/material';
import { get, useController, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormField, useFieldAutoSize } from '../FormField';
import { StyledSelect } from '../StyledSelect';
import { useFieldOverride } from '@/context/FormConfigContext';
import { longestOptionChars, resolveFieldSize, resolveOptionsFieldSize, type FieldContentFit, type FieldSize } from '../fieldSizing';
import { FieldErrorOrNote } from '../DuplicateNotices';

const SELECT_PROMPT = 'Select';
/** Dropdown arrow and clear (×) button plus their gaps. */
const SELECT_BUTTONS_PX = 62;

export interface RhfSelectProps<T extends FieldValues> {
    name: FieldPath<T>;
    label: string;
    options: string[];
    /** Display labels for values whose label differs from the stored value. */
    optionLabels?: Record<string, string>;
    /** Values listed but not pickable; shown last in the menu. */
    disabledOptions?: string[];
    required?: boolean;
    hint?: React.ReactNode;
    placeholder?: string;
    disabled?: boolean;
    /** Width token; defaults to the width of the longest option (`xs` for Yes/No … capped at `md`). */
    fieldSize?: FieldSize;
    sx?: SxProps<Theme>;
    /** Called after the user picks an option, with the new value and the one it replaced. */
    onValueChange?: (next: string, previous: string) => void;
    /** `options` are the admin's list already narrowed by the form: don't swap in the field's whole list (StyledSelect). */
    keepOptions?: boolean;
    /** What the open menu says when there is nothing to pick (StyledSelect). */
    emptyText?: string;
    /**
     * The field always holds a value (a status, a Yes / No with a default; the API fills a blank one with its default).
     * Its × undoes the pick instead of emptying it: back to the value the form opened with.
     */
    alwaysSet?: boolean;
}

/** React Hook Form bound dropdown built on the shared {@link StyledSelect}. */
export function RhfSelect<T extends FieldValues>({
    name,
    label,
    options,
    optionLabels,
    disabledOptions,
    required,
    hint,
    placeholder,
    disabled,
    fieldSize,
    sx,
    onValueChange,
    keepOptions = false,
    emptyText,
    alwaysSet = false,
}: RhfSelectProps<T>) {
    const { field, fieldState, formState } = useController<T>({ name });
    const size = resolveFieldSize(name, 'select', fieldSize ?? resolveOptionsFieldSize(options));
    // Auto width fits the longest option the dropdown actually shows (admin-managed list when configured).
    const override = useFieldOverride(name, { label, options, placeholder });
    const fit: FieldContentFit = {
        chars: Math.max(SELECT_PROMPT.length, longestOptionChars(keepOptions ? options : (override?.options ?? options), override?.optionLabels ?? optionLabels)),
        chromePx: SELECT_BUTTONS_PX,
    };
    // A long "Select <label>" prompt would be cut off in a fitted / xs control; a bare "Select" stays readable.
    const narrow = useFieldAutoSize(name) || size === 'xs';

    return (
        <FormField name={name} label={label} required={required} hint={hint} size={size} fit={fit} sx={sx}>
            <StyledSelect
                value={(field.value as string) ?? ''}
                onChange={(next: string) => {
                    const previous = (field.value as string) ?? '';
                    field.onChange(next);
                    onValueChange?.(next, previous);
                }}
                options={options}
                optionLabels={optionLabels}
                keepOptions={keepOptions}
                emptyText={emptyText}
                clearTo={alwaysSet ? ((get(formState.defaultValues, name) as string | undefined) ?? '') : undefined}
                disabledOptions={disabledOptions}
                placeholder={placeholder && !(narrow && placeholder.length > fit.chars) ? placeholder : narrow ? SELECT_PROMPT : undefined}
                disabled={disabled}
            />
            <FieldErrorOrNote name={name} error={fieldState.error} sx={{ mx: 1.75 }} />
        </FormField>
    );
}
