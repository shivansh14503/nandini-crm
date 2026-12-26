'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useEmailDraft, useEmailTemplates, useSendRecordEmail } from '@/hooks/queries/useCustomerEmails';
import { EMAIL_SUBJECT_MAX, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, MAX_RECIPIENTS, type CustomerEmailModule, type EmailDraft, type EmailTemplate } from '@/types/customerEmail.types';
import { AddressField } from './AddressField';
import { fieldLabelSx, fileSizeLabel, fileToBase64, hintSx, looksLikeEmail } from './customerEmailUi';

const joinSignature = (body: string, signature: string) => {
    const text = body.replace(/\s+$/, '');
    if (!signature.trim()) return text;
    return text ? `${text}\n\n${signature.trim()}` : `\n\n${signature.trim()}`;
};

const withPending = (list: string[], pending: string) => {
    const typed = pending.trim().toLowerCase();
    return typed && looksLikeEmail(typed) && !list.includes(typed) ? [...list, typed] : list;
};

/** What an email begins with, instead of an empty one. The sender's signature is added; a template picked later replaces it. */
export interface EmailStart {
    subject: string;
    body: string;
}

/**
 * Writes and sends an email to the customer of a record (COM-01): To / Cc from the record's addresses or typed, a
 * template (subject and message filled in from the record), the sender's signature, the quotation PDF on quotations
 * and files from the computer. Full screen on phones.
 */
