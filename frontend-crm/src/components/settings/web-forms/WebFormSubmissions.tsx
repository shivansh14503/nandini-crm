'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Collapse, MenuItem, Pagination, Skeleton, TextField, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import ReplayRoundedIcon from '@mui/icons-material/ReplayRounded';
import { RecordLink } from '@/components/common/RecordLink';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { EmptyState, errorMessage, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { CHANNEL_OUTCOMES, OutcomeChip } from '@/components/settings/integrations/channelOutcome';
import { useWebFormMutations, useWebFormSubmissions } from '@/hooks/queries/useWebForms';
import { WEB_FORM_SUBMISSION_KEEP_DAYS, WEB_FORM_SUBMISSION_OUTCOMES, WEB_FORM_UTM_TAGS, type WebForm, type WebFormFieldOption, type WebFormSubmission, type WebFormSubmissionOutcome } from '@/types/webForm.types';
import { fmtCount, fmtInstant } from '@/utils/formats';

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;
const PAGE_SIZE = 25;

const answerText = (value: unknown): string => (Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value ?? ''));

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '160px minmax(0, 1fr)' }, gap: { xs: 0, sm: 1.5 }, py: 0.5 }}>
            <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>{label}</Typography>
            <Typography component="div" sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                {children}
            </Typography>
        </Box>
    );
}

function SubmissionRow({ item, labels }: { item: WebFormSubmission; labels: ReadonlyMap<string, string> }) {
    const router = useRouter();
    const { retry } = useWebFormMutations();
    const [open, setOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const href = item.recordModule && item.recordId ? recordHref(item.recordModule, item.recordId) : null;
    const utm = WEB_FORM_UTM_TAGS.filter((t) => item.utm[t]).map((t) => `${t} ${item.utm[t]}`);
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{item.name}</Typography>
                        <OutcomeChip outcome={item.outcome} />
                    </Box>
                    <Typography sx={smallText}>{[item.formName, fmtInstant(item.submittedAt), item.email, item.phone, utm.length ? `UTM ${utm.join(', ')}` : null].filter(Boolean).join(' · ')}</Typography>
                    {href && item.recordLabel && (
                        <Typography sx={{ ...smallText, color: 'var(--crm-slate-900)' }}>
                            {item.outcome === 'created' ? 'Lead ' : 'On '}
                            <RecordLink href={href} onOpen={() => router.push(href)} sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-text-blue-700)' }}>
                                {item.recordLabel}
                            </RecordLink>
                        </Typography>
                    )}
                    {item.error && <Typography sx={{ ...smallText, color: item.outcome === 'failed' ? 'var(--mui-palette-error-main)' : smallText.color }}>{item.error}</Typography>}
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    {item.outcome === 'failed' && item.formId && (
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<ReplayRoundedIcon />}
                            sx={{ ...secondaryButtonSx, minHeight: 36 }}
                            disabled={retry.isPending}
                            onClick={() => {
                                setError(null);
                                retry.mutate(item.id, { onError: (err) => setError(errorMessage(err, 'Could not add it.')) });
                            }}
                        >
                            Retry
                        </Button>
                    )}
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    >
                        {open ? 'Hide answers' : 'Answers'}
                    </Button>
                </Box>
            </Box>
            {error && (
                <Alert severity="error" sx={{ mt: 1 }}>
                    {error}
                </Alert>
            )}
            <Collapse in={open} unmountOnExit>
                <Box sx={{ mt: 1.25, px: { xs: 1, md: 1.5 }, py: 0.75, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                    {Object.entries(item.values).map(([key, value]) => (
                        <Detail key={key} label={labels.get(key) ?? key}>
                            {answerText(value)}
                        </Detail>
                    ))}
                    {item.pageUrl && <Detail label="Page">{item.pageUrl}</Detail>}
                    {item.referrer && <Detail label="Came from">{item.referrer}</Detail>}
                    {item.consentText && <Detail label="Consent ticked">{item.consentText}</Detail>}
                    <Detail label="Thank-you email">{item.thankYouSent ? 'Sent' : 'Not sent'}</Detail>
                    {item.attempts > 1 && <Detail label="Attempts">{fmtCount(item.attempts)}</Detail>}
                </Box>
            </Collapse>
        </Box>
    );
}

/** The submissions log (SAL-05): every submission, newest first, with where it went; a failed one can be added again. */
export function WebFormSubmissions({ forms, fields }: { forms: readonly WebForm[]; fields: readonly WebFormFieldOption[] }) {
    const [formId, setFormId] = useState('');
    const [outcome, setOutcome] = useState<WebFormSubmissionOutcome | ''>('');
    const [page, setPage] = useState(1);
    const query = useWebFormSubmissions({ formId: formId || undefined, outcome: outcome || undefined, page, pageSize: PAGE_SIZE });
    const labels = new Map(fields.map((f) => [f.key, f.label]));
    const pages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography sx={{ ...smallText, flex: '1 1 240px' }}>Submissions are kept for {WEB_FORM_SUBMISSION_KEEP_DAYS} days.</Typography>
                <TextField
                    select
                    size="small"
                    label="Form"
                    value={formId}
                    onChange={(e) => {
                        setFormId(e.target.value);
                        setPage(1);
                    }}
                    sx={{ ...inputSx, flex: '1 1 200px', maxWidth: { sm: 260 } }}
                >
                    <MenuItem value="">All forms</MenuItem>
                    {forms.map((f) => (
                        <MenuItem key={f.id} value={f.id}>
                            {f.name}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField
                    select
                    size="small"
                    label="Outcome"
                    value={outcome}
                    onChange={(e) => {
                        setOutcome(e.target.value as WebFormSubmissionOutcome | '');
                        setPage(1);
                    }}
                    sx={{ ...inputSx, flex: '1 1 180px', maxWidth: { sm: 220 } }}
                >
                    <MenuItem value="">All outcomes</MenuItem>
                    {WEB_FORM_SUBMISSION_OUTCOMES.map((o) => (
                        <MenuItem key={o} value={o}>
                            {CHANNEL_OUTCOMES[o].label}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>
            {query.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : query.isError ? (
                <Alert severity="error">{errorMessage(query.error, 'Could not load the submissions.')}</Alert>
            ) : !query.data?.items.length ? (
                <EmptyState icon={<InboxOutlinedIcon sx={{ fontSize: 36 }} />} title="No submissions" description="Each form sent shows up here, with the lead or note it became." />
            ) : (
                <>
                    <Typography sx={smallText}>{fmtCount(query.data.total)} {query.data.total === 1 ? 'submission' : 'submissions'}</Typography>
                    <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {query.data.items.map((item) => (
                            <SubmissionRow key={item.id} item={item} labels={labels} />
                        ))}
                    </Box>
                    {pages > 1 && <Pagination count={pages} page={page} onChange={(_, p) => setPage(p)} sx={{ alignSelf: 'center' }} size="small" />}
                </>
            )}
        </Box>
    );
}
