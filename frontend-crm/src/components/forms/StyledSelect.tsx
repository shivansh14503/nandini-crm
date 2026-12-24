import React from 'react';
import { FormControl, MenuItem, Typography, Box } from '@mui/material';
import { Select } from '@/components/common/Select';
import { fieldSx } from './FormField';
import { useFormMode } from '@/context/FormModeContext';
import { useCurrentFieldName, useFieldOverride } from '@/context/FormConfigContext';
import { ReadOnlyField } from './ReadOnlyField';
import { fieldSizeSx, type FieldSize } from './fieldSizing';
import { NO_OPTIONS_TEXT, emptyDropdownRowSx } from '@/components/common/EmptyDropdownMessage';

export interface StyledSelectProps {
    label?: string;
    placeholder?: string;
    value: string;
    onChange: (v: string) => void;
    options: string[];
    /** Display labels for values whose label differs from the stored value. */
    optionLabels?: Record<string, string>;
    /** Values listed but not pickable (e.g. a status only a workflow may set); shown last in the menu. */
    disabledOptions?: string[];
    required?: boolean;
    disabled?: boolean;
    /** Width cap for standalone use; omit inside a {@link FormField}, which sizes its children. */
    fieldSize?: FieldSize;
    /**
     * `options` are already the admin's list, narrowed by the form (e.g. the Customer Responses that fit the Sales
     * Stage): keep them instead of the field's whole configured list. Labels still come from the configuration.
     */
    keepOptions?: boolean;
    /** What the open menu says when there is nothing to pick, e.g. where options come from. Default "No options available". */
    emptyText?: string;
    /**
     * What the × inside puts back; it shows while another value is picked. Default `''` (empties the field). A field
     * that always holds a value passes that value (its "None" option, or the one the record had).
     */
    clearTo?: string;
}

/**
 * Shared dropdown. Inside a module form's FormConfigProvider it takes the admin-configured options of the
 * field it sits in (via the enclosing FormField's name). A saved value that is no longer offered (an option an
 * admin removed) is still listed, flagged "Removed", so historical records keep showing and saving it.
 */
export function StyledSelect({
    label,
    placeholder: basePlaceholder,
    value,
    onChange,
    options: baseOptions,
    optionLabels: baseOptionLabels,
    disabledOptions,
    required,
    disabled,
    fieldSize,
    keepOptions = false,
    emptyText,
    clearTo = '',
}: StyledSelectProps) {
    const { mode } = useFormMode();
    const fieldName = useCurrentFieldName();
    // The prompt the select shows when empty (also what the form builder offers as the field's placeholder).
    const codedPlaceholder = basePlaceholder || (label ? `Select ${label.replace(/\s*\*$/, '')}` : 'Select an option');
    const override = useFieldOverride(fieldName, { label: label ?? '', options: baseOptions, placeholder: codedPlaceholder });
    const options = keepOptions ? baseOptions : (override?.options ?? baseOptions);
    const optionLabels = override?.optionLabels ?? baseOptionLabels;
    const placeholder = override ? override.placeholder : codedPlaceholder;
    const display = (v: string) => optionLabels?.[v] ?? v;

    if (mode === 'view') {
        return <ReadOnlyField label={label ?? ''} value={value ? display(value) : value} hideWhenEmpty />;
    }

    const isRemovedValue = Boolean(value) && !options.includes(value);
    const listed = isRemovedValue ? [...options, value] : options;
    const isOptionDisabled = (o: string) => Boolean(disabledOptions?.includes(o));
    const menuOptions = disabledOptions?.length
        ? [...listed.filter((o) => !isOptionDisabled(o)), ...listed.filter(isOptionDisabled)]
        : listed;

    // An admin-cleared placeholder stays empty (no "Select …" fallback).
    const placeholderText = placeholder ?? '';

    return (
        <FormControl
            fullWidth
            size="small"
            sx={fieldSize ? { ...fieldSx, ...fieldSizeSx(fieldSize) } : fieldSx}
            required={required}
            disabled={disabled}
        >
            <Select
                inputProps={{ 'aria-label': label?.replace(/\s*\*$/, '') || placeholder }}
                displayEmpty
                disabled={disabled}
                value={value}
                clearTo={clearTo}
                onChange={(e) => onChange(e.target.value)}
                renderValue={(selected) => {
                    if (!selected) {
                        return (
                            <Typography component="span" sx={{ color: 'var(--crm-gray-400)', fontSize: '0.85rem' }}>
                                {placeholderText}
                            </Typography>
                        );
                    }
                    return (
                        <Typography component="span" sx={{ color: 'var(--mui-palette-text-primary)', fontSize: '0.85rem' }}>
                            {display(selected)}
                        </Typography>
                    );
                }}
                sx={{ fontSize: '0.85rem' }}
            >
                {/* Hidden while there are options; with none it is the menu's one muted, non-selectable row. */}
                <MenuItem
                    value=""
                    disabled
                    sx={
                        menuOptions.length
                            ? { display: 'none' }
                            : {
                                  ...emptyDropdownRowSx,
                                  minHeight: 0,
                                  maxWidth: '24rem',
                                  '&.Mui-disabled': { opacity: 1 },
                                  // The empty value matches this row; it must not look picked or focused.
                                  '&&&': { backgroundColor: 'transparent' },
                              }
                    }
                >
                    {emptyText || NO_OPTIONS_TEXT}
                </MenuItem>
                {menuOptions.map((o) => {
                    const removed = isRemovedValue && o === value;
                    return (
                        <MenuItem key={o} value={o} disabled={isOptionDisabled(o)} sx={{ fontSize: '0.85rem' }}>
                            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
                                <span>{display(o)}</span>
                                {removed && (
                                    <Box
                                        component="span"
                                        sx={{
                                            ml: 'auto',
                                            fontSize: '0.64rem',
                                            fontWeight: 700,
                                            letterSpacing: '0.04em',
                                            textTransform: 'uppercase',
                                            color: 'var(--crm-amber-700)',
                                            backgroundColor: 'var(--crm-amber-100)',
                                            border: '1px solid var(--mui-palette-warning-softBorder)',
                                            borderRadius: '4px',
                                            px: 0.6,
                                            py: 0.1,
                                        }}
                                    >
                                        Removed
                                    </Box>
                                )}
                            </Box>
                        </MenuItem>
                    );
                })}
            </Select>
        </FormControl>
    );
}