export function EmailComposeDialog({ module, recordId, start, onClose, onSent }: { module: CustomerEmailModule; recordId: string; start?: EmailStart; onClose: () => void; onSent: (message: string) => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const templates = useEmailTemplates(module);
    const draftMutation = useEmailDraft();
    const send = useSendRecordEmail(module, recordId);
    const [draft, setDraft] = useState<EmailDraft | null>(null);
    const [to, setTo] = useState<string[]>([]);
    const [cc, setCc] = useState<string[]>([]);
    const [toText, setToText] = useState('');
    const [ccText, setCcText] = useState('');
    const [showCc, setShowCc] = useState(false);
    const [template, setTemplate] = useState<EmailTemplate | null>(null);
    const [subject, setSubject] = useState('');
    const [body, setBody] = useState('');
    const [attachPdf, setAttachPdf] = useState(true);
    const [files, setFiles] = useState<File[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [touched, setTouched] = useState(false);
    const fileInput = useRef<HTMLInputElement | null>(null);
    const started = useRef(false);

    const load = (templateId: string | null, first: boolean) => {
        setError(null);
        draftMutation.mutate(
            { module, recordId, templateId },
            {
                onSuccess: (next) => {
                    setDraft(next);
                    if (first) setTo(next.to);
                    const { subject: begins, body: says } = (first && start) || next;
                    setSubject(begins);
                    setBody(joinSignature(says, next.signature));
                },
                onError: (err) => setError(errorMessage(err, 'Could not prepare the email. Try again.')),
            }
        );
    };

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        load(null, true);
        // Loads the starting draft once, when the dialog opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const pdf = draft?.pdf && attachPdf ? draft.pdf : null;
    const fileBytes = files.reduce((sum, f) => sum + f.size, 0);
    const allTo = withPending(to, toText);
    const allCc = withPending(cc, ccText);
    const recipients = new Set([...allTo, ...allCc]).size;
    const errors = {
        to: allTo.length === 0 ? 'Add at least one recipient.' : recipients > MAX_RECIPIENTS ? `Send to at most ${MAX_RECIPIENTS} addresses (To and Cc together).` : null,
        subject: subject.trim() ? null : 'Write a subject.',
        body: body.trim() ? null : 'Write the message.',
        files: fileBytes > MAX_ATTACHMENT_BYTES ? `Attachments can be at most ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB together (the quotation PDF counts too).` : null,
    };
    const invalid = Object.values(errors).some(Boolean);
    const mailOff = draft ? !draft.mail.ready : false;
    const busy = send.isPending;

    const grouped = useMemo(() => [...(templates.data ?? [])].sort((a, b) => (a.folder ?? '￿').localeCompare(b.folder ?? '￿') || a.name.localeCompare(b.name)), [templates.data]);

    const addFiles = (list: FileList | null) => {
        if (!list) return;
        const room = MAX_ATTACHMENTS - files.length - (pdf ? 1 : 0);
        const picked = Array.from(list).slice(0, Math.max(0, room));
        if (list.length > picked.length) setError(`Attach at most ${MAX_ATTACHMENTS} files.`);
        setFiles((current) => [...current, ...picked]);
    };

    const submit = async () => {
        setTouched(true);
        if (invalid || busy || mailOff) return;
        setError(null);
        try {
            const uploads = await Promise.all(files.map(async (f) => ({ fileName: f.name, contentType: f.type || 'application/octet-stream', data: await fileToBase64(f) })));
            const result = await send.mutateAsync({ to: allTo, cc: allCc.filter((a) => !allTo.includes(a)), subject: subject.trim(), body, templateId: template?.id ?? null, attachPdf: Boolean(pdf), files: uploads });
            onSent(result.message);
        } catch (err) {
            setError(errorMessage(err, 'Could not send the email. Try again.'));
        }
    };

    const shown = (message: string | null) => (touched ? message : null);

    return (
        <Dialog
            open
            onClose={busy ? undefined : onClose}
            fullScreen={phone}
            maxWidth="md"
            fullWidth
            slotProps={{ paper: { sx: phone ? {} : { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}
        >
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                <Box sx={{ flex: 1 }}>Send email</Box>
                <IconButton aria-label="Close" onClick={onClose} disabled={busy} size="small">
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, pt: '4px !important' }}>
                {error && <Alert severity="error">{error}</Alert>}
                {mailOff && <Alert severity="warning">Outgoing email is not set up yet, so nothing can be sent. An admin can set it up on Admin › Email › Outbound Email, or you can connect your own Gmail on My Profile › Connected accounts.</Alert>}
                {!draft && draftMutation.isPending && (
                    <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
                        <CircularProgress size={26} />
                    </Box>
                )}
                {draft && (
                    <>
                        {!mailOff && (
                            <Typography sx={{ ...hintSx, overflowWrap: 'anywhere' }}>
                                {draft.mail.ownGmail ? (
                                    <>
                                        Sent from your Gmail, <strong>{draft.mail.ownGmail}</strong>.
                                    </>
                                ) : (
                                    <>
                                        To send from your own Gmail,{' '}
                                        <Box component={Link} href={ROUTES.PROFILE_CONNECTED_ACCOUNTS} target="_blank" rel="noopener noreferrer" sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600, '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                            connect it on My Profile
                                        </Box>
                                        .
                                    </>
                                )}
                            </Typography>
                        )}
                        <Box>
                            <Typography component="label" htmlFor="email-template" sx={fieldLabelSx}>
                                Template
                            </Typography>
                            <Autocomplete<EmailTemplate>
                                id="email-template"
                                size="small"
                                options={grouped}
                                loading={templates.isLoading}
                                value={template}
                                groupBy={(t) => t.folder ?? 'No folder'}
                                getOptionLabel={(t) => t.name}
                                isOptionEqualToValue={(a, b) => a.id === b.id}
                                onChange={(_e, value) => {
                                    setTemplate(value);
                                    load(value?.id ?? null, false);
                                }}
                                disabled={draftMutation.isPending || busy}
                                renderInput={(params) => <TextField {...params} placeholder="No template" sx={inputSx} />}
                            />
                            <Typography sx={{ ...hintSx, mt: 0.5 }}>
                                Picking a template replaces the subject and the message.{' '}
                                <Box component={Link} href={ROUTES.EMAIL_TEMPLATES} sx={{ color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                    Manage templates
                                </Box>
                            </Typography>
                        </Box>
                        {draft.empty.length > 0 && (
                            <Alert severity="info">
                                These fields have no value on this record and were left blank: {draft.empty.map((p) => `{{${p}}}`).join(', ')}. Check the message before sending.
                            </Alert>
                        )}
                        <Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                                <Typography component="label" htmlFor="email-to" sx={fieldLabelSx}>
                                    To
                                </Typography>
                                {!showCc && (
                                    <Button size="small" onClick={() => setShowCc(true)} sx={{ textTransform: 'none', fontWeight: 600, minHeight: 28, color: 'var(--crm-text-blue-700)' }}>
                                        Add Cc
                                    </Button>
                                )}
                            </Box>
                            <AddressField id="email-to" label="To" value={to} onChange={setTo} suggestions={draft.suggestions} error={shown(errors.to)} pending={toText} onPendingChange={setToText} disabled={busy} />
                            {draft.suggestions.length === 0 && <Typography sx={{ ...hintSx, mt: 0.5 }}>This record has no email address that may be emailed. Type an address.</Typography>}
                        </Box>
                        {showCc && (
                            <Box>
                                <Typography component="label" htmlFor="email-cc" sx={fieldLabelSx}>
                                    Cc
                                </Typography>
                                <AddressField id="email-cc" label="Cc" value={cc} onChange={setCc} suggestions={draft.suggestions} pending={ccText} onPendingChange={setCcText} disabled={busy} />
                            </Box>
                        )}
                        <Box>
                            <Typography component="label" htmlFor="email-subject" sx={fieldLabelSx}>
                                Subject
                            </Typography>
                            <TextField
                                id="email-subject"
                                fullWidth
                                size="small"
                                value={subject}
                                disabled={busy}
                                onChange={(e) => setSubject(e.target.value)}
                                error={Boolean(shown(errors.subject))}
                                helperText={shown(errors.subject)}
                                slotProps={{ htmlInput: { maxLength: EMAIL_SUBJECT_MAX } }}
                                sx={inputSx}
                            />
                        </Box>
                        <Box>
                            <Typography sx={fieldLabelSx}>Message</Typography>
                            <LongTextInput label="Message" name="body" value={body} onChange={setBody} disabled={busy} error={shown(errors.body)} helperText="Plain text. Your signature is at the end; change it on My Profile." />
                        </Box>
                        <Box>
                            <Typography sx={fieldLabelSx}>Attachments</Typography>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
                                {draft.pdf && attachPdf && (
                                    <Chip
                                        size="small"
                                        icon={<PictureAsPdfOutlinedIcon sx={{ fontSize: 16 }} />}
                                        label={draft.pdf.fileName}
                                        onDelete={busy ? undefined : () => setAttachPdf(false)}
                                        sx={{ maxWidth: '100%' }}
                                    />
                                )}
                                {files.map((f, i) => (
                                    <Chip
                                        key={`${f.name}-${i}`}
                                        size="small"
                                        icon={<AttachFileRoundedIcon sx={{ fontSize: 16 }} />}
                                        label={`${f.name} · ${fileSizeLabel(f.size)}`}
                                        onDelete={busy ? undefined : () => setFiles((list) => list.filter((_, j) => j !== i))}
                                        sx={{ maxWidth: '100%' }}
                                    />
                                ))}
                                <Tooltip title={files.length + (pdf ? 1 : 0) >= MAX_ATTACHMENTS ? `At most ${MAX_ATTACHMENTS} files` : ''}>
                                    <span>
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            startIcon={<AttachFileRoundedIcon sx={{ fontSize: 16 }} />}
                                            disabled={busy || files.length + (pdf ? 1 : 0) >= MAX_ATTACHMENTS}
                                            onClick={() => fileInput.current?.click()}
                                            sx={{ ...secondaryButtonSx, minHeight: 32 }}
                                        >
                                            Attach files
                                        </Button>
                                    </span>
                                </Tooltip>
                                {draft.pdf && !attachPdf && (
                                    <Button size="small" onClick={() => setAttachPdf(true)} sx={{ textTransform: 'none', fontWeight: 600, minHeight: 32, color: 'var(--crm-text-blue-700)' }}>
                                        Attach the quotation PDF
                                    </Button>
                                )}
                                <input
                                    ref={fileInput}
                                    type="file"
                                    multiple
                                    hidden
                                    onChange={(e) => {
                                        addFiles(e.target.files);
                                        e.target.value = '';
                                    }}
                                />
                            </Box>
                            <Typography sx={{ ...hintSx, mt: 0.5, color: errors.files ? 'var(--mui-palette-error-main)' : undefined }}>
                                {errors.files ?? `Up to ${MAX_ATTACHMENTS} files, ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB together. Files are sent, not kept in the CRM.`}
                            </Typography>
                        </Box>
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={onClose} disabled={busy} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button
                    onClick={() => void submit()}
                    disabled={!draft || busy || mailOff || (touched && invalid)}
                    variant="contained"
                    startIcon={busy ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <SendRoundedIcon sx={{ fontSize: 16 }} />}
                    sx={primaryButtonSx}
                >
                    {busy ? 'Sending…' : 'Send'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
