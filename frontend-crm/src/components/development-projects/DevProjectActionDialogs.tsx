'use client';

import React, { useState } from 'react';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    FormHelperText,
    Radio,
    RadioGroup,
    TextField,
    Typography,
} from '@mui/material';

import { LongTextInput } from '@/components/forms/LongTextInput';
import { RhfFileList, RhfTextField } from '@/components/forms/rhf';
import { fieldSx } from '@/components/forms/FormField';
import {
    developmentProjectService,
    type SendVersionPayload,
} from '@/services/developmentProject.service';
import { useDevProjectAction } from '@/hooks/queries/useDevelopmentProjects';
import {
    VERSION_FILE_FIELDS,
    type DevelopmentProject,
    type DevelopmentProjectVersion,
} from '@/types/developmentProject.types';
import { sendVersionFormSchema, testVersionFormSchema, type SendVersionFormValues, type TestVersionFormValues } from '@/validations';
import { localToday } from '@/utils/pastDates';
import { dangerButtonSx, dialogHintSx, dialogPaperSx, dialogTitleSx, outlinedButtonSx, primaryButtonSx } from './devProjectUi';

/** What a dialog reports when it is done: a message for the toast. */
export type DevProjectNotify = (message: string, severity?: 'success' | 'error') => void;

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

function DialogShell({
    open,
    title,
    hint,
    onClose,
    busy,
    error,
    submitLabel,
    onSubmit,
    danger,
    maxWidth = 'sm',
    children,
}: {
    open: boolean;
    title: string;
    hint?: React.ReactNode;
    onClose: () => void;
    busy: boolean;
    error: string | null;
    submitLabel: string;
    onSubmit: () => void;
    danger?: boolean;
    maxWidth?: 'xs' | 'sm' | 'md';
    children: React.ReactNode;
}) {
    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth={maxWidth} slotProps={{ paper: { sx: dialogPaperSx } }}>
            <DialogTitle sx={dialogTitleSx}>{title}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                {hint && <Typography sx={dialogHintSx}>{hint}</Typography>}
                {children}
                {error && (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={onClose} disabled={busy} sx={outlinedButtonSx}>
                    Cancel
                </Button>
                <Button onClick={onSubmit} disabled={busy} variant="contained" sx={danger ? dangerButtonSx : primaryButtonSx}>
                    {busy ? 'Saving...' : submitLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

// ── Send version (developer) ──────────────────────────────────────────────────

/**
 * The developer's new version: a comment, the requirement lines it delivers (lines a waiting version delivered start
 * ticked, as the new version replaces it), whether it is the final version, the TCP file and optional screenshots and
 * documentation.
 */
export function SendVersionDialog({ project, open, onClose, onNotify }: { project: DevelopmentProject; open: boolean; onClose: () => void; onNotify: DevProjectNotify }) {
    const openLines = project.requirements.filter((r) => r.status !== 'Done');
    const methods = useForm<SendVersionFormValues>({
        resolver: zodResolver(sendVersionFormSchema),
        defaultValues: {
            comment: '',
            isFinal: false,
            requirementIds: openLines.filter((r) => r.status === 'Delivered').map((r) => r.id),
            tcpFiles: [],
            screenshotFiles: [],
            documentFiles: [],
        },
    });
    const [error, setError] = useState<string | null>(null);
    const action = useDevProjectAction(project.id, (payload: SendVersionPayload) => developmentProjectService.sendVersion(project.id, payload));

    const submit = methods.handleSubmit(async (values) => {
        setError(null);
        try {
            const payload: SendVersionPayload = {
                comment: values.comment,
                isFinal: values.isFinal,
                requirementIds: values.requirementIds,
                tcpFiles: values.tcpFiles.map((f) => f.id),
                screenshotFiles: values.screenshotFiles.map((f) => f.id),
                documentFiles: values.documentFiles.map((f) => f.id),
            };
            await action.mutateAsync(payload);
            onNotify(values.isFinal ? 'Final version sent for testing.' : 'Version sent for testing.');
            onClose();
        } catch (err) {
            setError(errorText(err, 'The version could not be sent.'));
        }
    });

    return (
        <DialogShell
            open={open}
            title="Send version"
            hint="Support gets this version to test. Tick the requirement lines it delivers."
            onClose={onClose}
            busy={action.isPending}
            error={error}
            submitLabel="Send version"
            onSubmit={submit}
            maxWidth="md"
        >
            <FormProvider {...methods}>
                <RhfTextField<SendVersionFormValues> name="comment" label="Comment" required multiline placeholder="What this version does, what changed..." />
                {openLines.length > 0 && (
                    <Controller
                        control={methods.control}
                        name="requirementIds"
                        render={({ field }) => (
                            <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.5 }}>Delivers</Typography>
                                <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                                    {openLines.map((line) => (
                                        <FormControlLabel
                                            key={line.id}
                                            sx={{ alignItems: 'flex-start', m: 0, minWidth: 0, '& .MuiFormControlLabel-label': { fontSize: '0.85rem', pt: '9px', overflowWrap: 'anywhere' } }}
                                            control={
                                                <Checkbox
                                                    size="small"
                                                    checked={field.value.includes(line.id)}
                                                    onChange={(e) => field.onChange(e.target.checked ? [...field.value, line.id] : field.value.filter((v) => v !== line.id))}
                                                />
                                            }
                                            label={line.text}
                                        />
                                    ))}
                                </Box>
                            </Box>
                        )}
                    />
                )}
                <Controller
                    control={methods.control}
                    name="isFinal"
                    render={({ field }) => (
                        <FormControlLabel
                            sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '0.85rem', fontWeight: 600 } }}
                            control={<Checkbox size="small" checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                            label="This is the final version"
                        />
                    )}
                />
                {VERSION_FILE_FIELDS.map((f) => (
                    <RhfFileList<SendVersionFormValues> key={f.key} name={f.key} label={f.label} hint={f.hint} module="development-projects" required={f.key === 'tcpFiles'} fieldSize="full" />
                ))}
            </FormProvider>
        </DialogShell>
    );
}

