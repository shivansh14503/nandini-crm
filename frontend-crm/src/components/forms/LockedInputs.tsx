'use client';

import React, { createContext, useContext, useMemo } from 'react';
import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DefaultPropsProvider from '@mui/material/DefaultPropsProvider';

/** MUI controls a locked field is made of; each starts disabled (an explicit `disabled` prop still wins). */
const LOCKED_COMPONENTS = [
    'MuiFormControl',
    'MuiTextField',
    'MuiInputBase',
    'MuiAutocomplete',
    'MuiSelect',
    'MuiButtonBase',
    'MuiButton',
    'MuiIconButton',
    'MuiCheckbox',
    'MuiRadio',
    'MuiSwitch',
    'MuiChip',
    'MuiToggleButton',
    'MuiFormControlLabel',
] as const;

/** True inside DisabledFields: controls that draw their own buttons (a lookup's search and clear) hide them. */
const FieldsLockedContext = createContext(false);

/** Whether this field is locked (inside DisabledFields / LockedInputs). */
export const useFieldsLocked = (): boolean => useContext(FieldsLockedContext);

/** Renders its fields as disabled inputs that keep their values. */
export function DisabledFields({ children }: { children: React.ReactNode }) {
    const theme = useTheme();
    const value = useMemo(() => {
        const components: Record<string, { defaultProps?: Record<string, unknown> }> = { ...(theme.components as Record<string, { defaultProps?: Record<string, unknown> }>) };
        for (const name of LOCKED_COMPONENTS) {
            components[name] = { ...components[name], defaultProps: { ...components[name]?.defaultProps, disabled: true } };
        }
        return components;
    }, [theme.components]);
    return (
        <FieldsLockedContext.Provider value>
            <DefaultPropsProvider value={value as React.ComponentProps<typeof DefaultPropsProvider>['value']}>{children}</DefaultPropsProvider>
        </FieldsLockedContext.Provider>
    );
}

/** Colour of a locked value: the same as LockedField's (e.g. Trade Name), never MUI's faded disabled text. */
export const LOCKED_VALUE_COLOR = 'var(--crm-slate-600)';

/** The lock icon (MUI LockOutlined), drawn by CSS at the end of a disabled locked input. */
const LOCK_ICON_MASK =
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2M9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9zm9 14H6V10h12zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2'/%3E%3C/svg%3E\")";

const DISABLED_ROOT = '& .MuiOutlinedInput-root.Mui-disabled';
/** A disabled root that gets the lock: not one that already shows something at its end (a time's AM / PM tag). An
 * autocomplete's end adornment is its arrow and clear button, which a locked one hides. */
const LOCK_ROOT = `${DISABLED_ROOT}:is(.MuiAutocomplete-inputRoot, :not(.MuiInputBase-adornedEnd))`;

/**
 * The locked look, shared by every locked input (Convert Lead's values taken from the lead, a picked contact's number
 * and email, a quotation's Product Category from the opportunity…) and matching LockedField (Trade Name): a soft fill,
 * a plain outline, the value at full strength (not MUI's faded disabled text), a lock at the end, and no dropdown
 * arrow, clear button, date picker or chip remove icon, since none of them can be used.
 */
export const lockedInputSx = {
    '& .MuiOutlinedInput-root:is(.Mui-disabled, :has(input[readonly]))': { backgroundColor: 'var(--mui-palette-background-subtle)' },
    '& .MuiOutlinedInput-root:is(.Mui-disabled, :has(input[readonly])) .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--mui-palette-border-main)' },
    [DISABLED_ROOT]: { color: LOCKED_VALUE_COLOR },
    [LOCK_ROOT]: {
        // Room for the lock (in place of an autocomplete's hidden arrow or a select's), as LockedField leaves it.
        paddingRight: '32px',
        '& .MuiInputBase-input': { paddingRight: 0, textOverflow: 'ellipsis' },
        '&::after': {
            content: '""',
            position: 'absolute',
            right: 10,
            top: '50%',
            width: 16,
            height: 16,
            transform: 'translateY(-50%)',
            backgroundColor: 'var(--mui-palette-text-muted)',
            mask: `${LOCK_ICON_MASK} center / contain no-repeat`,
            pointerEvents: 'none',
        },
    },
    [`${DISABLED_ROOT} .MuiInputBase-input.Mui-disabled`]: { color: LOCKED_VALUE_COLOR, WebkitTextFillColor: LOCKED_VALUE_COLOR },
    [`${DISABLED_ROOT} input::-webkit-calendar-picker-indicator`]: { display: 'none' },
    [`${DISABLED_ROOT} :is(.MuiAutocomplete-endAdornment, .MuiSelect-icon, .MuiChip-deleteIcon)`]: { display: 'none' },
    [`${DISABLED_ROOT} .MuiChip-root.Mui-disabled`]: { opacity: 1 },
} as const;

/**
 * Shows its fields locked (disabled, values kept, soft fill) while `locked`, e.g. a contact's number and email once
 * that contact is picked; editable again as soon as `locked` turns off. Takes no room of its own, so it can wrap a
 * field inside a form grid.
 */
export function LockedInputs({ locked, children }: { locked: boolean; children: React.ReactNode }) {
    if (!locked) return <>{children}</>;
    return (
        <Box sx={{ display: 'contents', ...lockedInputSx }}>
            <DisabledFields>{children}</DisabledFields>
        </Box>
    );
}
