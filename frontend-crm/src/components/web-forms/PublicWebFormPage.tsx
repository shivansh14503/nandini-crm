'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useParams, useSearchParams } from 'next/navigation';
import { Alert, Autocomplete, Box, Button, Checkbox, CircularProgress, FormControlLabel, FormHelperText, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { useQuery } from '@tanstack/react-query';
import { ApiClientError } from '@/services/apiClient';
import { publicWebFormService } from '@/services/webForm.service';
import { APP_CONFIG } from '@/config/constants';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { PhoneInput } from '@/components/forms/rhf/PhoneInput';
import { phoneIssue } from '@/utils/phone';
import {
    WEB_FORM_ERROR_CODES,
    WEB_FORM_HEIGHT_MESSAGE,
    WEB_FORM_UTM_TAGS,
    type PublicWebForm,
    type PublicWebFormField,
    type WebFormUtmTag,
} from '@/types/webForm.types';

/**
 * A public web form (`/web-forms/<slug>`, SAL-05): no sign-in, outside the app shell, phone first. Hosted as its own
 * page, or inside another site through the embed code (`?embed=1`: no page frame, and the height is posted to the
 * embedding page so its iframe fits). The page passes on where the visitor came from: the UTM tags of its address (or
 * the embedding page's, which the embed code forwards), the embedding page and the referrer.
 */

const NETWORK_TEXT = "We couldn't reach the form. Check your connection and try again.";
const messageOf = (err: unknown, fallback: string) =>
    err instanceof ApiClientError && err.status === undefined ? NETWORK_TEXT : err instanceof Error && err.message ? err.message : fallback;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cardSx = {
    borderRadius: '14px',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
} as const;

const primarySx = {
    textTransform: 'none',
    fontWeight: 600,
    borderRadius: '10px',
    minHeight: 44,
    boxShadow: 'none',
    color: '#ffffff',
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    '&:hover': { background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)', boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.28)' },
    '&.Mui-disabled': { color: 'var(--mui-palette-text-muted)', background: 'var(--mui-palette-background-hover)' },
} as const;

const inputSx = {
    '& .MuiOutlinedInput-root': {
        borderRadius: '10px',
        backgroundColor: 'var(--mui-palette-background-paper)',
        '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--mui-palette-border-strong)' },
        '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--mui-palette-primary-main)', boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
    },
} as const;

