'use client';

import React, { useMemo } from 'react';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import type { FormConfigsPayload } from '@/types/formConfig.types';
import { CONTRACT_RENEWAL_SETTING, DEFAULT_RENEWAL_DAYS_BEFORE, MAX_RENEWAL_DAYS_BEFORE, renewalDaysBeforeOf } from '@/utils/contractRenewal';
import { errorMessage, inputSx, panelHeaderSx, surfaceSx } from './builderUi';
import { useConfigDraftActions } from './useConfigDraft';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** Day counts offered: every day up to 60, then coarser steps up to a year. */
const DAY_STEPS = [...Array.from({ length: 60 }, (_, i) => i + 1), 75, 90, 120, 150, 180, 270, MAX_RENEWAL_DAYS_BEFORE];

const selectSx = { ...inputSx, minWidth: 180, '& .MuiSelect-select': { py: '6px', fontSize: '0.8rem' } } as const;

const daysLabel = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export interface RenewalRulesPanelProps {
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

/**
 * Form Builder › Contracts › Renewal Rules (CRM-463): how many days before the Contract End Date the Renewal Reminder
 * falls. Users can't change a contract's reminder; it is worked out on every save. Edits go into the page's draft
 * and are saved with "Save changes".
 */
export function RenewalRulesPanel({ configs, canEdit, notify }: RenewalRulesPanelProps) {
    const draft = useConfigDraftActions();
    const days = renewalDaysBeforeOf(configs);
    const steps = useMemo(() => (DAY_STEPS.includes(days) ? DAY_STEPS : [...DAY_STEPS, days].sort((a, b) => a - b)), [days]);

    const setDays = (daysBefore: number) => {
        try {
            draft.setModuleSetting('contracts', CONTRACT_RENEWAL_SETTING, { daysBefore }, `Renewal Rules: reminder ${daysLabel(daysBefore)} before the End Date`);
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.5 }}>
                <InfoOutlinedIcon sx={{ fontSize: 18, mt: 0.15, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    A contract&apos;s <strong>Renewal Reminder Date</strong> is worked out by the CRM and can&apos;t be changed on the form. Its Contract
                    Manager is reminded at 11:00 on that day. A change here applies to new contracts, and to a saved contract only when its End Date changes.
                </Typography>
            </Box>

            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <Box sx={panelHeaderSx}>
                    <Typography sx={{ ...sectionTitleCaseSx, fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Renewal reminder</Typography>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Days before the Contract End Date. Default {daysLabel(DEFAULT_RENEWAL_DAYS_BEFORE)}.
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>Remind the Contract Manager</Typography>
                    <TextField
                        select
                        size="small"
                        value={String(days)}
                        disabled={!canEdit}
                        onChange={(e) => setDays(Number(e.target.value))}
                        sx={selectSx}
                        slotProps={{ htmlInput: { 'aria-label': 'Days before the End Date' }, select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: 320 } } } } } }}
                    >
                        {steps.map((n) => (
                            <MenuItem key={n} value={String(n)} sx={{ fontSize: '0.8rem' }}>
                                {daysLabel(n)}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>before the Contract End Date</Typography>
                </Box>
            </Box>
        </Box>
    );
}
