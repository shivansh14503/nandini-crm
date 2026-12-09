'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Switch, TextField, Typography } from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useCreateEmailTemplate, useEmailTemplateMergeFields, useUpdateEmailTemplate } from '@/hooks/queries/useCustomerEmails';
import { mergeFieldIndex, unknownMergePaths } from '@/lib/merge-fields/mergeFields';
import {
    EMAIL_SUBJECT_MAX,
    TEMPLATE_FOLDER_MAX,
    TEMPLATE_MODULE_LABELS,
    TEMPLATE_MODULES,
    TEMPLATE_NAME_MAX,
    type EmailTemplate,
    type EmailTemplateInput,
    type TemplateModule,
} from '@/types/customerEmail.types';
import { insertAt, MergeFieldPicker } from './MergeFieldPicker';
import { fieldLabelSx, hintSx } from './customerEmailUi';

type Mode = { kind: 'new'; module?: TemplateModule } | { kind: 'edit'; template: EmailTemplate } | { kind: 'copy'; template: EmailTemplate } | { kind: 'view'; template: EmailTemplate };

const titleOf = (mode: Mode) => ({ new: 'New email template', edit: 'Edit email template', copy: 'Save a copy', view: 'Email template' })[mode.kind];

function initialOf(mode: Mode): EmailTemplateInput {
    if (mode.kind === 'new') return { name: '', module: mode.module ?? 'general', folder: null, subject: '', body: '', shared: false };
    const t = mode.template;
    return { name: mode.kind === 'copy' ? `${t.name} (copy)`.slice(0, TEMPLATE_NAME_MAX) : t.name, module: t.module, folder: t.folder, subject: t.subject, body: t.body, shared: mode.kind === 'copy' ? false : t.shared };
}

/**
 * Makes, changes, copies or shows one customer email template (COM-01): name, the module it is for, a folder, the
 * subject and the body, with "Insert field" putting a merge field where the caret is. Shared needs the Channels admin
 * area. Fields the module doesn't have are flagged before the server refuses them.
 */
