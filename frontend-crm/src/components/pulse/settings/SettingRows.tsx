'use client';

import type { ReactNode } from 'react';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { inputSx, panelHeaderSx, surfaceSx } from '@/components/settings/form-customization/builderUi';

/** A card of settings: its name, then rows. */
export function SettingCard({ title, children }: { title: string; children: ReactNode }) {
    return (
        <Box component="section" aria-label={title} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={panelHeaderSx}>
                <Typography component="h2" sx={{ ...sectionTitleCaseSx, fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    {title}
                </Typography>
            </Box>
            {children}
        </Box>
    );
}

/** One setting: what it is, a few words on it, and its control at the right end. */
export function SettingRow({ label, hint, children }: { label: string; hint?: ReactNode; children?: ReactNode }) {
    return (
        <Box
            sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '8px 16px',
                minHeight: 56,
                boxSizing: 'border-box',
                px: 2,
                py: 1.125,
                '& + &': { borderTop: '1px solid var(--mui-palette-border-light)' },
            }}
        >
            <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{label}</Typography>
                {hint && <Typography sx={{ mt: 0.125, fontSize: '0.79rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{hint}</Typography>}
            </Box>
            {children}
        </Box>
    );
}

const OFF = 'off';

/** A few fixed choices; with `offLabel` one of them is none (null). */
export function ChoiceField<T extends number | null>({
    label,
    value,
    choices,
    text,
    offLabel,
    onChange,
}: {
    label: string;
    value: T;
    choices: readonly number[];
    text: (choice: number) => string;
    offLabel?: string;
    onChange: (value: T) => void;
}) {
    return (
        <TextField
            select
            size="small"
            value={value ?? OFF}
            onChange={(event) => onChange((event.target.value === OFF ? null : Number(event.target.value)) as T)}
            slotProps={{ select: { clearTo: offLabel ? OFF : undefined }, htmlInput: { 'aria-label': label } }}
            sx={{ ...inputSx, width: FIELD_WIDTH }}
        >
            {choices.map((choice) => (
                <MenuItem key={choice} value={choice}>
                    {text(choice)}
                </MenuItem>
            ))}
            {offLabel && <MenuItem value={OFF}>{offLabel}</MenuItem>}
        </TextField>
    );
}

/** The controls of one card line up. */
export const FIELD_WIDTH = 176;
