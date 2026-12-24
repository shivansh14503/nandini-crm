'use client';

import React from 'react';
import { IconButton, InputAdornment, Select as MuiSelect, useFormControl, type SelectChangeEvent, type SelectProps as MuiSelectProps } from '@mui/material';
import { useDefaultProps } from '@mui/material/DefaultPropsProvider';
import CloseIcon from '@mui/icons-material/Close';

/** What the × sets. Omit it to let the options decide (see {@link Select}). */
interface ClearableProps {
    /**
     * The value the × puts back: `''` for a field that may be empty, or the option that means "nothing picked"
     * (All, None, Default). The × shows only while another value is picked.
     */
    clearTo?: unknown;
}

declare module '@mui/material/TextField' {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `slotProps.select.clearTo` of a `TextField select`
    interface TextFieldSelectSlotPropsOverrides extends ClearableProps {}
}

export type SelectProps<Value = unknown> = MuiSelectProps<Value> & ClearableProps;

interface OptionProps {
    value?: unknown;
    disabled?: boolean;
}

const isBlank = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

/** Same look and place as the clear button of an Autocomplete: shown on hover and focus, always on touch screens. */
const clearButtonSx = {
    p: '2px',
    visibility: 'hidden',
    '.MuiSelect-root.Mui-focused &': { visibility: 'visible' },
    '@media (pointer: fine)': { '.MuiSelect-root:hover &': { visibility: 'visible' } },
    '@media (pointer: coarse)': {
        visibility: 'visible',
        // A larger area to tap without a larger icon (the arrow beside it takes no taps of its own).
        '&::after': { content: '""', position: 'absolute', inset: '-6px' },
    },
} as const;

/**
 * The app's dropdown menu: MUI `Select` with a × inside that empties it (CRM-704). `TextField select` uses it too,
 * through the theme (`MuiTextField` `slots.select`), so import `Select` from here and never from `@mui/material`.
 *
 * What the × goes back to:
 * - `clearTo` when given (on a `TextField select`: `slotProps={{ select: { clearTo: … } }}`);
 * - no value at all for a multi-select;
 * - otherwise the menu's own empty option (`value=""`: "All", "None"…).
 *
 * A dropdown with none of these always holds a value (rows per page, a unit, a sort order) and has no ×. Delete or
 * Backspace does the same from the keyboard. See `.claude/rules/dropdown-clear.md`.
 */
export function Select<Value = unknown>(inProps: SelectProps<Value>) {
    // Locked fields disable their controls through the default props (LockedInputs).
    const props = useDefaultProps({ props: inProps, name: 'MuiSelect' }) as SelectProps<Value>;
    const { clearTo, ...selectProps } = props;
    const { value, children, multiple, native, input, onKeyDown, sx } = selectProps;
    // A `TextField select` hands these over on its input element.
    const inputProps = (input?.props ?? {}) as Partial<MuiSelectProps<Value>>;
    const formControl = useFormControl();
    const onChange = selectProps.onChange ?? inputProps.onChange;
    const endAdornment = selectProps.endAdornment ?? inputProps.endAdornment;

    const options = React.Children.toArray(children).filter((child): child is React.ReactElement<OptionProps> => React.isValidElement(child));
    const target = clearTo !== undefined ? clearTo : multiple ? [] : options.some((o) => o.props.value === '' && !o.props.disabled) ? '' : undefined;
    const locked = Boolean(selectProps.disabled ?? inputProps.disabled ?? formControl?.disabled) || Boolean(selectProps.readOnly ?? inputProps.readOnly);
    const clearable = !native && !locked && !endAdornment && Boolean(onChange) && target !== undefined && !isBlank(value) && value !== target;

    if (!clearable) return <MuiSelect<Value> {...selectProps} />;

    const clear = (native: Event) => {
        // The same event MUI's Select sends for a pick.
        const event = new (native.constructor as typeof Event)(native.type, native);
        Object.defineProperty(event, 'target', { writable: true, value: { value: target, name: selectProps.name ?? inputProps.name } });
        onChange?.(event as unknown as SelectChangeEvent<Value & string>, options.find((o) => o.props.value === target));
    };

    return (
        <MuiSelect<Value>
            {...selectProps}
            sx={[{ '&.MuiInputBase-adornedEnd': { pr: 0 } }, inputProps.sx, sx].flat() as SelectProps['sx']}
            onKeyDown={(event) => {
                (onKeyDown ?? inputProps.onKeyDown)?.(event);
                if (event.defaultPrevented || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
                event.preventDefault();
                clear(event.nativeEvent);
            }}
            endAdornment={
                <InputAdornment position="end">
                    <IconButton
                        size="small"
                        tabIndex={-1}
                        title="Clear"
                        aria-label="Clear"
                        // Keeps the focus where it is until the click, and a draggable or clickable row out of it.
                        onMouseDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                        }}
                        onClick={(event) => {
                            event.stopPropagation();
                            // The button goes with the value: hand the focus to the field first.
                            event.currentTarget.closest('.MuiSelect-root')?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
                            clear(event.nativeEvent);
                        }}
                        sx={clearButtonSx}
                    >
                        <CloseIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                </InputAdornment>
            }
        />
    );
}

// FormControl looks for this name to know its label must make room for the value.
Select.muiName = 'Select';
