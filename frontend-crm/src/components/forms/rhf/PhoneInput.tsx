'use client';

import React from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import type { SxProps, Theme } from '@mui/material';
import { RhfPhoneField } from './RhfPhoneField';

export interface PhoneInputProps {
    /** Field key, used for the input's name and Form Builder overrides. */
    name: string;
    label: string;
    /** E.164 value (`+919811234567`), '' when empty. */
    value: string;
    onChange: (value: string) => void;
    /** Validation message from the surrounding form or the server. */
    error?: string;
    required?: boolean;
    hint?: string;
    placeholder?: string;
    disabled?: boolean;
    defaultCountry?: string;
    sx?: SxProps<Theme>;
}

/**
 * The shared phone input (country picker + national number, India capped at 10 digits) for screens that don't use
 * react-hook-form: a one-field form around `RhfPhoneField`, so both behave the same. The value is E.164.
 */
export function PhoneInput({ name, label, value, onChange, error, required, hint, placeholder, disabled, defaultCountry, sx }: PhoneInputProps) {
    const form = useForm<Record<string, string>>({ defaultValues: { [name]: value } });
    const { setValue, getValues, setError, clearErrors } = form;

    // Follow a value set from outside (form reset, loaded record).
    React.useEffect(() => {
        if ((getValues(name) ?? '') !== value) setValue(name, value);
    }, [getValues, name, setValue, value]);

    // Show the surrounding form's message on the field.
    React.useEffect(() => {
        if (error) setError(name, { type: 'manual', message: error });
        else clearErrors(name);
    }, [clearErrors, error, name, setError]);

    return (
        <FormProvider {...form}>
            <RhfPhoneField
                name={name}
                label={label}
                required={required}
                hint={hint}
                placeholder={placeholder}
                disabled={disabled}
                defaultCountry={defaultCountry}
                sx={sx}
                onChange={(e) => onChange(String(e.target.value ?? ''))}
            />
        </FormProvider>
    );
}