// ── Test a version (Support) ──────────────────────────────────────────────────

/** Support's test result of the version waiting for it: Passed, or Issues found with notes; files optional. */
export function TestVersionDialog({
    project,
    version,
    open,
    onClose,
    onNotify,
}: {
    project: DevelopmentProject;
    version: DevelopmentProjectVersion;
    open: boolean;
    onClose: () => void;
    onNotify: DevProjectNotify;
}) {
    const methods = useForm<TestVersionFormValues>({ resolver: zodResolver(testVersionFormSchema), defaultValues: { result: undefined, notes: '', files: [] } });
    const [error, setError] = useState<string | null>(null);
    const action = useDevProjectAction(project.id, (values: TestVersionFormValues) =>
        developmentProjectService.testVersion(project.id, version.id, { result: values.result, notes: values.notes || undefined, files: values.files.map((f) => f.id) })
    );

    const submit = methods.handleSubmit(async (values) => {
        setError(null);
        try {
            await action.mutateAsync(values);
            onNotify(values.result === 'Passed' ? `Version ${version.versionNumber} passed.` : `Version ${version.versionNumber} sent back to the developer.`);
            onClose();
        } catch (err) {
            setError(errorText(err, 'The test result could not be saved.'));
        }
    });

    return (
        <DialogShell
            open={open}
            title={`Test version ${version.versionNumber}${version.isFinal ? ' (final)' : ''}`}
            hint="Download its files from the Versions tab, test it in Tally, then record the result."
            onClose={onClose}
            busy={action.isPending}
            error={error}
            submitLabel="Save result"
            onSubmit={submit}
        >
            <FormProvider {...methods}>
                <Controller
                    control={methods.control}
                    name="result"
                    render={({ field, fieldState }) => (
                        <Box>
                            <RadioGroup row value={field.value ?? ''} onChange={(e) => field.onChange(e.target.value)} sx={{ gap: 2 }}>
                                <FormControlLabel value="Passed" control={<Radio size="small" />} label="Passed" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.88rem', fontWeight: 600 } }} />
                                <FormControlLabel value="Issues found" control={<Radio size="small" />} label="Issues found" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.88rem', fontWeight: 600 } }} />
                            </RadioGroup>
                            {fieldState.error && <FormHelperText error>{fieldState.error.message}</FormHelperText>}
                        </Box>
                    )}
                />
                <RhfTextField<TestVersionFormValues> name="notes" label="Testing Notes" multiline placeholder="What you tested, what is wrong..." />
                <RhfFileList<TestVersionFormValues> name="files" label="Files" hint="Error screenshots, updated sample data" module="development-projects" fieldSize="full" />
            </FormProvider>
        </DialogShell>
    );
}

