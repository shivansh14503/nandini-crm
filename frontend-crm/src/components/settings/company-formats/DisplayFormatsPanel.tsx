'use client';

import React, { useState } from 'react';
import {
    Alert,
    Box,
    FormControl,
    FormControlLabel,
    FormHelperText,
    FormLabel,
    Link,
    MenuItem,
    Radio,
    RadioGroup,
    Skeleton,
    TextField,
    Typography,
} from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { errorMessage, inputSx, panelHeaderSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { useCompanyFormats, useResetCompanyFormats, useSaveCompanyFormats } from '@/hooks/queries/useCompanyFormats';
import { formatDay, formatNumber, formatTime } from '@/lib/display-formats/displayFormats';
import { ApiClientError } from '@/services/apiClient';
import {
    CRM_CURRENCY,
    DATE_FORMATS,
    NUMBER_GROUPINGS,
    NUMBER_GROUPING_LABELS,
    TIME_FORMATS,
    TIME_FORMAT_LABELS,
    type CompanyFormatsDto,
    type DateFormat,
    type NumberGrouping,
    type SaveCompanyFormatsPayload,
    type TimeFormat,
} from '@/types/companyFormats.types';
import { FormatsPreview } from './FormatsPreview';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { AdminPageHeader } from '@/components/settings/AdminPageHeader';
import { LoadErrorAlert, RefreshWarningAlert } from '@/components/settings/LoadErrorAlert';
import { ResetSettingDialog, ResetSettingRow, SettingLastChanged, useSettingDraft } from '@/components/settings/SettingEditor';
import { SaveActions } from '@/components/common/SaveActions';

type FieldKey = keyof SaveCompanyFormatsPayload;
type FieldErrors = Partial<Record<FieldKey, string>>;

const FIELD_KEYS: readonly FieldKey[] = ['dateFormat', 'timeFormat', 'numberGrouping'];
const LEAVE_MESSAGE = 'You have unsaved company format changes. Leave this page and lose them?';

const draftFrom = (dto: CompanyFormatsDto): SaveCompanyFormatsPayload => ({
    dateFormat: dto.dateFormat,
    timeFormat: dto.timeFormat,
    numberGrouping: dto.numberGrouping,
});

const sameDraft = (a: SaveCompanyFormatsPayload, b: SaveCompanyFormatsPayload) =>
    a.dateFormat === b.dateFormat && a.timeFormat === b.timeFormat && a.numberGrouping === b.numberGrouping;

/** Option examples, as saved formats would show them. */
const SAMPLE = { dateFormat: 'DD-MMM-YYYY', timeFormat: '12h', numberGrouping: 'indian', customized: true } as const;
const dateExample = (format: DateFormat) => formatDay('2026-03-25', { ...SAMPLE, dateFormat: format });
const timeExample = (format: TimeFormat) => formatTime('13:07', { ...SAMPLE, timeFormat: format });
const groupingExample = (grouping: NumberGrouping) => formatNumber(1234567.89, { ...SAMPLE, numberGrouping: grouping });

const fieldLabelSx = { fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5, display: 'block' } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5, mx: 0, lineHeight: 1.4 } as const;
const radioLabelSx = { mr: 3, minHeight: 40, '& .MuiFormControlLabel-label': { fontSize: '0.85rem', color: 'var(--crm-slate-900)' } } as const;
/** The server's per-field messages (400 VALIDATION_ERROR `errors[].path`). */
function fieldErrorsOf(err: unknown): FieldErrors {
    if (!(err instanceof ApiClientError)) return {};
    const out: FieldErrors = {};
    for (const e of err.details?.errors ?? []) {
        const key = e.path?.[0];
        if (typeof key === 'string' && (FIELD_KEYS as readonly string[]).includes(key) && e.message) out[key as FieldKey] = e.message;
    }
    return out;
}

function LoadingState() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }} aria-busy="true">
            <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
            <Skeleton variant="rounded" height={56} sx={{ borderRadius: '10px' }} />
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 360px)' } }}>
                <Skeleton variant="rounded" height={360} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={300} sx={{ borderRadius: '12px' }} />
            </Box>
        </Box>
    );
}

/**
 * Admin › Company Formats › Dates & numbers: one company-wide date, time and number format, with a live preview.
 * `onOpenCurrencies` switches to the Currencies tab (CRM-294).
 */
