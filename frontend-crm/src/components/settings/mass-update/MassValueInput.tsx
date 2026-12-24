'use client';

import React from 'react';
import { Autocomplete, MenuItem, TextField } from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useDropdownOptionLabel, useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import type { MassActionModule, MassFieldDto, MassFieldValue } from '@/types/massActions.types';
import { useBusinessToday } from '@/utils/userAvailability';

const NO_FALLBACK: readonly string[] = [];
const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/** Whether a picked value is complete enough to run (undefined / blank = nothing picked yet). */
export function isMassValueReady(field: MassFieldDto, value: MassFieldValue | undefined): boolean {
    if (value === undefined || value === null) return false;
    switch (field.fieldType) {
        case 'multiselect':
            return Array.isArray(value) && value.length > 0;
        case 'checkbox':
            // A required Yes / No can't be set to No (the server refuses it, as the form does).
            return typeof value === 'boolean' && (value || !field.isRequired);
        default:
            if (NUMBER_TYPES.has(field.fieldType)) return typeof value === 'number' && Number.isFinite(value);
            return typeof value === 'string' && value.trim() !== '';
    }
}

/** The value as the API takes it (text trimmed). */
export function massValueForApi(field: MassFieldDto, value: MassFieldValue): MassFieldValue {
    if (typeof value === 'string' && field.fieldType !== 'textarea') return value.trim();
    return value;
}

/** How the value reads in the confirm dialog (option labels, Yes / No). */
export function useMassValueText(field: MassFieldDto | null): (value: MassFieldValue) => string {
    const labelOf = useDropdownOptionLabel(field?.dropdownCategoryKey ?? '');
    return (value) => {
        if (value === null) return 'empty';
        if (typeof value === 'boolean') return value ? 'Yes' : 'No';
        if (Array.isArray(value)) return value.map((v) => labelOf(v)).join(', ');
        if (typeof value === 'string' && field?.dropdownCategoryKey) return labelOf(value);
        const text = String(value);
        return text.length > 80 ? `${text.slice(0, 80)}…` : text;
    };
}

export interface MassValueInputProps {
    /** Scopes a dropdown's options to the module's form (none: a module without a form, e.g. sub-opportunities). */
    module?: MassActionModule;
    field: MassFieldDto;
    value: MassFieldValue | undefined;
    onChange: (value: MassFieldValue | undefined) => void;
    disabled?: boolean;
    /** The input's label (default `New <field label>`; the list's Bulk update dialog uses the form's own label). */
    label?: string;
    /** Shown while empty (the Bulk update dialog: "Will be cleared"). */
    placeholder?: string;
}

/**
 * The control for the new value of "Set a field", by field type: dropdowns are MUI Autocompletes over the module's
 * active options (the option value is stored), Yes / No a Select, long text the shared LongTextInput (no limit).
 */
export function MassValueInput({ module, field, value, onChange, disabled, label: labelProp, placeholder }: MassValueInputProps) {
    const options = useDropdownOptions(field.dropdownCategoryKey ?? '', NO_FALLBACK, module);
    const labelOf = useDropdownOptionLabel(field.dropdownCategoryKey ?? '');
    const today = useBusinessToday();
    const label = labelProp ?? `New ${field.label}`;

    switch (field.fieldType) {
        case 'select':
            return (
                <Autocomplete
                    size="small"
                    options={options}
                    value={typeof value === 'string' ? value : null}
                    onChange={(_, v) => onChange(v ?? undefined)}
                    getOptionLabel={(v) => labelOf(v)}
                    disabled={disabled}
                    renderInput={(params) => <TextField {...params} label={label} placeholder={placeholder ?? 'Pick an option'} />}
                    sx={{ ...inputSx, width: '100%', maxWidth: 420 }}
                />
            );
        case 'multiselect':
            return (
                <Autocomplete
                    multiple
                    size="small"
                    options={options}
                    value={Array.isArray(value) ? value : []}
                    onChange={(_, v) => onChange(v.length ? v : undefined)}
                    getOptionLabel={(v) => labelOf(v)}
                    disableCloseOnSelect
                    disabled={disabled}
                    renderInput={(params) => <TextField {...params} label={label} placeholder={Array.isArray(value) && value.length ? '' : (placeholder ?? 'Pick options')} />}
                    sx={{ ...inputSx, width: '100%', maxWidth: 520 }}
                />
            );
        case 'checkbox':
            return (
                <TextField
                    select
                    size="small"
                    label={label}
                    value={typeof value === 'boolean' ? (value ? 'yes' : 'no') : ''}
                    slotProps={{ select: { clearTo: '' } }}
                    onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value === 'yes')}
                    disabled={disabled}
                    sx={{ ...inputSx, width: '100%', maxWidth: 220 }}
                >
                    <MenuItem value="yes">Yes</MenuItem>
                    <MenuItem value="no" disabled={field.isRequired}>
                        No
                    </MenuItem>
                </TextField>
            );
        case 'date':
            return (
                <TextField
                    type="date"
                    size="small"
                    label={label}
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => onChange(e.target.value || undefined)}
                    disabled={disabled}
                    // A custom date can't be set to a past day (the server refuses it, as the form does).
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: field.isCustom ? { min: today } : undefined }}
                    sx={{ ...inputSx, width: '100%', maxWidth: 220 }}
                />
            );
        case 'textarea':
            return (
                <LongTextInput
                    label={label}
                    inputLabel={label}
                    placeholder={placeholder}
                    value={typeof value === 'string' ? value : ''}
                    onChange={(v) => onChange(v === '' ? undefined : v)}
                    disabled={disabled}
                    crmFieldStyle={false}
                    sx={{ ...inputSx, width: '100%', maxWidth: 640 }}
                />
            );
        default:
            if (NUMBER_TYPES.has(field.fieldType)) {
                return (
                    <TextField
                        type="number"
                        size="small"
                        label={field.fieldType === 'percentage' ? `${label} (%)` : label}
                        placeholder={placeholder}
                        value={typeof value === 'number' ? String(value) : ''}
                        onChange={(e) => {
                            const n = e.target.value === '' ? NaN : Number(e.target.value);
                            onChange(Number.isFinite(n) ? n : undefined);
                        }}
                        disabled={disabled}
                        sx={{ ...inputSx, width: '100%', maxWidth: 260 }}
                    />
                );
            }
            return (
                <TextField
                    size="small"
                    label={label}
                    type={field.fieldType === 'email' ? 'email' : 'text'}
                    placeholder={placeholder}
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => {
                        const next = field.fieldType === 'uppercase' ? e.target.value.toUpperCase() : e.target.value;
                        onChange(next === '' ? undefined : next);
                    }}
                    disabled={disabled}
                    sx={{ ...inputSx, width: '100%', maxWidth: 420 }}
                />
            );
    }
}
