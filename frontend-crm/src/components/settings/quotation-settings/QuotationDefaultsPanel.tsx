'use client';

import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, MenuItem, Skeleton, Switch, TextField, Typography } from '@mui/material';
import { errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useCompanies } from '@/hooks/queries/useCompanySettings';
import { useFormConfigsQuery } from '@/hooks/queries/useFormConfigs';
import { usePdfTemplates } from '@/hooks/queries/usePdfTemplates';
import { quotationSettingsKeys, useQuotationSettingsSetting } from '@/hooks/queries/useQuotationSettings';
import type { CompanyQuotationDefaults, QuotationSettings } from '@/types/quotationSettings.types';
import type { FormConfigsPayload } from '@/types/formConfig.types';

/** The quotation dropdowns a company can set a default for: the form field, and where the option id is stored. */
const OPTION_FIELDS = [
    { fieldKey: 'validationPeriod', idKey: 'validationPeriodId', fallbackLabel: 'Validation Period' },
    { fieldKey: 'termsAndCondition', idKey: 'termsTemplateId', fallbackLabel: 'Terms & Condition' },
    { fieldKey: 'paymentTerms', idKey: 'paymentTermsId', fallbackLabel: 'Payment Terms' },
] as const;

type DefaultKey = keyof CompanyQuotationDefaults;
interface Choice {
    id: string;
    label: string;
}

