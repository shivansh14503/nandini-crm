'use client';

import React, { useState } from 'react';
import { Autocomplete, Box, Chip, TextField, Typography } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { SuggestedAddress } from '@/types/customerEmail.types';
import { looksLikeEmail } from './customerEmailUi';

/**
 * To / Cc: addresses as chips. The record's addresses are offered; any other address can be typed and added with
 * Enter, a comma or a space. Text left in the box that is an address counts too (`pending`).
 */
export function AddressField({
    id,
    label,
    value,
    onChange,
    suggestions,
    error,
    disabled,
    pending,
    onPendingChange,
}: {
    id: string;
    label: string;
    value: string[];
    onChange: (value: string[]) => void;
    suggestions: SuggestedAddress[];
    error?: string | null;
    disabled?: boolean;
    pending: string;
    onPendingChange: (text: string) => void;
}) {
    const [typedError, setTypedError] = useState<string | null>(null);
    const byEmail = new Map(suggestions.map((s) => [s.email, s]));

    const commit = (raw: string[]) => {
        const next: string[] = [];
        const bad: string[] = [];
        for (const item of raw) {
            for (const part of item.split(/[\s,;]+/)) {
                const email = part.trim().toLowerCase();
                if (!email) continue;
                if (!looksLikeEmail(email)) bad.push(part.trim());
                else if (!next.includes(email)) next.push(email);
            }
        }
        setTypedError(bad.length ? `Not an email address: ${bad.join(', ')}` : null);
        onChange(next);
        return bad;
    };

    return (
        <Box sx={{ minWidth: 0 }}>
            <Autocomplete<string, true, false, true>
                id={id}
                multiple
                freeSolo
                size="small"
                disabled={disabled}
                options={suggestions.map((s) => s.email)}
                filterSelectedOptions
                value={value}
                inputValue={pending}
                onInputChange={(_e, text, reason) => {
                    if (reason === 'reset') return onPendingChange('');
                    if (/[\s,;]$/.test(text) && looksLikeEmail(text.slice(0, -1))) {
                        commit([...value, text.slice(0, -1)]);
                        return onPendingChange('');
                    }
                    onPendingChange(text);
                }}
                onChange={(_e, next) => {
                    commit(next);
                    onPendingChange('');
                }}
                onBlur={() => {
                    if (pending.trim() && looksLikeEmail(pending)) {
                        commit([...value, pending]);
                        onPendingChange('');
                    }
                }}
                renderOption={(props, option) => {
                    const { key, ...rest } = props as typeof props & { key: React.Key };
                    const s = byEmail.get(option);
                    return (
                        <li key={key} {...rest}>
                            <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{option}</Typography>
                                {s && (
                                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        {s.name}
                                        {s.primary ? ' · primary' : ''}
                                    </Typography>
                                )}
                            </Box>
                        </li>
                    );
                }}
                renderValue={(selected, getItemProps) =>
                    selected.map((option, index) => {
                        const { key, ...itemProps } = getItemProps({ index });
                        return <Chip key={key} size="small" label={option} {...itemProps} sx={{ maxWidth: '100%', fontSize: '0.78rem' }} />;
                    })
                }
                renderInput={(params) => (
                    <TextField
                        {...params}
                        placeholder={value.length ? '' : 'name@company.com'}
                        error={Boolean(error || typedError)}
                        helperText={typedError ?? error ?? undefined}
                        sx={inputSx}
                        slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': label } }}
                    />
                )}
            />
        </Box>
    );
}
