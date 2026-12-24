'use client';

import React from 'react';
import { Box, MenuItem, Typography } from '@mui/material';
import { Select } from '@/components/common/Select';
import type { ImportDuplicateMode } from '@/services/import.service';

const OPTIONS: { value: ImportDuplicateMode; label: string }[] = [
    { value: 'skip', label: 'Skip the row' },
    { value: 'create', label: 'Create it anyway (audited)' },
];

const LABEL_ID = 'import-duplicate-mode-label';
const HELP_ID = 'import-duplicate-mode-help';

/**
 * The import's answer to the duplicate rules set to Warn (Admin › Data › Duplicate Rules, DAT-01): skip a row that
 * looks like an existing record (listed with its matches after the import) or create it anyway, the matches recorded
 * in the audit log. A row that hits a Block rule always fails.
 */
export function ImportDuplicateModeSelect({ value, onChange, embedded = false }: { value: ImportDuplicateMode; onChange: (mode: ImportDuplicateMode) => void; embedded?: boolean }) {
    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: { xs: 'column', sm: 'row' },
                alignItems: { xs: 'stretch', sm: 'center' },
                gap: { xs: 0.75, sm: 2 },
                // Inside the import's mode panel (DAT-04) it drops its own band.
                ...(embedded
                    ? {}
                    : {
                          px: 2,
                          py: 1.25,
                          mb: 2,
                          border: '1px solid var(--mui-palette-border-main)',
                          borderRadius: '10px',
                          backgroundColor: 'var(--mui-palette-background-subtle)',
                      }),
            }}
        >
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography id={LABEL_ID} sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                    If a row looks like an existing record
                </Typography>
                <Typography id={HELP_ID} sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                    Checked against the duplicate rules set to Warn. A row that matches a Block rule is never imported.
                </Typography>
            </Box>
            <Select
                size="small"
                value={value}
                onChange={(e) => onChange(e.target.value as ImportDuplicateMode)}
                // labelId names the combobox and its listbox (inputProps would only reach the hidden native input).
                labelId={LABEL_ID}
                SelectDisplayProps={{ 'aria-describedby': HELP_ID }}
                sx={{
                    width: { xs: '100%', sm: 260 },
                    maxWidth: '100%',
                    flexShrink: 0,
                    fontSize: '0.82rem',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                }}
            >
                {OPTIONS.map((option) => (
                    <MenuItem key={option.value} value={option.value} sx={{ fontSize: '0.82rem' }}>
                        {option.label}
                    </MenuItem>
                ))}
            </Select>
        </Box>
    );
}