const EMPTY: CompanyQuotationDefaults = { pdfTemplateId: null, validationPeriodId: null, termsTemplateId: null, paymentTermsId: null };
const labelSx = { display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;

/** Each option field's label (as named in the Form Builder) and active options, from the quotation form's configuration. */
function optionFields(configs: FormConfigsPayload | undefined) {
    const fields = configs?.fieldsByModule.quotations ?? [];
    return OPTION_FIELDS.map(({ fieldKey, idKey, fallbackLabel }) => {
        const field = fields.find((f) => f.fieldKey === fieldKey && !f.isDeleted);
        const category = field?.dropdownCategoryId ? configs?.categories.find((c) => c.id === field.dropdownCategoryId) : undefined;
        const choices: Choice[] = (category?.options ?? [])
            .filter((o) => o.isActive)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((o) => ({ id: o.id, label: o.label || o.value }));
        const formDefault = category?.options.find((o) => o.isActive && o.isDefault);
        return { key: idKey as DefaultKey, label: field?.label || fallbackLabel, choices, fallback: formDefault ? `Form default (${formDefault.label || formDefault.value})` : 'Form default' };
    });
}

/**
 * Admin › Quotation Settings › Defaults (SAL-01, Jira CRM-297): whether a new opportunity's form starts with Round Off on
 * (its quotations keep the opportunity's), and per issuing company the PDF template its quotations print with and the Validation Period, Terms &
 * Condition and Payment Terms a new quotation from it starts with. Saved as the `sales.quotationSettings` setting.
 */
export function QuotationDefaultsPanel() {
    const queryClient = useQueryClient();
    const { query, save } = useQuotationSettingsSetting();
    const companies = useCompanies();
    const configs = useFormConfigsQuery();
    const templates = usePdfTemplates({ module: 'QUOTATION' });
    const [draft, setDraft] = useState<QuotationSettings | null>(null);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);

    const saved = query.data?.value ?? null;
    const settings = draft ?? saved;
    const dirty = Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved));
    const fields = useMemo(() => optionFields(configs.data), [configs.data]);
    const templateChoices: Choice[] = useMemo(
        () => (templates.data ?? []).map((t) => ({ id: t.id, label: t.isDefault ? `${t.name} (default)` : t.name })),
        [templates.data],
    );
    const activeCompanies = useMemo(
        () => [...(companies.data ?? [])].filter((c) => c.isActive).sort((a, b) => Number(b.kind === 'principal') - Number(a.kind === 'principal') || a.sortOrder - b.sortOrder),
        [companies.data],
    );

    const change = (fn: (next: QuotationSettings) => void) => {
        if (!settings) return;
        const next: QuotationSettings = { roundOff: settings.roundOff, companies: { ...settings.companies } };
        fn(next);
        setDraft(next);
        setBanner(null);
    };

    const setDefault = (companyId: string, key: DefaultKey, id: string) =>
        change((next) => {
            const entry = { ...EMPTY, ...next.companies[companyId], [key]: id || null };
            // A company with no defaults left isn't stored.
            if (Object.values(entry).every((v) => v === null)) delete next.companies[companyId];
            else next.companies[companyId] = entry;
        });

    const onSave = async () => {
        if (!draft) return;
        try {
            await save.mutateAsync(draft);
            setDraft(null);
            void queryClient.invalidateQueries({ queryKey: quotationSettingsKeys.all });
            setBanner({ severity: 'success', text: 'Quotation settings saved. New opportunities and quotations start with them.' });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    const loadError = query.error ?? companies.error ?? configs.error ?? templates.error;
    const loading = !settings || companies.isPending || configs.isPending || templates.isPending;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}

            {loadError ? (
                <Alert severity="error">{errorMessage(loadError, "Couldn't load the quotation settings.")}</Alert>
            ) : (
                <>
                    <Box component="section" aria-labelledby="quote-new-records-title" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                        <Box sx={panelHeaderSx}>
                            <Typography id="quote-new-records-title" component="h2" sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                                New opportunities
                            </Typography>
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                What a new opportunity&apos;s line items start with on its form. Each opportunity can still change it, and its quotations keep the opportunity&apos;s.
                            </Typography>
                        </Box>
                        <Box sx={{ p: { xs: 1.5, md: 2 } }}>
                            {loading || !settings ? (
                                <Skeleton variant="rounded" height={48} sx={{ borderRadius: '10px' }} />
                            ) : (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                    <Switch
                                        size="small"
                                        checked={settings.roundOff}
                                        onChange={(e) => change((next) => void (next.roundOff = e.target.checked))}
                                        slotProps={{ input: { 'aria-labelledby': 'quote-round-off-label' } }}
                                    />
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography id="quote-round-off-label" sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                                            Round Off
                                        </Typography>
                                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                            {settings.roundOff ? 'On: the grand total is rounded to the nearest rupee.' : 'Off: the grand total keeps its paise.'}
                                        </Typography>
                                    </Box>
                                </Box>
                            )}
                        </Box>
                    </Box>

                    <Box component="section" aria-labelledby="quote-company-defaults-title" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                        <Box sx={panelHeaderSx}>
                            <Typography id="quote-company-defaults-title" component="h2" sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                                Defaults by issuing company
                            </Typography>
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                What a new quotation starts with when it is issued from each company, and the PDF template its quotations print with. &quot;Form default&quot; keeps
                                the Form Builder&apos;s default (the default PDF template for printing).
                            </Typography>
                        </Box>
                        <Box sx={{ p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
                            {loading || !settings ? (
                                <Skeleton variant="rounded" height={160} sx={{ borderRadius: '10px' }} />
                            ) : activeCompanies.length === 0 ? (
                                <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>
                                    No active companies. Add one in Admin › Company Details.
                                </Typography>
                            ) : (
                                activeCompanies.map((company) => {
                                    const stored = settings.companies[company.id] ?? EMPTY;
                                    return (
                                        <Box
                                            key={company.id}
                                            sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', p: { xs: 1.5, md: 2 }, minWidth: 0 }}
                                        >
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
                                                <Typography component="h3" sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)', minWidth: 0, overflowWrap: 'anywhere' }}>
                                                    {company.companyName}
                                                </Typography>
                                                {company.kind === 'principal' && (
                                                    <Chip
                                                        label="Principal"
                                                        size="small"
                                                        sx={{
                                                            height: 20,
                                                            fontSize: '0.68rem',
                                                            fontWeight: 600,
                                                            backgroundColor: 'var(--mui-palette-primary-soft)',
                                                            color: 'var(--crm-text-blue-700)',
                                                            border: '1px solid var(--mui-palette-primary-softBorder)',
                                                        }}
                                                    />
                                                )}
                                            </Box>
                                            <Box
                                                sx={{
                                                    display: 'grid',
                                                    gap: 1.5,
                                                    gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' },
                                                }}
                                            >
                                                <DefaultSelect
                                                    id={`${company.id}-pdfTemplateId`}
                                                    label="PDF template"
                                                    fallback="Default PDF template"
                                                    choices={templateChoices}
                                                    value={stored.pdfTemplateId}
                                                    onChange={(id) => setDefault(company.id, 'pdfTemplateId', id)}
                                                />
                                                {fields.map((field) => (
                                                    <DefaultSelect
                                                        key={field.key}
                                                        id={`${company.id}-${field.key}`}
                                                        label={field.label}
                                                        fallback={field.fallback}
                                                        choices={field.choices}
                                                        value={stored[field.key]}
                                                        onChange={(id) => setDefault(company.id, field.key, id)}
                                                    />
                                                ))}
                                            </Box>
                                        </Box>
                                    );
                                })
                            )}
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end', px: { xs: 1.5, md: 2 }, py: 1.5, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                            <Button variant="outlined" onClick={() => setDraft(null)} disabled={!dirty || save.isPending} sx={secondaryButtonSx}>
                                Discard changes
                            </Button>
                            <Button variant="contained" onClick={() => void onSave()} disabled={!dirty || save.isPending} sx={primaryButtonSx}>
                                {save.isPending ? 'Saving…' : 'Save'}
                            </Button>
                        </Box>
                    </Box>
                </>
            )}
        </Box>
    );
}

/** One default: "Form default" (none) or an active choice. A stored id that is no longer active shows as none. */
function DefaultSelect({
    id,
    label,
    fallback,
    choices,
    value,
    onChange,
}: {
    id: string;
    label: string;
    fallback: string;
    choices: Choice[];
    value: string | null;
    onChange: (id: string) => void;
}) {
    const current = value && choices.some((c) => c.id === value) ? value : '';
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography component="label" htmlFor={id} sx={labelSx}>
                {label}
            </Typography>
            <TextField id={id} select fullWidth size="small" value={current} onChange={(e) => onChange(e.target.value)} sx={inputSx}>
                <MenuItem value="" sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)' }}>
                    {fallback}
                </MenuItem>
                {choices.map((c) => (
                    <MenuItem key={c.id} value={c.id} sx={{ fontSize: '0.85rem' }}>
                        {c.label}
                    </MenuItem>
                ))}
            </TextField>
        </Box>
    );
}
