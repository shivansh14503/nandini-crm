'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    MenuItem,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { deleteIconButtonSx, iconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { SwitchRow } from '@/components/common/SwitchRow';
import { Badge, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import { getCrmUsers } from '@/services/masterData.store';
import { WEB_FORM_MAX_FIELDS, WEB_FORM_NAME_KEY, type WebForm, type WebFormEditorMeta, type WebFormFieldOption, type WebFormInput } from '@/types/webForm.types';

const labelSx = { fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.75 } as const;
const smallText = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' } as const;
const NO_SOURCES: readonly string[] = [];
const DEFAULT_SOURCE = 'Website Enquiry';

const TYPE_LABELS: Record<string, string> = {
    text: 'Text',
    textarea: 'Long text',
    number: 'Number',
    amount: 'Amount',
    percentage: 'Percentage',
    phone: 'Phone',
    email: 'Email',
    date: 'Date',
    select: 'Dropdown',
    multiselect: 'Multi-select',
    checkbox: 'Tick box',
    uppercase: 'Text (capitals)',
    pincode: 'PIN code',
};

const emptyForm = (sources: readonly string[]): WebFormInput => ({
    name: '',
    title: 'Contact us',
    intro: '',
    fields: [
        { key: WEB_FORM_NAME_KEY, required: true },
        { key: 'mobile', required: true },
        { key: 'emailAddress', required: false },
        { key: 'message', required: false },
    ],
    submitLabel: 'Send',
    successMessage: '',
    leadSource: sources.includes(DEFAULT_SOURCE) ? DEFAULT_SOURCE : '',
    owner: '',
    consentText: '',
    sendThankYou: false,
    isActive: true,
});

const inputOf = (form: WebForm): WebFormInput => ({
    name: form.name,
    title: form.title,
    intro: form.intro ?? '',
    fields: form.fields,
    submitLabel: form.submitLabel,
    successMessage: form.successMessage ?? '',
    leadSource: form.leadSource,
    owner: form.owner ?? '',
    consentText: form.consentText ?? '',
    sendThankYou: form.sendThankYou,
    isActive: form.isActive,
});

interface WebFormEditorDialogProps {
    /** The form being edited; null adds one. */
    form: WebForm | null;
    meta: WebFormEditorMeta;
    saving: boolean;
    onSave: (input: WebFormInput) => Promise<void>;
    onClose: () => void;
}

/**
 * Add or edit a web form (SAL-05): its name, the heading and text visitors see, the lead fields it asks (in order, each
 * required or not; Name always first), the button and the thanks, where its leads go (Lead Source, owner), a consent
 * tick box and the thank-you email. Full screen on phones.
 */
export function WebFormEditorDialog({ form, meta, saving, onSave, onClose }: WebFormEditorDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const sources = useDropdownOptions('shared_lead_source', NO_SOURCES, 'leads');
    const [draft, setDraft] = useState<WebFormInput>(() => (form ? inputOf(form) : emptyForm(sources)));
    const [askConsent, setAskConsent] = useState(Boolean(form?.consentText));
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const users = useMemo(() => getCrmUsers().filter((u) => u.listed !== false && (!u.status || u.status === 'Active')), []);
    const byKey = useMemo(() => new Map(meta.fields.map((f) => [f.key, f])), [meta.fields]);
    const chosen = new Set(draft.fields.map((f) => f.key));
    const addable = meta.fields.filter((f) => !chosen.has(f.key));
    const missing = draft.fields.filter((f) => !byKey.has(f.key));

    const set = (patch: Partial<WebFormInput>) => setDraft((d) => ({ ...d, ...patch }));
    const setField = (index: number, required: boolean) => set({ fields: draft.fields.map((f, i) => (i === index ? { ...f, required } : f)) });
    const removeField = (index: number) => set({ fields: draft.fields.filter((_, i) => i !== index) });
    const moveField = (index: number, by: -1 | 1) => {
        const target = index + by;
        // Name stays first.
        if (target < 1 || target >= draft.fields.length) return;
        const next = [...draft.fields];
        [next[index], next[target]] = [next[target], next[index]];
        set({ fields: next });
    };
    const addField = (option: WebFormFieldOption | null) => {
        if (option && draft.fields.length < WEB_FORM_MAX_FIELDS) set({ fields: [...draft.fields, { key: option.key, required: false }] });
    };

    const issues = {
        name: draft.name.trim() ? null : 'Give the form a name.',
        title: draft.title.trim() ? null : 'Enter the heading visitors see.',
        submitLabel: draft.submitLabel.trim() ? null : 'Enter the button label.',
        leadSource: draft.leadSource ? null : 'Pick the Lead Source of its leads.',
        owner: draft.owner ? null : 'Pick who gets its leads.',
        consentText: askConsent && !draft.consentText.trim() ? 'Enter what the visitor agrees to.' : null,
    };
    const valid = Object.values(issues).every((v) => !v) && missing.length === 0;
    const show = (key: keyof typeof issues) => (touched ? issues[key] : null);

    const submit = async () => {
        setTouched(true);
        if (!valid) return;
        setError(null);
        try {
            await onSave({
                ...draft,
                name: draft.name.trim(),
                title: draft.title.trim(),
                intro: draft.intro.trim(),
                submitLabel: draft.submitLabel.trim(),
                successMessage: draft.successMessage.trim(),
                consentText: askConsent ? draft.consentText.trim() : '',
            });
        } catch (err) {
            setError(errorMessage(err));
        }
    };

    const ownerOption = users.find((u) => u.username.toLowerCase() === draft.owner.toLowerCase()) ?? null;
    const sourceOptions = draft.leadSource && !sources.includes(draft.leadSource) ? [draft.leadSource, ...sources] : sources;

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{form ? 'Edit web form' : 'Add web form'}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
                <TextField
                    label="Form name"
                    size="small"
                    required
                    value={draft.name}
                    onChange={(e) => set({ name: e.target.value })}
                    error={Boolean(show('name'))}
                    helperText={show('name') ?? 'For you: the list, the submissions log and the lead’s remarks. e.g. Website contact form'}
                    slotProps={{ htmlInput: { maxLength: 120 } }}
                    sx={inputSx}
                />

                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Typography sx={{ ...labelSx, mb: 0 }}>What visitors see</Typography>
                    <TextField
                        label="Heading"
                        size="small"
                        required
                        value={draft.title}
                        onChange={(e) => set({ title: e.target.value })}
                        error={Boolean(show('title'))}
                        helperText={show('title')}
                        slotProps={{ htmlInput: { maxLength: 150 } }}
                        sx={inputSx}
                    />
                    <LongTextInput label="Text under the heading (optional)" inputLabel="Text under the heading" value={draft.intro} onChange={(intro) => set({ intro })} />
                </Box>

                <Box>
                    <Typography sx={labelSx}>Fields</Typography>
                    <Typography sx={{ ...smallText, mb: 1 }}>
                        Lead fields as the Form Builder names them, and Message (it goes into the lead&apos;s Description). Name is always asked first.
                    </Typography>
                    <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        {draft.fields.map((spec, i) => {
                            const def = byKey.get(spec.key);
                            const isName = spec.key === WEB_FORM_NAME_KEY;
                            return (
                                <Box
                                    component="li"
                                    key={spec.key}
                                    sx={{
                                        listStyle: 'none',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 1,
                                        flexWrap: 'wrap',
                                        px: 1.25,
                                        py: 0.75,
                                        borderRadius: '10px',
                                        border: '1px solid',
                                        borderColor: def ? 'var(--mui-palette-border-main)' : 'var(--mui-palette-error-softBorder)',
                                        backgroundColor: def ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-error-soft)',
                                        minWidth: 0,
                                    }}
                                >
                                    <Box sx={{ flex: '1 1 180px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                        <Typography sx={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{def?.label ?? spec.key}</Typography>
                                        {def ? <Typography sx={smallText}>{TYPE_LABELS[def.type] ?? def.type}</Typography> : <Badge tone="neutral">No longer available: remove it</Badge>}
                                        {def?.custom && <Badge tone="custom">Custom</Badge>}
                                    </Box>
                                    <FormControlLabel
                                        sx={{ mr: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } }}
                                        control={<Checkbox size="small" checked={isName || spec.required} disabled={isName} onChange={(e) => setField(i, e.target.checked)} />}
                                        label="Required"
                                    />
                                    {!isName && (
                                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                                            <Tooltip title="Move up">
                                                <span>
                                                    <IconButton aria-label={`Move ${def?.label ?? spec.key} up`} sx={iconButtonSx} disabled={i <= 1} onClick={() => moveField(i, -1)}>
                                                        <ArrowUpwardRoundedIcon fontSize="small" />
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                            <Tooltip title="Move down">
                                                <span>
                                                    <IconButton aria-label={`Move ${def?.label ?? spec.key} down`} sx={iconButtonSx} disabled={i === draft.fields.length - 1} onClick={() => moveField(i, 1)}>
                                                        <ArrowDownwardRoundedIcon fontSize="small" />
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                            <Tooltip title="Remove">
                                                <IconButton aria-label={`Remove ${def?.label ?? spec.key}`} sx={deleteIconButtonSx} onClick={() => removeField(i)}>
                                                    <CloseRoundedIcon fontSize="small" />
                                                </IconButton>
                                            </Tooltip>
                                        </Box>
                                    )}
                                </Box>
                            );
                        })}
                    </Box>
                    <Autocomplete
                        size="small"
                        sx={{ mt: 1, maxWidth: { sm: 420 } }}
                        options={addable}
                        value={null}
                        blurOnSelect
                        disabled={draft.fields.length >= WEB_FORM_MAX_FIELDS}
                        getOptionLabel={(f) => f.label}
                        groupBy={(f) => (f.custom ? 'Custom lead fields' : 'Lead fields')}
                        onChange={(_, option) => addField(option)}
                        renderInput={(params) => <TextField {...params} label="Add a field" sx={inputSx} />}
                    />
                </Box>

                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 2fr)' } }}>
                    <TextField
                        label="Button label"
                        size="small"
                        required
                        value={draft.submitLabel}
                        onChange={(e) => set({ submitLabel: e.target.value })}
                        error={Boolean(show('submitLabel'))}
                        helperText={show('submitLabel')}
                        slotProps={{ htmlInput: { maxLength: 40 } }}
                        sx={inputSx}
                    />
                    <LongTextInput
                        label="Thank-you message (optional)"
                        inputLabel="Thank-you message"
                        value={draft.successMessage}
                        onChange={(successMessage) => set({ successMessage })}
                        placeholder={meta.defaultSuccessMessage}
                        helperText="Shown after sending. Left empty, visitors see the text in grey."
                    />
                </Box>

                <Box>
                    <Typography sx={labelSx}>Where its leads go</Typography>
                    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        <TextField
                            select
                            label="Lead Source"
                            size="small"
                            required
                            value={draft.leadSource}
                            onChange={(e) => set({ leadSource: e.target.value })}
                            error={Boolean(show('leadSource'))}
                            helperText={show('leadSource') ?? (draft.leadSource && !sources.includes(draft.leadSource) ? 'This option was removed: pick another.' : undefined)}
                            sx={inputSx}
                        >
                            {sourceOptions.map((s) => (
                                <MenuItem key={s} value={s}>
                                    {s}
                                </MenuItem>
                            ))}
                        </TextField>
                        <Autocomplete
                            size="small"
                            options={users}
                            value={ownerOption}
                            getOptionLabel={(u) => u.name || u.username}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            onChange={(_, u) => set({ owner: u?.username ?? '' })}
                            renderInput={(params) => (
                                <TextField
                                    {...params}
                                    label="Leads go to"
                                    required
                                    error={Boolean(show('owner')) || (Boolean(draft.owner) && !ownerOption)}
                                    helperText={show('owner') ?? (draft.owner && !ownerOption ? 'This person is no longer active: pick someone else.' : 'With auto-assignment on, its rules decide and this person gets what they leave.')}
                                    sx={inputSx}
                                />
                            )}
                        />
                    </Box>
                </Box>

                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <Typography sx={{ ...labelSx, mb: 0 }}>Consent and follow-up</Typography>
                    <SwitchRow checked={askConsent} onChange={setAskConsent} label="Ask for consent" hint="A tick box visitors must tick to send the form. Its text is kept with each submission." />
                    {askConsent && (
                        <LongTextInput
                            label="Consent text"
                            inputLabel="Consent text"
                            required
                            value={draft.consentText}
                            onChange={(consentText) => set({ consentText })}
                            placeholder="I agree that the company may contact me about my enquiry."
                            error={show('consentText') ?? undefined}
                        />
                    )}
                    <SwitchRow
                        checked={draft.sendThankYou}
                        onChange={(sendThankYou) => set({ sendThankYou })}
                        label="Email a thank-you"
                        hint="When the visitor gives an email address, they get the Web form thank-you email (its wording is on Admin › Email › Templates)."
                    />
                    <SwitchRow checked={draft.isActive} onChange={(isActive) => set({ isActive })} label="Form is live" hint="Off: the page and the embedded form say the form isn’t available." />
                </Box>

                {missing.length > 0 && <Alert severity="warning">Some fields are no longer available in the Form Builder. Remove them to save.</Alert>}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={saving} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void submit()} disabled={saving} sx={primaryButtonSx}>
                    {saving ? 'Saving…' : form ? 'Save form' : 'Add form'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
