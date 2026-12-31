'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Autocomplete, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, TextField, Typography } from '@mui/material';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { getStateOptionLabelsForCountry } from '@/data/addressMaster';
import { useCreateCompany, useUpdateCompany } from '@/hooks/queries/useCompanySettings';
import { ApiClientError } from '@/services/apiClient';
import { PhoneInput } from '@/components/forms/rhf/PhoneInput';
import { phoneIssue } from '@/utils/phone';
import { gstNumberProblem } from '@/validations/common';
import { MAX_COMPANY_CODE } from '@/lib/numbering/numbering';
import type { Company, CompanyKind, SaveCompanyPayload } from '@/types/companySettings.types';
import { SectionCard } from '@/components/forms/SectionCard';
import { ImageUploadField } from '@/components/pdf/builder/panel/ImageUploadField';
import { companySettingsService } from '@/services/companySettings.service';
import { CompanyBankAccounts, draftToPayload, type BankAccountDraft } from './CompanyBankAccounts';

/** Column widths of the Company table (backend-crm/prisma/schema.prisma; FIELD_MAX_LENGTH). */
const MAX = { companyName: 200, gstNumber: 15, pan: 10, phone: 16, email: 120, website: 255, address: 250, city: 80, postalCode: 6, numberCode: MAX_COMPANY_CODE } as const;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
type Details = Omit<SaveCompanyPayload, 'bankAccounts'>;
const EMPTY: Details = { companyName: '', gstNumber: '', pan: '', phone: '', email: '', website: '', address: '', city: '', state: '', postalCode: '', numberCode: '', logoAssetKey: '', sealAssetKey: '', brandColor: '' };
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

type Field = keyof Details;
type Errors = Partial<Record<Field, string>>;

/** The form's own checks (the server checks the same and more: email, State). */
function validate(values: Details, kind: CompanyKind): Errors {
    const errors: Errors = {};
    if (!values.companyName.trim()) errors.companyName = 'Company Name is required.';
    const gstProblem = values.gstNumber.trim() ? gstNumberProblem(values.gstNumber.trim().toUpperCase()) : null;
    if (gstProblem) errors.gstNumber = gstProblem;
    if (values.pan.trim() && !PAN_REGEX.test(values.pan.trim().toUpperCase())) errors.pan = 'Must be a valid 10-character Indian PAN (e.g. ABCDE1234F).';
    const phoneError = values.phone ? phoneIssue(values.phone) : null;
    if (phoneError) errors.phone = phoneError;
    if (values.postalCode.trim() && !/^\d{6}$/.test(values.postalCode.trim())) errors.postalCode = 'Must be a valid 6-digit PIN code.';
    if (values.numberCode.trim() && !/^[A-Za-z0-9]+$/.test(values.numberCode.trim())) errors.numberCode = 'Use letters and digits only, without spaces.';
    if (values.brandColor.trim() && !HEX_COLOR.test(values.brandColor.trim())) errors.brandColor = 'Enter a colour such as #1D4ED8.';
    if (kind === 'principal' && !values.state.trim()) errors.state = 'State is required for the principal company: it decides how GST is charged.';
    return errors;
}

/** The server's per-field messages (400 / 409 `errors[].path`). */
function serverErrors(err: unknown): Errors {
    if (!(err instanceof ApiClientError)) return {};
    const errors: Errors = {};
    for (const issue of err.details?.errors ?? []) {
        const key = issue.path?.[0];
        if (typeof key === 'string' && key in EMPTY && !errors[key as Field]) errors[key as Field] = issue.message;
    }
    return errors;
}

export interface CompanyFormDialogProps {
    open: boolean;
    /** The company being edited; null adds one. */
    company: Company | null;
    /** What a new company becomes: the principal while there is none, else a branch. */
    newKind: CompanyKind;
    onClose: () => void;
    onSaved: (company: Company, created: boolean) => void;
}

/** Mounts a fresh form each time it opens. */
export function CompanyFormDialog(props: CompanyFormDialogProps) {
    return props.open ? <CompanyForm {...props} /> : null;
}