function PageFrame({ embed, children }: { embed: boolean; children: React.ReactNode }) {
    if (embed) return <Box sx={{ backgroundColor: 'transparent', p: { xs: 0.5, sm: 1 }, minWidth: 0 }}>{children}</Box>;
    return (
        <Box sx={{ minHeight: '100dvh', backgroundColor: 'var(--mui-palette-background-default)', px: { xs: 1.5, sm: 3 }, py: { xs: 2, sm: 4 } }}>
            <Box sx={{ maxWidth: 640, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Image src="/images/NIPL-Updated-Logo-Large.png" alt={APP_CONFIG.logoAlt} width={28} height={28} style={{ objectFit: 'contain' }} />
                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{APP_CONFIG.companyName}</Typography>
                </Box>
                {children}
            </Box>
        </Box>
    );
}

function NotAvailable() {
    return (
        <Box sx={{ ...cardSx, p: { xs: 3, sm: 5 }, textAlign: 'center' }}>
            <DescriptionOutlinedIcon sx={{ fontSize: 40, color: 'var(--mui-palette-text-muted)' }} />
            <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)', mt: 1 }}>
                This form isn&apos;t available
            </Typography>
            <Typography sx={{ fontSize: '0.88rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5 }}>The link may be mistyped, or the form is no longer in use.</Typography>
        </Box>
    );
}

type Values = Record<string, unknown>;

const isEmpty = (v: unknown) => v === undefined || v === null || v === false || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);

/** The checks the server repeats: required, email and phone shape. */
function localIssues(fields: readonly PublicWebFormField[], values: Values): Record<string, string> {
    const out: Record<string, string> = {};
    for (const f of fields) {
        const v = values[f.key];
        if (f.required && isEmpty(v)) out[f.key] = f.type === 'checkbox' ? `Please tick ${f.label}.` : `Please fill in ${f.label}.`;
        else if (!isEmpty(v) && f.type === 'email' && !EMAIL.test(String(v).trim())) out[f.key] = 'Please enter a valid email address.';
        else if (!isEmpty(v) && f.type === 'phone') {
            const issue = phoneIssue(String(v));
            if (issue) out[f.key] = issue;
        }
    }
    return out;
}

function FieldInput({ field, value, error, onChange }: { field: PublicWebFormField; value: unknown; error?: string; onChange: (value: unknown) => void }) {
    const label = field.label;
    const common = { label, required: field.required, error: Boolean(error), helperText: error || field.hint || undefined, placeholder: field.placeholder ?? undefined, fullWidth: true, sx: inputSx };
    const text = typeof value === 'string' ? value : '';
    switch (field.type) {
        case 'phone':
            return <PhoneInput name={field.key} label={label} value={text} onChange={onChange} error={error} required={field.required} hint={field.hint ?? undefined} placeholder={field.placeholder ?? undefined} />;
        case 'textarea':
            return (
                <LongTextInput
                    label={label}
                    inputLabel={label}
                    value={text}
                    onChange={onChange}
                    required={field.required}
                    error={error}
                    helperText={field.hint ?? undefined}
                    placeholder={field.placeholder ?? undefined}
                    size="medium"
                    crmFieldStyle={false}
                    sx={inputSx}
                />
            );
        case 'checkbox':
            return (
                <Box>
                    <FormControlLabel control={<Checkbox checked={value === true} onChange={(e) => onChange(e.target.checked)} />} label={`${label}${field.required ? ' *' : ''}`} />
                    {(error || field.hint) && <FormHelperText error={Boolean(error)}>{error || field.hint}</FormHelperText>}
                </Box>
            );
        case 'select':
            return (
                <TextField select {...common} value={text} onChange={(e) => onChange(e.target.value)}>
                    {!field.required && (
                        <MenuItem value="">
                            <em>None</em>
                        </MenuItem>
                    )}
                    {(field.options ?? []).map((o) => (
                        <MenuItem key={o.value} value={o.value}>
                            {o.label}
                        </MenuItem>
                    ))}
                </TextField>
            );
        case 'multiselect': {
            const options = field.options ?? [];
            const picked = Array.isArray(value) ? (value as string[]) : [];
            return (
                <Autocomplete
                    multiple
                    options={options}
                    value={options.filter((o) => picked.includes(o.value))}
                    getOptionLabel={(o) => o.label}
                    isOptionEqualToValue={(a, b) => a.value === b.value}
                    onChange={(_, next) => onChange(next.map((o) => o.value))}
                    renderInput={(params) => <TextField {...params} {...common} placeholder={picked.length ? undefined : common.placeholder} />}
                />
            );
        }
        case 'date':
            return <TextField {...common} type="date" value={text} onChange={(e) => onChange(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />;
        case 'email':
            return <TextField {...common} type="email" autoComplete="email" value={text} onChange={(e) => onChange(e.target.value)} slotProps={{ htmlInput: { inputMode: 'email' } }} />;
        case 'number':
        case 'amount':
        case 'percentage':
            return <TextField {...common} value={text} onChange={(e) => onChange(e.target.value)} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />;
        default:
            return (
                <TextField
                    {...common}
                    value={text}
                    onChange={(e) => onChange(field.type === 'uppercase' ? e.target.value.toUpperCase() : e.target.value)}
                    autoComplete={field.key === 'name' ? 'name' : field.key === 'organizationName' ? 'organization' : undefined}
                />
            );
    }
}

function Sent({ message }: { message: string }) {
    return (
        <Box sx={{ ...cardSx, p: { xs: 2.5, sm: 4 }, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 1.25 }} role="status" aria-live="polite">
            <CheckCircleRoundedIcon sx={{ fontSize: 48, color: 'var(--mui-palette-success-main)' }} />
            <Typography sx={{ fontSize: '0.95rem', color: 'var(--crm-slate-900)', whiteSpace: 'pre-line', overflowWrap: 'anywhere', maxWidth: 520 }}>{message}</Typography>
        </Box>
    );
}

interface Origin {
    pageUrl?: string;
    referrer?: string;
    utm: Partial<Record<WebFormUtmTag, string>>;
}

function WebForm({ slug, form, embed, origin, onExpired }: { slug: string; form: PublicWebForm; embed: boolean; origin: Origin; onExpired: () => void }) {
    const [values, setValues] = useState<Values>({});
    const [consent, setConsent] = useState(false);
    const [website, setWebsite] = useState('');
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState('');
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState<string | null>(null);

    const setValue = (key: string) => (value: unknown) => {
        setValues((v) => ({ ...v, [key]: value }));
        setErrors((e) => (e[key] ? { ...e, [key]: '' } : e));
    };

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        const local = localIssues(form.fields, values);
        if (form.consentText && !consent) local.consent = 'Please tick the box to agree.';
        setErrors(local);
        setFormError('');
        if (Object.values(local).some(Boolean)) return;
        setSending(true);
        try {
            const result = await publicWebFormService.submit(slug, {
                token: form.token,
                website,
                values,
                ...(form.consentText ? { consent } : {}),
                ...(origin.pageUrl ? { pageUrl: origin.pageUrl } : {}),
                ...(origin.referrer ? { referrer: origin.referrer } : {}),
                utm: origin.utm,
            });
            setSent(result.message);
        } catch (err) {
            if (err instanceof ApiClientError && err.details?.code === WEB_FORM_ERROR_CODES.expired) {
                onExpired();
                setFormError(messageOf(err, 'Please send the form again.'));
                return;
            }
            const fieldErrors: Record<string, string> = {};
            if (err instanceof ApiClientError) {
                for (const fe of err.details?.errors ?? []) {
                    const key = fe.path?.[0] === 'values' ? fe.path?.[1] : fe.path?.[0];
                    if (key && !fieldErrors[key]) fieldErrors[key] = fe.message;
                }
            }
            setErrors(fieldErrors);
            setFormError(err instanceof ApiClientError && err.status === 429 ? 'Too many attempts. Please wait a little and try again.' : messageOf(err, 'The form could not be sent. Please try again.'));
        } finally {
            setSending(false);
        }
    };

    if (sent !== null) return <Sent message={sent} />;

    return (
        <Box component="form" noValidate onSubmit={(e) => void submit(e)} sx={{ ...cardSx, ...(embed ? { boxShadow: 'none' } : {}), p: { xs: 2, sm: 3 }, display: 'flex', flexDirection: 'column', gap: 1.75, minWidth: 0 }}>
            <Box>
                <Typography component="h1" sx={{ fontWeight: 800, fontSize: { xs: '1.2rem', sm: '1.4rem' }, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', lineHeight: 1.25 }}>
                    {form.title}
                </Typography>
                {form.intro && <Typography sx={{ mt: 0.75, fontSize: '0.9rem', color: 'var(--crm-slate-700)', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{form.intro}</Typography>}
            </Box>
            {formError && <Alert severity="error">{formError}</Alert>}
            {form.fields.map((f) => (
                <FieldInput key={f.key} field={f} value={values[f.key]} error={errors[f.key] || undefined} onChange={setValue(f.key)} />
            ))}
            {form.consentText && (
                <Box>
                    <FormControlLabel
                        sx={{ alignItems: 'flex-start', '& .MuiFormControlLabel-label': { fontSize: '0.84rem', color: 'var(--crm-slate-700)', pt: 1, whiteSpace: 'pre-line', overflowWrap: 'anywhere' } }}
                        control={
                            <Checkbox
                                checked={consent}
                                onChange={(e) => {
                                    setConsent(e.target.checked);
                                    setErrors((er) => ({ ...er, consent: '' }));
                                }}
                            />
                        }
                        label={form.consentText}
                    />
                    {errors.consent && <FormHelperText error>{errors.consent}</FormHelperText>}
                </Box>
            )}
            {/* Honeypot: hidden from people and screen readers; automated form fillers tend to fill it. */}
            <Box aria-hidden="true" sx={{ position: 'absolute', left: '-10000px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }}>
                <label>
                    Website
                    <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
                </label>
            </Box>
            <Button type="submit" variant="contained" disabled={sending} sx={primarySx}>
                {sending ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : form.submitLabel}
            </Button>
            <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)' }}>Your details go only to {APP_CONFIG.companyName}, to answer your enquiry.</Typography>
        </Box>
    );
}

/** Posts the page's height to the embedding page whenever it changes (the embed code sizes its iframe with it). */
function useEmbedHeight(slug: string, embed: boolean) {
    const ref = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        if (!embed || !ref.current || window.parent === window) return;
        const node = ref.current;
        const post = () => window.parent.postMessage({ type: WEB_FORM_HEIGHT_MESSAGE, slug, height: Math.ceil(node.getBoundingClientRect().height) + 4 }, '*');
        const observer = new ResizeObserver(post);
        observer.observe(node);
        post();
        return () => observer.disconnect();
    }, [embed, slug]);
    return ref;
}

export function PublicWebFormPage({ slug, embed, origin }: { slug: string; embed: boolean; origin: Origin }) {
    const query = useQuery({ queryKey: ['public-web-form', slug], queryFn: () => publicWebFormService.view(slug), retry: false, staleTime: Infinity, refetchOnWindowFocus: false });
    const ref = useEmbedHeight(slug, embed);
    const notFound = query.error instanceof ApiClientError && query.error.status === 404;

    return (
        <Box ref={ref}>
            <PageFrame embed={embed}>
                {query.isLoading ? (
                    <Skeleton variant="rounded" height={360} sx={{ borderRadius: '14px' }} />
                ) : notFound ? (
                    <NotAvailable />
                ) : query.isError || !query.data ? (
                    <Alert severity="warning" action={<Button onClick={() => void query.refetch()}>Try again</Button>}>
                        {messageOf(query.error, 'The form could not be loaded.')}
                    </Alert>
                ) : (
                    // A fresh token (after "open too long") keeps what the visitor typed: only the token changes.
                    <WebForm slug={slug} form={query.data} embed={embed} origin={origin} onExpired={() => void query.refetch()} />
                )}
            </PageFrame>
        </Box>
    );
}

const clip = (value: string | null | undefined, max: number) => (value ? value.trim().slice(0, max) || undefined : undefined);

/** The route's client entry: the slug from the URL, and where the visitor came from. */
export function PublicWebFormRoute() {
    const params = useParams<{ slug: string }>();
    const search = useSearchParams();
    const slug = typeof params?.slug === 'string' ? params.slug : '';
    const embed = search.get('embed') === '1';
    const [origin] = useState<Origin>(() => {
        const utm: Origin['utm'] = {};
        for (const tag of WEB_FORM_UTM_TAGS) {
            const v = clip(search.get(`utm_${tag}`), 150);
            if (v) utm[tag] = v;
        }
        // Embedded: the embed code passes the embedding page and its referrer. Hosted: the referrer of this page.
        const referrer = embed ? search.get('ref') : typeof document !== 'undefined' ? document.referrer : null;
        return { pageUrl: embed ? clip(search.get('page'), 500) : undefined, referrer: clip(referrer, 500), utm };
    });
    return <PublicWebFormPage key={slug} slug={slug} embed={embed} origin={origin} />;
}
