'use client';

import { useState } from 'react';
import { Autocomplete, TextField } from '@mui/material';
import { keyedOption } from '@/components/common/keyedOption';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { ReportFieldOption } from '@/types/report.types';

export interface AddFieldProps {
    /** What it adds to, for screen readers. */
    label: string;
    options: readonly ReportFieldOption[];
    onAdd: (key: string) => void;
}

/** Fields of one part of the form stay under one heading, also those the catalogue lists first and last. */
function byGroup(options: readonly ReportFieldOption[]): ReportFieldOption[] {
    const groups = [...new Set(options.map(({ group }) => group))];
    return [...options].sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
}

/** Adds one field after the other: it empties itself after each, and the cursor stays in it. */
export function AddField({ label, options, onAdd }: AddFieldProps) {
    const [text, setText] = useState('');
    return (
        <Autocomplete
            size="small"
            options={byGroup(options)}
            value={null}
            inputValue={text}
            onInputChange={(_event, next, reason) => setText(reason === 'input' ? next : '')}
            onChange={(_event, option) => {
                if (!option) return;
                // A name that was typed in full is no change of the text: nothing else would empty it.
                setText('');
                onAdd(option.key);
            }}
            groupBy={({ group }) => group}
            getOptionLabel={(option) => option.label}
            renderOption={(props, option) => keyedOption({ ...props, style: { fontSize: '0.8125rem' } }, option.key, option.label)}
            renderInput={(params) => <TextField {...params} placeholder="Add a column…" sx={inputSx} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': label } }} />}
            sx={{ minWidth: 0 }}
        />
    );
}
