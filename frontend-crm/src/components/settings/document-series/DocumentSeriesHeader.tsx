'use client';

import React from 'react';
import { Box, Button, Tooltip, Typography } from '@mui/material';
import { primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';

/**
 * The Document Series page header (title, what the open tab does, and its Cancel / Save changes). Each tab saves on its
 * own, so each tab renders it with its own description and buttons.
 */
export function DocumentSeriesHeader({
    icon,
    description,
    dirty,
    saving,
    blockedReason,
    onCancel,
    onSave,
}: {
    icon: React.ReactNode;
    description: React.ReactNode;
    dirty: boolean;
    saving: boolean;
    /** Why Save is off although there are changes (fields to fix), or null. */
    blockedReason: string | null;
    onCancel: () => void;
    onSave: () => void;
}) {
    return (
        <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
            <Box
                sx={{
                    width: 40,
                    height: 40,
                    borderRadius: '10px',
                    backgroundColor: 'var(--mui-palette-primary-soft)',
                    border: '1px solid var(--mui-palette-primary-softBorder)',
                    color: 'var(--crm-text-blue-600)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                }}
            >
                {icon}
            </Box>
            <Box sx={{ flex: 1, minWidth: { xs: 0, sm: 220 }, flexBasis: { xs: 'calc(100% - 56px)', sm: 'auto' } }}>
                <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                    Document Series
                </Typography>
                <Typography component="div" sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, overflowWrap: 'anywhere' }}>
                    {description}
                </Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" sx={secondaryButtonSx} disabled={!dirty || saving} onClick={onCancel}>
                    Cancel
                </Button>
                <Tooltip title={dirty && blockedReason ? blockedReason : ''}>
                    <span>
                        <Button variant="contained" sx={primaryButtonSx} disabled={!dirty || Boolean(blockedReason) || saving} onClick={onSave}>
                            {saving ? 'Saving…' : 'Save changes'}
                        </Button>
                    </span>
                </Tooltip>
            </Box>
        </Box>
    );
}
