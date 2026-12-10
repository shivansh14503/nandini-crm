'use client';

import React from 'react';
import { useController, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormField } from '../FormField';
import { FormattedTextInput } from '../FormattedTextInput';
import { useFieldOverride } from '@/context/FormConfigContext';
import { resolveFieldSize } from '../fieldSizing';

export interface RhfFormattedTextFieldProps<T extends FieldValues> {
    name: FieldPath<T>;
    label: string;
    required?: boolean;
    hint?: React.ReactNode;
    placeholder?: string;
    disabled?: boolean;
}

/**
 * React Hook Form bound {@link FormattedTextInput}: long text that keeps bold, italic, underline and lists (Jira
 * CRM-383, the quotation's Payment Terms / Terms & Condition descriptions). Same shell, admin overrides and view
 * mode as `RhfTextField multiline`; view mode shows the formatting.
 */
export function RhfFormattedTextField<T extends FieldValues>({ name, label, required, hint, placeholder, disabled }: RhfFormattedTextFieldProps<T>) {
    const { field, fieldState } = useController<T>({ name });
    const override = useFieldOverride(name, { label, placeholder });
    const value = typeof field.value === 'string' ? field.value : field.value == null ? '' : String(field.value);
    return (
        <FormField name={name} label={label} required={required} hint={hint} size={resolveFieldSize(name, 'multiline')}>
            <FormattedTextInput
                value={value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                label={override?.label ?? label}
                placeholder={override ? override.placeholder : placeholder}
                disabled={disabled}
                error={fieldState.error?.message}
            />
        </FormField>
    );
}
