'use client';

import { useState } from 'react';
import { Alert, Box, Button, InputAdornment, Skeleton, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { errorMessage, inputSx, LabeledSwitch, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { RECORD_PICKER_SETTINGS_KEY } from '@/hooks/queries/useRecordPickerSettings';
import { findCrmUser } from '@/services/masterData.store';
import { RECORD_PICKER_LIMIT, RECORD_PICKERS_SETTING_KEY, type RecordPickerSettings } from '@/types/recordPickers.types';
import { fmtInstant } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const rowSx = { display: 'flex', alignItems: 'flex-start', flexWrap: { xs: 'wrap', sm: 'nowrap' }, gap: 2, px: { xs: 1.5, sm: 2 }, py: 1.5 } as const;

/**
 * Admin › Customization › Record Pickers (Jira CRM-496): what a form's record picker (Select Organization, Contact,
 * Opportunity, Product Catalog, Referral) shows. Recently viewed saves at once; Records shown with Save.
 */
export function RecordPickersView() {
    useMasterData();
    const queryClient = useQueryClient();
    const { query, save } = useAdminSetting<RecordPickerSettings>(RECORD_PICKERS_SETTING_KEY);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
    const [limitText, setLimitText] = useState<string | null>(null);
    const setting = query.data;
    const current = setting?.value;

    const limit = limitText ?? (current ? String(current.resultLimit) : '');
    const n = Number(limit);
    const limitIssue =
        limitText !== null && (!/^\d+$/.test(limit.trim()) || n < RECORD_PICKER_LIMIT.min || n > RECORD_PICKER_LIMIT.max)
            ? `Enter a whole number from ${RECORD_PICKER_LIMIT.min} to ${RECORD_PICKER_LIMIT.max}.`
            : null;
    const limitChanged = Boolean(current) && limitText !== null && !limitIssue && n !== current?.resultLimit;

    const store = async (value: RecordPickerSettings, done: string) => {
        setBanner(null);
        try {
            await save.mutateAsync(value);
            await queryClient.invalidateQueries({ queryKey: RECORD_PICKER_SETTINGS_KEY });
            setBanner({ severity: 'success', text: done });
            return true;
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
            return false;
        }
    };

    const onToggleRecent = (on: boolean) => {
        if (!current) return;
        void store({ ...current, showRecent: on }, on ? 'Pickers now open on recently viewed records.' : 'Pickers now open empty until a search.');
    };

    const onSaveLimit = async () => {
        if (!current || !limitChanged) return;
        if (await store({ ...current, resultLimit: n }, `Pickers now show up to ${n} ${n === 1 ? 'record' : 'records'}.`)) setLimitText(null);
    };

    if (query.isError) return <Alert severity="error">{errorMessage(query.error, "Couldn't load the record picker settings.")}</Alert>;

    const changedBy = setting?.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography sx={{ fontSize: { xs: '1.1rem', md: '1.25rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>Record Pickers</Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 760 }}>
                    What the Select Organization, Contact, Opportunity, Referral and Product Catalog popups of the forms show. They never list every record: they
                    open on the user&apos;s recently viewed records and show the top matches once the user searches.
                </Typography>
            </Box>

            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}

            <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography component="h2" sx={{ ...sectionTitleCaseSx, fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                        When a picker opens
                    </Typography>
                </Box>
                <Box sx={rowSx}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Show recently viewed records</Typography>
                        <Typography sx={{ mt: 0.25, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                            The records of that module the user opened or picked last, most recent first, that the picker can offer. Off: the picker opens empty
                            with a &quot;Type to search&quot; hint.
                        </Typography>
                    </Box>
                    <Box sx={{ flexShrink: 0, pt: 0.25 }}>
                        {current ? (
                            <LabeledSwitch label="Show recently viewed records" checked={current.showRecent} disabled={save.isPending} onChange={onToggleRecent} />
                        ) : (
                            <Skeleton variant="rounded" width={34} height={20} />
                        )}
                    </Box>
                </Box>
                <Box sx={{ ...rowSx, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                    <Box sx={{ flex: 1, minWidth: { xs: '100%', sm: 0 } }}>
                        <Typography component="label" htmlFor="record-pickers-limit" sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                            Records shown
                        </Typography>
                        <Typography sx={{ mt: 0.25, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                            How many recently viewed records a picker shows, and how many matches a search shows (the best matches first). When a search finds more,
                            the user is asked to refine it. From {RECORD_PICKER_LIMIT.min} to {RECORD_PICKER_LIMIT.max}.
                        </Typography>
                    </Box>
                    <Box
                        component="form"
                        onSubmit={(e: React.FormEvent) => {
                            e.preventDefault();
                            void onSaveLimit();
                        }}
                        sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, flexShrink: 0, flexWrap: 'wrap' }}
                    >
                        {current ? (
                            <TextField
                                id="record-pickers-limit"
                                size="small"
                                value={limit}
                                onChange={(e) => setLimitText(e.target.value)}
                                error={Boolean(limitIssue)}
                                helperText={limitIssue ?? undefined}
                                disabled={save.isPending}
                                slotProps={{ htmlInput: { inputMode: 'numeric' }, input: { endAdornment: <InputAdornment position="end">records</InputAdornment> } }}
                                sx={{ ...inputSx, width: 150 }}
                            />
                        ) : (
                            <Skeleton variant="rounded" width={150} height={40} />
                        )}
                        {limitText !== null && (
                            <>
                                <Button variant="outlined" size="small" onClick={() => setLimitText(null)} disabled={save.isPending} sx={{ ...secondaryButtonSx, height: 40 }}>
                                    Cancel
                                </Button>
                                <Button type="submit" variant="contained" size="small" disabled={!limitChanged || save.isPending} sx={{ ...primaryButtonSx, height: 40 }}>
                                    Save
                                </Button>
                            </>
                        )}
                    </Box>
                </Box>
            </Box>

            {changedBy && setting?.updatedAt && (
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-muted)' }}>
                    Last changed by {changedBy} on {fmtInstant(setting.updatedAt)}.
                </Typography>
            )}
        </Box>
    );
}