export function DisplayFormatsPanel({ onOpenCurrencies }: { onOpenCurrencies: () => void }) {
    const query = useCompanyFormats();
    const save = useSaveCompanyFormats();
    const reset = useResetCompanyFormats();
    const { draft, setDraft, dirty, fieldErrors, setFieldErrors, discard } = useSettingDraft<CompanyFormatsDto, SaveCompanyFormatsPayload, FieldKey>(query.data, draftFrom, sameDraft);
    const [confirmReset, setConfirmReset] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const pending = save.isPending || reset.isPending;
    useLeaveGuard(dirty, LEAVE_MESSAGE);

    if (query.isPending || (!draft && !query.isError)) return <LoadingState />;
    // A failed background refetch keeps the loaded data: the editor (and the draft) stay, with a warning below.
    if (!draft || !query.data) {
        return <LoadErrorAlert error={query.error} fallback="Could not load company formats." onRetry={() => void query.refetch()} retrying={query.isFetching} />;
    }

    const config = query.data;
    // Saving the shown defaults is meaningful while not customized: it applies one format everywhere.
    const canSave = (dirty || !config.customized) && !pending;

    const setField = <K extends FieldKey>(key: K, value: SaveCompanyFormatsPayload[K]) => {
        setDraft((d) => (d ? { ...d, [key]: value } : d));
        setFieldErrors((errors) => (errors[key] ? { ...errors, [key]: undefined } : errors));
    };

    const onSave = async () => {
        setFieldErrors({});
        try {
            await save.mutateAsync(draft);
            setToast({ open: true, message: 'Company formats saved.', severity: 'success' });
        } catch (err) {
            setFieldErrors(fieldErrorsOf(err));
            setToast({ open: true, message: errorMessage(err, 'Could not save company formats.'), severity: 'error' });
        }
    };

    const onReset = async () => {
        try {
            await reset.mutateAsync();
            setConfirmReset(false);
            setToast({ open: true, message: 'Company formats reset.', severity: 'success' });
        } catch (err) {
            setConfirmReset(false);
            setToast({ open: true, message: errorMessage(err, 'Could not reset company formats.'), severity: 'error' });
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {/* Header */}
            <AdminPageHeader
                title="Dates & numbers"
                titleComponent="h2"
                description={
                    <>
                        How dates, times and numbers appear for everyone: on screens, in PDFs, emails and notifications.
                    </>
                }
                actions={
                    <SaveActions
                        onCancel={discard}
                        cancelDisabled={!dirty || pending}
                        onSave={onSave}
                        saving={save.isPending}
                        saveDisabled={!canSave}
                    />
                }
            />

            {query.isError && (
                <RefreshWarningAlert onRetry={() => void query.refetch()} retrying={query.isFetching}>
                    Could not refresh company formats. Showing the last loaded ones.
                </RefreshWarningAlert>
            )}

            {config.customized ? (
                <SettingLastChanged updatedBy={config.updatedBy} updatedAt={config.updatedAt} />
            ) : (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Not set yet. Screens keep today&apos;s styles (24-Oct-2026 in lists, 25 Nov 2026 in forms). Saving applies the formats below
                    everywhere.
                </Alert>
            )}

            <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 360px)' } }}>
                {/* Settings */}
                <Box component="section" aria-labelledby="company-formats-settings-title" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                    <Box sx={panelHeaderSx}>
                        <Typography id="company-formats-settings-title" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                            Formats
                        </Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>One setting for the whole company.</Typography>
                    </Box>

                    <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
                        <Box>
                            <Typography component="label" htmlFor="company-formats-date" sx={fieldLabelSx}>
                                Date format
                            </Typography>
                            <TextField
                                id="company-formats-date"
                                select
                                fullWidth
                                size="small"
                                value={draft.dateFormat}
                                onChange={(e) => setField('dateFormat', e.target.value as DateFormat)}
                                disabled={pending}
                                error={Boolean(fieldErrors.dateFormat)}
                                helperText={fieldErrors.dateFormat}
                                sx={{ ...inputSx, maxWidth: { sm: 420 } }}
                                // The closed field isn't a flex box (no gap): spell the example out instead of reusing the menu row.
                                slotProps={{ select: { renderValue: (value) => `${value as DateFormat} (${dateExample(value as DateFormat)})` } }}
                            >
                                {DATE_FORMATS.map((format) => (
                                    <MenuItem key={format} value={format} sx={{ fontSize: '0.85rem', minHeight: 40, flexWrap: 'wrap', columnGap: 1 }}>
                                        {format}
                                        <Box component="span" sx={{ color: 'var(--mui-palette-text-muted)', fontSize: '0.78rem' }}>
                                            {dateExample(format)}
                                        </Box>
                                    </MenuItem>
                                ))}
                            </TextField>
                        </Box>

                        <FormControl error={Boolean(fieldErrors.timeFormat)} disabled={pending}>
                            <FormLabel id="company-formats-time" sx={{ ...fieldLabelSx, '&.Mui-focused': { color: 'var(--crm-slate-700)' } }}>
                                Time format
                            </FormLabel>
                            <RadioGroup row aria-labelledby="company-formats-time" value={draft.timeFormat} onChange={(e) => setField('timeFormat', e.target.value as TimeFormat)} sx={{ flexWrap: 'wrap' }}>
                                {TIME_FORMATS.map((format) => (
                                    <FormControlLabel key={format} value={format} control={<Radio />} label={`${TIME_FORMAT_LABELS[format]} (${timeExample(format)})`} sx={radioLabelSx} />
                                ))}
                            </RadioGroup>
                            {fieldErrors.timeFormat && <FormHelperText sx={{ mx: 0 }}>{fieldErrors.timeFormat}</FormHelperText>}
                        </FormControl>

                        <FormControl error={Boolean(fieldErrors.numberGrouping)} disabled={pending}>
                            <FormLabel id="company-formats-grouping" sx={{ ...fieldLabelSx, '&.Mui-focused': { color: 'var(--crm-slate-700)' } }}>
                                Number grouping
                            </FormLabel>
                            <RadioGroup
                                row
                                aria-labelledby="company-formats-grouping"
                                value={draft.numberGrouping}
                                onChange={(e) => setField('numberGrouping', e.target.value as NumberGrouping)}
                                sx={{ flexWrap: 'wrap' }}
                            >
                                {NUMBER_GROUPINGS.map((grouping) => (
                                    <FormControlLabel
                                        key={grouping}
                                        value={grouping}
                                        control={<Radio />}
                                        label={`${NUMBER_GROUPING_LABELS[grouping]} (${groupingExample(grouping)})`}
                                        sx={radioLabelSx}
                                    />
                                ))}
                            </RadioGroup>
                            <FormHelperText sx={hintSx}>{fieldErrors.numberGrouping || 'Applies to numbers and amounts. Amounts in words follow it too (lakh / crore or million / billion).'}</FormHelperText>
                        </FormControl>

                        <Box>
                            <Typography sx={fieldLabelSx}>Currency</Typography>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                                {CRM_CURRENCY.name} ({CRM_CURRENCY.symbol}), {CRM_CURRENCY.decimals} decimals
                            </Typography>
                            <Typography sx={hintSx}>
                                Fixed: product prices, opportunities and GST are in rupees. Quotations in other currencies and their exchange rates are set under{' '}
                                <Link component="button" type="button" onClick={onOpenCurrencies} sx={{ fontSize: 'inherit', verticalAlign: 'baseline', color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                    Currencies
                                </Link>
                                .
                            </Typography>
                        </Box>

                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>
                            Applies to all screens (lists, drawers, forms in view mode), the calendar, notifications, PDFs and the morning email. Date
                            pickers follow the browser&apos;s own format; exports and stored values don&apos;t change; notifications already sent keep their
                            wording.
                        </Typography>
                    </Box>

                    {config.customized && (
                        <ResetSettingRow
                            hint="Go back to the styles each screen used before company formats were saved."
                            label="Reset to CRM defaults"
                            disabled={pending}
                            onReset={() => setConfirmReset(true)}
                            sx={{ borderTop: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}
                        />
                    )}
                </Box>

                <FormatsPreview draft={draft} />
            </Box>

            <ResetSettingDialog
                open={confirmReset}
                pending={reset.isPending}
                titleId="company-formats-reset-title"
                title="Reset to CRM defaults?"
                onClose={() => setConfirmReset(false)}
                onConfirm={onReset}
            >
                Screens go back to today&apos;s mixed styles. This applies to everyone, and you can save formats again at any time.
            </ResetSettingDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