export function EmailTemplateDialog({ mode, folders, canShare, onClose, onSaved }: { mode: Mode; folders: string[]; canShare: boolean; onClose: () => void; onSaved: (message: string) => void }) {
    const readOnly = mode.kind === 'view';
    const [draft, setDraft] = useState<EmailTemplateInput>(() => initialOf(mode));
    const [error, setError] = useState<string | null>(null);
    const [touched, setTouched] = useState(false);
    const subjectRef = useRef<HTMLInputElement | null>(null);
    const bodyRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
    const lastFocus = useRef<'subject' | 'body'>('body');
    const catalog = useEmailTemplateMergeFields(draft.module, !readOnly);
    const create = useCreateEmailTemplate();
    const update = useUpdateEmailTemplate();
    const busy = create.isPending || update.isPending;

    const set = <K extends keyof EmailTemplateInput>(key: K, value: EmailTemplateInput[K]) => setDraft((d) => ({ ...d, [key]: value }));

    const unknown = useMemo(() => {
        if (!catalog.data) return { subject: [], body: [] };
        const known = mergeFieldIndex(catalog.data);
        return { subject: unknownMergePaths(draft.subject, known), body: unknownMergePaths(draft.body, known) };
    }, [catalog.data, draft.subject, draft.body]);
    const unknownText = (paths: string[]) => (paths.length ? `Not a field of ${TEMPLATE_MODULE_LABELS[draft.module].toLowerCase()}: ${paths.map((p) => `{{${p}}}`).join(', ')}` : null);

    const errors = {
        name: !draft.name.trim() ? 'Give the template a name.' : null,
        subject: !draft.subject.trim() ? 'Write a subject.' : unknownText(unknown.subject),
        body: !draft.body.trim() ? 'Write the message.' : unknownText(unknown.body),
    };
    const invalid = Object.values(errors).some(Boolean);

    const insert = (tag: string) => {
        if (lastFocus.current === 'subject') {
            const el = subjectRef.current;
            const { value, caret } = insertAt(draft.subject, tag, el);
            set('subject', value.slice(0, EMAIL_SUBJECT_MAX));
            requestAnimationFrame(() => {
                el?.focus();
                el?.setSelectionRange(caret, caret);
            });
        } else {
            const el = bodyRef.current;
            const { value, caret } = insertAt(draft.body, tag, el);
            set('body', value);
            requestAnimationFrame(() => {
                el?.focus();
                el?.setSelectionRange(caret, caret);
            });
        }
    };

    const save = async () => {
        setTouched(true);
        if (invalid || readOnly) return;
        setError(null);
        const input: EmailTemplateInput = { ...draft, name: draft.name.trim(), folder: draft.folder?.trim() || null, subject: draft.subject.trim(), shared: canShare && draft.shared };
        try {
            if (mode.kind === 'edit') await update.mutateAsync({ id: mode.template.id, input });
            else await create.mutateAsync(input);
            onSaved('Template saved');
        } catch (err) {
            setError(errorMessage(err, 'Could not save the template. Try again.'));
        }
    };

    const showError = (message: string | null) => (touched && message ? message : null);

    return (
        <Dialog
            open
            onClose={busy ? undefined : onClose}
            maxWidth="md"
            fullWidth
            slotProps={{ paper: { sx: { borderRadius: '14px', m: { xs: 1, sm: 2 }, width: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 32px)' } } } }}
        >
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{titleOf(mode)}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>
                {error && <Alert severity="error">{error}</Alert>}
                {mode.kind === 'view' && (
                    <Typography sx={hintSx}>
                        {mode.template.shared ? 'A shared template: only admins with Channels and integrations access change it. Save a copy to make your own version.' : `By ${mode.template.ownerName}.`}
                    </Typography>
                )}
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="label" htmlFor="template-name" sx={fieldLabelSx}>
                            Template Name
                        </Typography>
                        <TextField
                            id="template-name"
                            fullWidth
                            size="small"
                            autoFocus={!readOnly}
                            value={draft.name}
                            disabled={readOnly}
                            onChange={(e) => set('name', e.target.value)}
                            error={Boolean(showError(errors.name))}
                            helperText={showError(errors.name)}
                            slotProps={{ htmlInput: { maxLength: TEMPLATE_NAME_MAX } }}
                            sx={inputSx}
                        />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="label" htmlFor="template-module" sx={fieldLabelSx}>
                            Used For
                        </Typography>
                        <TextField id="template-module" select fullWidth size="small" value={draft.module} disabled={readOnly} onChange={(e) => set('module', e.target.value as TemplateModule)} sx={inputSx}>
                            {TEMPLATE_MODULES.map((m) => (
                                <MenuItem key={m} value={m}>
                                    {TEMPLATE_MODULE_LABELS[m]}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="label" htmlFor="template-folder" sx={fieldLabelSx}>
                            Folder
                        </Typography>
                        <Autocomplete
                            id="template-folder"
                            freeSolo
                            size="small"
                            options={folders}
                            disabled={readOnly}
                            value={draft.folder ?? ''}
                            inputValue={draft.folder ?? ''}
                            onInputChange={(_e, value) => set('folder', value.slice(0, TEMPLATE_FOLDER_MAX) || null)}
                            onChange={(_e, value) => set('folder', typeof value === 'string' && value ? value.slice(0, TEMPLATE_FOLDER_MAX) : null)}
                            renderInput={(params) => <TextField {...params} placeholder="No folder" sx={inputSx} />}
                        />
                    </Box>
                </Box>
                <Typography sx={{ ...hintSx, mt: -1 }}>
                    {draft.module === 'general'
                        ? 'Works on every record; it can use the Sender, Company and System fields.'
                        : `Offered when emailing from ${TEMPLATE_MODULE_LABELS[draft.module].toLowerCase()}; it can use their fields and their related records' fields.`}
                </Typography>

                {!readOnly && (
                    <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', sm: 'center' }, gap: 1, flexDirection: { xs: 'column', sm: 'row' } }}>
                        <MergeFieldPicker catalog={catalog.data} loading={catalog.isLoading} onInsert={insert} />
                        <Typography sx={hintSx}>Puts a field such as the customer&apos;s name where the cursor is in the subject or the message.</Typography>
                    </Box>
                )}

                <Box>
                    <Typography component="label" htmlFor="template-subject" sx={fieldLabelSx}>
                        Subject
                    </Typography>
                    <TextField
                        id="template-subject"
                        fullWidth
                        size="small"
                        value={draft.subject}
                        disabled={readOnly}
                        inputRef={subjectRef}
                        onFocus={() => (lastFocus.current = 'subject')}
                        onChange={(e) => set('subject', e.target.value)}
                        error={Boolean(showError(errors.subject) ?? unknownText(unknown.subject))}
                        helperText={showError(errors.subject) ?? unknownText(unknown.subject)}
                        slotProps={{ htmlInput: { maxLength: EMAIL_SUBJECT_MAX } }}
                        sx={inputSx}
                    />
                </Box>
                <Box onFocusCapture={() => (lastFocus.current = 'body')}>
                    <Typography sx={fieldLabelSx}>Message</Typography>
                    <LongTextInput
                        label="Message"
                        name="body"
                        value={draft.body}
                        disabled={readOnly}
                        inputRef={bodyRef}
                        onChange={(value) => set('body', value)}
                        placeholder={'Dear {{contact.name}},\n\n…'}
                        error={showError(errors.body) ?? unknownText(unknown.body)}
                        helperText="Plain text: blank lines start a new paragraph and web addresses become links. Your signature is added when you send."
                    />
                </Box>
                {canShare && !readOnly && (
                    <FormControlLabel
                        control={<Switch size="small" checked={draft.shared} onChange={(e) => set('shared', e.target.checked)} />}
                        label={
                            <Box>
                                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>Share with everyone</Typography>
                                <Typography sx={hintSx}>Everyone can pick it; only admins with Channels and integrations access can change it.</Typography>
                            </Box>
                        }
                        sx={{ alignItems: 'flex-start', ml: 0, gap: 1, '& .MuiSwitch-root': { mt: 0.25 } }}
                    />
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={onClose} disabled={busy} variant="outlined" sx={secondaryButtonSx}>
                    {readOnly ? 'Close' : 'Cancel'}
                </Button>
                {!readOnly && (
                    <Button onClick={() => void save()} disabled={busy || (touched && invalid)} variant="contained" sx={primaryButtonSx}>
                        {busy ? 'Saving…' : 'Save template'}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}

export type EmailTemplateDialogMode = Mode;
