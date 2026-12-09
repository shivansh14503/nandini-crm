'use client';

import React, { useMemo, useState } from 'react';
import { Autocomplete, TextField } from '@mui/material';
import DataObjectRoundedIcon from '@mui/icons-material/DataObjectRounded';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { MergeCatalog } from '@/lib/merge-fields/mergeFields';

interface FieldOption {
    key: string;
    label: string;
    group: string;
}

/**
 * "Insert field": a searchable list of a module's merge fields, grouped (record, related records, Assigned User,
 * Sender, Company, System). Picking one hands `{{key}}` to `onInsert` and clears the box for the next pick.
 */
export function MergeFieldPicker({ catalog, loading, onInsert, disabled }: { catalog: MergeCatalog | undefined; loading?: boolean; onInsert: (tag: string) => void; disabled?: boolean }) {
    const [input, setInput] = useState('');
    const options = useMemo<FieldOption[]>(() => (catalog?.groups ?? []).flatMap((g) => g.fields.map((f) => ({ key: f.key, label: f.label, group: g.label }))), [catalog]);
    return (
        <Autocomplete<FieldOption, false, false, false>
            size="small"
            options={options}
            loading={loading}
            disabled={disabled}
            value={null}
            inputValue={input}
            onInputChange={(_e, value, reason) => setInput(reason === 'reset' ? '' : value)}
            groupBy={(o) => o.group}
            getOptionLabel={(o) => o.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            onChange={(_e, option) => {
                if (option) onInsert(`{{${option.key}}}`);
                setInput('');
            }}
            blurOnSelect
            sx={{ width: { xs: '100%', sm: 260 } }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    placeholder="Insert field"
                    sx={inputSx}
                    slotProps={{
                        ...params.slotProps,
                        htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Insert a merge field' },
                        input: { ...params.slotProps.input, startAdornment: <DataObjectRoundedIcon sx={{ fontSize: 17, color: 'var(--mui-palette-text-muted)', ml: 0.5 }} /> },
                    }}
                />
            )}
        />
    );
}

/**
 * Puts `tag` into `value` where the caret of `el` is (at the end when `el` is gone) and returns the new value and the
 * caret after the tag.
 */
export function insertAt(value: string, tag: string, el: HTMLInputElement | HTMLTextAreaElement | null): { value: string; caret: number } {
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? start;
    const next = value.slice(0, start) + tag + value.slice(end);
    return { value: next, caret: start + tag.length };
}