function CompanyForm({ open, company, newKind, onClose, onSaved }: CompanyFormDialogProps) {
    const kind = company?.kind ?? newKind;
    const [values, setValues] = useState<Details>(() =>
        company
            ? {
                  companyName: company.companyName,
                  gstNumber: company.gstNumber,
                  pan: company.pan,
                  phone: company.phone,
                  email: company.email,
                  website: company.website,
                  address: company.address,
                  city: company.city,
                  state: company.state,
                  postalCode: company.postalCode,
                  numberCode: company.numberCode,
                  logoAssetKey: company.logoAssetKey,
                  sealAssetKey: company.sealAssetKey,
                  brandColor: company.brandColor,
              }
            : EMPTY
    );
    const [accounts, setAccounts] = useState<BankAccountDraft[]>(() => (company?.bankAccounts ?? []).map(({ id, ...rest }) => ({ ...rest, id, key: id })));
    const [errors, setErrors] = useState<Errors>({});
    const [error, setError] = useState<string | null>(null);
    const create = useCreateCompany();
    const update = useUpdateCompany();
    const saving = create.isPending || update.isPending;
    const states = useMemo(() => getStateOptionLabelsForCountry('IN'), []);
    const stateOptions = values.state && !states.includes(values.state) ? [...states, values.state] : states;

    const set = (key: Field, value: string) => {
        setValues((v) => ({ ...v, [key]: value }));
        setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
    };

    const save = async () => {
        const found = validate(values, kind);
        setErrors(found);
        if (Object.values(found).some(Boolean)) return;
        setError(null);
        const payload: SaveCompanyPayload = {
            ...(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])) as Details),
            bankAccounts: accounts.map(draftToPayload),
        };
        try {
            const saved = company ? await update.mutateAsync({ id: company.id, payload }) : await create.mutateAsync(payload);
            onSaved(saved, !company);
        } catch (err) {
            setErrors(serverErrors(err));
            setError(errorMessage(err, 'Could not save the company.'));
        }
    };

    const text = (key: Field, label: string, props: Partial<React.ComponentProps<typeof TextField>> = {}) => (
        <TextField
            label={label}
            size="small"
            fullWidth
            value={values[key]}
            onChange={(e) => set(key, key === 'numberCode' ? e.target.value.toUpperCase() : e.target.value)}
            error={Boolean(errors[key])}
            helperText={errors[key] || props.helperText}
            sx={inputSx}
            {...props}
            slotProps={{ htmlInput: { maxLength: MAX[key as keyof typeof MAX] }, ...props.slotProps }}
        />
    );

    const title = company ? `Edit ${kind === 'principal' ? 'Principal Company' : 'Branch Company'}` : kind === 'principal' ? 'Add Principal Company' : 'Add Branch Company';

    return (
        <Dialog
            open={open}
            onClose={saving ? undefined : onClose}
            fullWidth
            maxWidth="sm"
            scroll="paper"
            slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}
        >
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{title}</DialogTitle>
            <DialogContent dividers>
                <Box
                    component="form"
                    noValidate
                    onSubmit={(e) => {
                        e.preventDefault();
                        void save();
                    }}
                    sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2, pt: 0.5 }}
                >
                    <Box sx={{ gridColumn: '1 / -1' }}>
                        {text('companyName', 'Company Name', {
                            required: true,
                            autoFocus: true,
                            helperText: 'Shown as an Issuing Company option on quotations. Renaming it renames it on existing quotations too.',
                        })}
                    </Box>
                    {text('gstNumber', 'GST Number', { placeholder: '27AAPFU0939F1ZV', slotProps: { htmlInput: { maxLength: MAX.gstNumber, style: { textTransform: 'uppercase' } } } })}
                    {text('pan', 'PAN', { placeholder: 'ABCDE1234F', slotProps: { htmlInput: { maxLength: MAX.pan, style: { textTransform: 'uppercase' } } } })}
                    <PhoneInput name="phone" label="Phone" value={values.phone} onChange={(phone) => set('phone', phone)} error={errors.phone} />
                    {text('email', 'Email', { type: 'email' })}
                    <Box sx={{ gridColumn: '1 / -1' }}>{text('website', 'Website', { placeholder: 'www.example.com' })}</Box>
                    <Box sx={{ gridColumn: '1 / -1' }}>{text('address', 'Address', { multiline: true, minRows: 2, maxRows: 4, placeholder: 'Building, street, area' })}</Box>
                    {text('city', 'City')}
                    <Autocomplete
                        options={stateOptions}
                        value={values.state || null}
                        onChange={(_, value) => set('state', value ?? '')}
                        size="small"
                        renderInput={(params) => (
                            <TextField
                                {...params}
                                label="State"
                                required={kind === 'principal'}
                                error={Boolean(errors.state)}
                                helperText={errors.state || (kind === 'principal' ? 'The Company State: decides IGST or CGST + SGST.' : undefined)}
                                sx={inputSx}
                            />
                        )}
                    />
                    {text('postalCode', 'PIN Code', { slotProps: { htmlInput: { maxLength: MAX.postalCode, inputMode: 'numeric' } } })}
                    {text('numberCode', 'Number Code', {
                        placeholder: 'e.g. NIPL',
                        helperText: 'What {company} writes in document numbers (Document Series). Quotations use their issuing company’s.',
                        slotProps: { htmlInput: { maxLength: MAX.numberCode } },
                    })}
                    <CompanyBankAccounts accounts={accounts} onChange={setAccounts} disabled={saving} />
                    <SectionCard label="PDF Branding" icon={<PaletteOutlinedIcon />} sx={{ gridColumn: '1 / -1', mt: 0 }}>
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5, mb: 1.5 }}>
                            Quotations issued from this company print with its logo, seal and brand colour in place of the PDF template&apos;s. Leave one
                            empty to keep the template&apos;s.
                        </Typography>
                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                            {(
                                [
                                    ['logoAssetKey', 'Logo', 'No logo'],
                                    ['sealAssetKey', 'Seal', 'No seal'],
                                ] as const
                            ).map(([key, label, emptyLabel]) => (
                                <Box key={key} sx={{ minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--crm-slate-600)', mb: 0.5 }}>{label}</Typography>
                                    <ImageUploadField
                                        value={values[key] || undefined}
                                        onChange={(image) => set(key, image ?? '')}
                                        onError={(message) => setErrors((e) => ({ ...e, [key]: message }))}
                                        disabled={saving}
                                        emptyLabel={emptyLabel}
                                        upload={companySettingsService.uploadCompanyImage}
                                    />
                                    {errors[key] && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-error-main)', mt: 0.5 }}>{errors[key]}</Typography>}
                                </Box>
                            ))}
                            <TextField
                                label="Brand Colour"
                                size="small"
                                fullWidth
                                value={values.brandColor}
                                onChange={(e) => set('brandColor', e.target.value)}
                                placeholder="#1D4ED8"
                                error={Boolean(errors.brandColor)}
                                helperText={errors.brandColor || 'Used as the accent colour of the PDF.'}
                                sx={inputSx}
                                slotProps={{
                                    htmlInput: { maxLength: 7 },
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <Box
                                                    component="label"
                                                    sx={{ position: 'relative', width: 22, height: 22, borderRadius: '6px', border: '1px solid var(--mui-palette-border-strong)', overflow: 'hidden', cursor: 'pointer', backgroundColor: HEX_COLOR.test(values.brandColor.trim()) ? values.brandColor.trim() : 'var(--mui-palette-background-subtle)' }}
                                                >
                                                    <input
                                                        type="color"
                                                        aria-label="Pick the brand colour"
                                                        value={HEX_COLOR.test(values.brandColor.trim()) ? values.brandColor.trim().toLowerCase() : '#000000'}
                                                        onChange={(e) => set('brandColor', e.target.value)}
                                                        style={{ opacity: 0, position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'inherit' }}
                                                    />
                                                </Box>
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />
                        </Box>
                    </SectionCard>
                    {error && (
                        <Alert severity="error" sx={{ gridColumn: '1 / -1', fontSize: '0.8rem' }}>
                            {error}
                        </Alert>
                    )}
                    {kind === 'principal' && (
                        <Typography sx={{ gridColumn: '1 / -1', fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>
                            Changing the principal company&apos;s State changes how GST is split on records saved from now on; each record keeps the split
                            it was saved with.
                        </Typography>
                    )}
                    {/* Enter in a field submits. */}
                    <button type="submit" hidden aria-hidden tabIndex={-1} />
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} onClick={onClose} disabled={saving}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    sx={{ ...primaryButtonSx, minHeight: 40 }}
                    onClick={() => void save()}
                    disabled={saving}
                    startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}
                >
                    {company ? 'Save' : 'Add Company'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
