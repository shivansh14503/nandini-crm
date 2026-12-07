'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, IconButton, Skeleton, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import DynamicFormOutlinedIcon from '@mui/icons-material/DynamicFormOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import { AppToast } from '@/components/common/AppToast';
import { personName } from '@/components/common/AssignmentExplanation';
import { deleteIconButtonSx, iconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { Badge, ConfirmDeleteDialog, EmptyState, PillTabs, errorMessage, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useWebFormMeta, useWebFormMutations, useWebForms } from '@/hooks/queries/useWebForms';
import type { WebForm, WebFormInput } from '@/types/webForm.types';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { WebFormEditorDialog } from './WebFormEditorDialog';
import { WebFormShareDialog } from './WebFormShareDialog';
import { WebFormSubmissions } from './WebFormSubmissions';

type Tab = 'forms' | 'submissions';

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

/**
 * Admin › Web Forms (SAL-05, Jira CRM-287): web-to-lead forms built from lead fields, each with a hosted page and an
 * embed code, and the submissions log. A submission becomes a lead (or a note on a matching record) through the
 * duplicate rules, owned as auto-assignment decides or by the form's person.
 */
export function WebFormsView() {
    const [tab, setTab] = useState<Tab>('forms');
    const forms = useWebForms();
    const meta = useWebFormMeta();
    const mutations = useWebFormMutations();
    const [editing, setEditing] = useState<WebForm | 'new' | null>(null);
    const [sharing, setSharing] = useState<WebForm | null>(null);
    const [deleting, setDeleting] = useState<WebForm | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity });
    const list = forms.data ?? [];
    const fieldLabel = new Map((meta.data?.fields ?? []).map((f) => [f.key, f.label]));

    const save = async (input: WebFormInput) => {
        if (editing && editing !== 'new') {
            await mutations.update.mutateAsync({ form: editing, input });
            notify('Form saved.');
            setEditing(null);
        } else {
            const created = await mutations.create.mutateAsync(input);
            notify('Form added. Copy its link or embed code to put it on your website.');
            setEditing(null);
            setSharing(created);
        }
    };

    const confirmDelete = () => {
        if (!deleting) return;
        const name = deleting.name;
        mutations.remove.mutate(deleting.id, {
            onSuccess: () => notify(`"${name}" deleted.`),
            onError: (err) => notify(errorMessage(err, 'Could not delete the form.'), 'error'),
        });
        setDeleting(null);
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    Web Forms
                </Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                    Forms people fill on your website. Each one sent becomes a new lead with a call 30 business minutes later, or a note on the lead or contact it
                    matches (the duplicate rules decide). Bots are kept out by a hidden field, a minimum fill time and rate limits.
                </Typography>
            </Box>

            <PillTabs<Tab>
                items={[
                    { key: 'forms', label: 'Forms', icon: <DynamicFormOutlinedIcon sx={{ fontSize: 18 }} />, count: list.length },
                    { key: 'submissions', label: 'Submissions', icon: <InboxOutlinedIcon sx={{ fontSize: 18 }} /> },
                ]}
                value={tab}
                onChange={setTab}
            />

            <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                {tab === 'forms' ? (
                    <>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Typography sx={{ flex: '1 1 200px', fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Forms</Typography>
                            <Button variant="contained" startIcon={<AddRoundedIcon />} sx={{ ...primaryButtonSx, minHeight: 40 }} onClick={() => setEditing('new')} disabled={!meta.data}>
                                Add form
                            </Button>
                        </Box>
                        {meta.isError && <Alert severity="error">{errorMessage(meta.error, 'Could not load the lead fields.')}</Alert>}
                        {forms.isLoading ? (
                            <Skeleton variant="rounded" height={120} />
                        ) : forms.isError ? (
                            <Alert severity="error">{errorMessage(forms.error, 'Could not load the forms.')}</Alert>
                        ) : list.length === 0 ? (
                            <EmptyState
                                icon={<DynamicFormOutlinedIcon sx={{ fontSize: 36 }} />}
                                title="No web forms yet"
                                description="Add a form, pick the lead fields it asks, then put its link or embed code on your website."
                            />
                        ) : (
                            <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                                {list.map((form) => (
                                    <Box
                                        component="li"
                                        key={form.id}
                                        sx={{
                                            listStyle: 'none',
                                            p: 1.5,
                                            borderRadius: '10px',
                                            border: '1px solid var(--mui-palette-border-main)',
                                            backgroundColor: form.isActive ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                                            display: 'flex',
                                            gap: 1.5,
                                            flexWrap: 'wrap',
                                            alignItems: 'flex-start',
                                            minWidth: 0,
                                        }}
                                    >
                                        <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                                <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{form.name}</Typography>
                                                {form.isActive ? <Badge tone="active">Live</Badge> : <Badge tone="neutral">Off</Badge>}
                                                {form.consentText && <Badge tone="shared">Consent</Badge>}
                                                {form.sendThankYou && <Badge tone="shared">Thank-you email</Badge>}
                                            </Box>
                                            <Typography sx={{ ...smallText, mt: 0.5 }}>
                                                <strong>Asks:</strong> {form.fields.map((f) => fieldLabel.get(f.key) ?? f.key).join(', ')}
                                            </Typography>
                                            <Typography sx={smallText}>
                                                <strong>Leads:</strong> {form.leadSource}, to {personName(form.owner)}
                                            </Typography>
                                            <Typography sx={smallText}>
                                                {fmtCount(form.recentSubmissions)} {form.recentSubmissions === 1 ? 'submission' : 'submissions'} in 30 days
                                                {form.lastSubmittedAt ? ` · last ${fmtInstant(form.lastSubmittedAt)}` : ''}
                                            </Typography>
                                        </Box>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                            <Tooltip title="Link and embed code">
                                                <IconButton aria-label={`Share ${form.name}`} sx={iconButtonSx} onClick={() => setSharing(form)}>
                                                    <ShareOutlinedIcon fontSize="small" />
                                                </IconButton>
                                            </Tooltip>
                                            <Tooltip title="Edit">
                                                <span>
                                                    <IconButton aria-label={`Edit ${form.name}`} sx={iconButtonSx} disabled={!meta.data} onClick={() => setEditing(form)}>
                                                        <EditOutlinedIcon fontSize="small" />
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                            <Tooltip title="Delete">
                                                <IconButton aria-label={`Delete ${form.name}`} sx={deleteIconButtonSx} disabled={mutations.remove.isPending} onClick={() => setDeleting(form)}>
                                                    <DeleteOutlineRoundedIcon fontSize="small" />
                                                </IconButton>
                                            </Tooltip>
                                        </Box>
                                    </Box>
                                ))}
                            </Box>
                        )}
                    </>
                ) : (
                    <WebFormSubmissions forms={list} fields={meta.data?.fields ?? []} />
                )}
            </Box>

            {editing && meta.data && (
                <WebFormEditorDialog
                    form={editing === 'new' ? null : editing}
                    meta={meta.data}
                    saving={mutations.create.isPending || mutations.update.isPending}
                    onSave={save}
                    onClose={() => setEditing(null)}
                />
            )}
            {sharing && (
                <WebFormShareDialog
                    form={sharing}
                    onClose={() => setSharing(null)}
                    onCopied={(what, ok) => notify(ok ? `${what} copied.` : 'Could not copy. Select it and copy it instead.', ok ? 'success' : 'error')}
                />
            )}
            <ConfirmDeleteDialog open={Boolean(deleting)} title="Delete this form?" onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
                <Typography sx={{ fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
                    &quot;{deleting?.name}&quot; stops working at once, on its page and wherever it is embedded. Leads it created stay, and its submissions stay in the log.
                    To pause it instead, edit it and turn &quot;Form is live&quot; off.
                </Typography>
            </ConfirmDeleteDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