// ── Mark deployed (Support) ───────────────────────────────────────────────────

export function DeployDialog({ project, open, onClose, onNotify }: { project: DevelopmentProject; open: boolean; onClose: () => void; onNotify: DevProjectNotify }) {
    const today = localToday();
    const [deployedOn, setDeployedOn] = useState(today);
    const [notes, setNotes] = useState('');
    const [error, setError] = useState<string | null>(null);
    const action = useDevProjectAction(project.id, () => developmentProjectService.deploy(project.id, { deployedOn, notes: notes.trim() || undefined }));
    const future = deployedOn > today;

    const submit = async () => {
        if (!deployedOn || future) return;
        setError(null);
        try {
            await action.mutateAsync(undefined);
            onNotify('Project marked deployed.');
            onClose();
        } catch (err) {
            setError(errorText(err, 'The project could not be marked deployed.'));
        }
    };

    return (
        <DialogShell
            open={open}
            title="Mark deployed"
            hint="The final version is installed at the customer. The creator can then close the project."
            onClose={onClose}
            busy={action.isPending}
            error={error}
            submitLabel="Mark deployed"
            onSubmit={submit}
            maxWidth="xs"
        >
            <TextField
                type="date"
                size="small"
                label="Deployed On"
                required
                value={deployedOn}
                onChange={(e) => setDeployedOn(e.target.value)}
                error={future || !deployedOn}
                helperText={future ? 'Deployed On cannot be in the future.' : !deployedOn ? 'Deployed On is required.' : undefined}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
                sx={fieldSx}
            />
            <LongTextInput label="Deployment Notes" inputLabel="Deployment Notes" value={notes} onChange={setNotes} placeholder="Where and how it was installed..." />
        </DialogShell>
    );
}

// ── On Hold / Cancel (Support) ────────────────────────────────────────────────

/** Put On Hold or Cancel the project, with a required reason. */
export function ReasonDialog({
    project,
    kind,
    open,
    onClose,
    onNotify,
}: {
    project: DevelopmentProject;
    kind: 'hold' | 'cancel';
    open: boolean;
    onClose: () => void;
    onNotify: DevProjectNotify;
}) {
    const [reason, setReason] = useState('');
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const action = useDevProjectAction(project.id, () =>
        kind === 'hold' ? developmentProjectService.hold(project.id, reason.trim()) : developmentProjectService.cancel(project.id, reason.trim())
    );
    const missing = !reason.trim();

    const submit = async () => {
        setTouched(true);
        if (missing) return;
        setError(null);
        try {
            await action.mutateAsync(undefined);
            onNotify(kind === 'hold' ? 'Project put on hold.' : 'Project cancelled.');
            onClose();
        } catch (err) {
            setError(errorText(err, kind === 'hold' ? 'The project could not be put on hold.' : 'The project could not be cancelled.'));
        }
    };

    return (
        <DialogShell
            open={open}
            title={kind === 'hold' ? 'Put on hold' : 'Cancel project'}
            hint={
                kind === 'hold'
                    ? 'The customer paused the project. Nothing can be sent or tested until you resume it.'
                    : 'The customer dropped the project. A cancelled project is read only and cannot be restarted.'
            }
            onClose={onClose}
            busy={action.isPending}
            error={error}
            submitLabel={kind === 'hold' ? 'Put on hold' : 'Cancel project'}
            onSubmit={submit}
            danger={kind === 'cancel'}
            maxWidth="xs"
        >
            <LongTextInput
                label="Reason"
                inputLabel="Reason"
                required
                autoFocus
                value={reason}
                onChange={setReason}
                placeholder={kind === 'hold' ? 'Why the customer paused it...' : 'Why the customer dropped it...'}
                error={touched && missing ? 'Reason is required.' : undefined}
            />
        </DialogShell>
    );
}
