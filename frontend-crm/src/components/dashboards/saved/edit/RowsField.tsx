'use client';

import { useEffect, useId, useState } from 'react';
import { TextField } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { MAX_LIST_ROWS } from '@/types/dashboard.types';
import { Field } from './fields';

/** Between the digits of a number the board isn't asked for the first one alone. */
const PAUSE_MS = 500;

const textOf = (rows: number | null) => (rows === null ? '' : String(rows));

export interface RowsFieldProps {
    /** Null = as many as the list takes by itself, which can depend on what stands beside it. */
    value: number | null;
    /** A number is typed that isn't handed on yet. */
    onTyping: (on: boolean) => void;
    onChange: (rows: number | null) => void;
}

/** How many rows a list shows. */
export function RowsField({ value, onTyping, onChange }: RowsFieldProps) {
    const id = useId();
    const [text, setText] = useState(textOf(value));
    const rows = text === '' ? null : Number(text);
    const fits = rows === null || (Number.isInteger(rows) && rows >= 1 && rows <= MAX_LIST_ROWS);
    const waits = fits && rows !== value;
    useEffect(() => {
        if (!waits) return;
        const timer = setTimeout(() => onChange(rows), PAUSE_MS);
        return () => clearTimeout(timer);
    }, [waits, rows, onChange]);
    useEffect(() => {
        onTyping(waits);
        return () => onTyping(false);
    }, [waits, onTyping]);
    return (
        <Field label="Rows" id={id}>
            <TextField
                id={id}
                type="number"
                size="small"
                value={text}
                placeholder="Auto"
                error={!fits}
                helperText={fits ? undefined : `1 to ${MAX_LIST_ROWS}`}
                onChange={(event) => setText(event.target.value)}
                // It counts before Save is pressed, and what doesn't fit goes back to what did.
                onBlur={() => (fits ? waits && onChange(rows) : setText(textOf(value)))}
                slotProps={{ htmlInput: { min: 1, max: MAX_LIST_ROWS, step: 1, inputMode: 'numeric' } }}
                sx={{ ...inputSx, width: 120 }}
            />
        </Field>
    );
}
