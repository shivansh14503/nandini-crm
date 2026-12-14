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
    MenuItem,
    TextField,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import { keyedOption } from '@/components/common/keyedOption';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { SectionCard } from '@/components/forms/SectionCard';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { ConditionBuilder } from '@/components/settings/conditions/ConditionBuilder';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/settings/workflows/workflowUi';
import { validateConditions, type ConditionGroup, type ConditionOption } from '@/lib/conditions/conditions';
import { getCrmUsers } from '@/services/masterData.store';
import { sortByUserTier, userOptionRow, userTierGroup, withUserRoleTag } from '@/components/common/UserRoleTag';
import { MAX_PAUSE_STATUSES, MAX_TARGET_MINUTES, type SlaPolicy, type SlaPolicyInput, type SlaPolicyOptions } from '@/types/sla.types';
import type { CrmUser } from '@/types/user.types';
import { durationDraftOf, minutesOfDraft, type DurationDraft } from './slaPolicyUi';

interface Draft {
    name: string;
    description: string;
    isActive: boolean;
    conditions: ConditionGroup;
    firstResponse: DurationDraft;
    resolution: DurationDraft;
    pauseStatuses: string[];
    escalateTo: string | null;
    escalatePriority: string;
}

function draftOf(policy: SlaPolicy | null, options: SlaPolicyOptions): Draft {
    if (!policy) {
        // Waiting for the customer stops the clock by default, when that status exists.
        const waiting = options.statuses.find((s) => /pending|waiting/i.test(s.value));
        return {
            name: '',
            description: '',
            isActive: true,
            conditions: { match: 'all', conditions: [] },
            firstResponse: { hours: '1', minutes: '' },
            resolution: { hours: '8', minutes: '' },
            pauseStatuses: waiting ? [waiting.value] : [],
            escalateTo: null,
            escalatePriority: '',
        };
    }
    return {
        name: policy.name,
        description: policy.description ?? '',
        isActive: policy.isActive,
        conditions: policy.conditions,
        firstResponse: durationDraftOf(policy.firstResponseMinutes),
        resolution: durationDraftOf(policy.resolutionMinutes),
        pauseStatuses: policy.pauseStatuses,
        escalateTo: policy.escalateTo,
        escalatePriority: policy.escalatePriority ?? '',
    };
}

const userLabel = (u: CrmUser) => (u.status && u.status !== 'Active' ? `${u.name || u.username} (inactive)` : u.name || u.username);
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <SectionCard label={title} noGap contentSx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {children}
    </SectionCard>
);

interface DurationFieldProps {
    label: string;
    value: DurationDraft;
    issue: string | null;
    helperText: string;
    onChange: (next: DurationDraft) => void;
}

/** A target in business hours and minutes; both empty = no target. */
function DurationField({ label, value, issue, helperText, onChange }: DurationFieldProps) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.75 }}>{label}</Typography>
            <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
                <TextField
                    size="small"
                    type="number"
                    label="Hours"
                    value={value.hours}
                    onChange={(e) => onChange({ ...value, hours: e.target.value })}
                    error={Boolean(issue)}
                    slotProps={{ htmlInput: { min: 0, max: MAX_TARGET_MINUTES / 60 } }}
                    sx={inputSx}
                />
                <TextField
                    size="small"
                    type="number"
                    label="Minutes"
                    value={value.minutes}
                    onChange={(e) => onChange({ ...value, minutes: e.target.value })}
                    error={Boolean(issue)}
                    slotProps={{ htmlInput: { min: 0, max: 59 } }}
                    sx={inputSx}
                />
            </Box>
            <Typography sx={{ ...hintSx, mt: 0.5, color: issue ? 'var(--mui-palette-error-main)' : hintSx.color }}>{issue ?? helperText}</Typography>
        </Box>
    );
}

interface SlaPolicyDialogProps {
    /** The policy being edited; null adds one. */
    policy: SlaPolicy | null;
    options: SlaPolicyOptions;
    saving: boolean;
    onSave: (input: SlaPolicyInput) => Promise<void>;
    onClose: () => void;
}

/**
 * Add or edit an SLA policy (AUT-04): the tickets it covers, the first response and resolution times in business
 * hours, the statuses that pause the clock, and what a breach does. Full screen on phones.
 */
export function SlaPolicyDialog({ policy, options, saving, onSave, onClose }: SlaPolicyDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [draft, setDraft] = useState<Draft>(() => draftOf(policy, options));
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const users = useMemo(() => getCrmUsers().filter((u) => u.listed !== false), []);
    // Grouped Admins, Managers, Team, each with its role tag (CRM-500).
    const activeUsers = useMemo(() => sortByUserTier(users.filter((u) => u.status === 'Active')), [users]);

    const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

    // ── Checks ──
    const nameIssue = draft.name.trim() ? null : 'Give the policy a name.';
    const conditionIssues = useMemo(() => {
        const out: Record<string, string> = {};
        for (const p of validateConditions(draft.conditions, options.fields)) if (p.path.length > 0 && out[p.path[0]] === undefined) out[p.path[0]] = p.message;
        return out;
    }, [draft.conditions, options.fields]);
    const firstResponse = minutesOfDraft(draft.firstResponse);
    const resolution = minutesOfDraft(draft.resolution);
    const timeIssue = `Enter a time from 1 minute to ${MAX_TARGET_MINUTES / 60} hours (minutes 0 to 59), or leave both empty.`;
    const firstIssue = firstResponse === undefined ? timeIssue : firstResponse !== null && resolution && firstResponse > resolution ? 'The first response time can’t be longer than the resolution time.' : null;
    const resolutionIssue = resolution === undefined ? timeIssue : firstResponse === null && resolution === null ? 'Set a first response time, a resolution time, or both.' : null;
    const valid = !nameIssue && !firstIssue && !resolutionIssue && Object.keys(conditionIssues).length === 0;

    const submit = async () => {
        setTouched(true);
        if (!valid || firstResponse === undefined || resolution === undefined) return;
        setError(null);
        try {
            await onSave({
                name: draft.name.trim(),
                description: draft.description.trim() ? draft.description : null,
                isActive: draft.isActive,
                conditions: draft.conditions,
                firstResponseMinutes: firstResponse,
                resolutionMinutes: resolution,
                pauseStatuses: draft.pauseStatuses,
                escalateTo: draft.escalateTo,
                escalatePriority: draft.escalatePriority || null,
            });
        } catch (err) {
            setError(errorMessage(err));
        }
    };

    const chosenStatuses = draft.pauseStatuses.map((v) => options.statuses.find((o) => o.value.toLowerCase() === v.toLowerCase()) ?? { value: v, label: v });
    const escalateUser = users.find((u) => u.username.toLowerCase() === (draft.escalateTo ?? '').toLowerCase()) ?? null;

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{policy ? 'Edit SLA policy' : 'Add SLA policy'}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <Section title="Policy">
                    <TextField
                        size="small"
                        label="Name"
                        value={draft.name}
                        onChange={(e) => set({ name: e.target.value })}
                        error={touched && Boolean(nameIssue)}
                        helperText={touched && nameIssue ? nameIssue : 'Shown on the ticket, for example "Urgent tickets" or "AMC customers".'}
                        slotProps={{ htmlInput: { maxLength: 120 } }}
                        sx={inputSx}
                        autoFocus={!policy}
                    />
                    <LongTextInput label="Description" inputLabel="Description" value={draft.description} onChange={(description) => set({ description })} size="small" />
                </Section>

                <Section title="Which tickets it covers">
                    <ConditionBuilder
                        value={draft.conditions}
                        onChange={(conditions) => set({ conditions })}
                        fields={options.fields}
                        issues={touched ? conditionIssues : {}}
                        emptyText="No conditions: every ticket is covered."
                    />
                    <Typography sx={hintSx}>
                        A ticket follows the first policy (from the top of the list) whose conditions it meets, checked each time it is saved while open. Contract Type
                        reads the contracts of the ticket&apos;s organization that are running today.
                    </Typography>
                </Section>

                <Section title="Times">
                    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        <DurationField
                            label="First response within"
                            value={draft.firstResponse}
                            issue={touched ? firstIssue : null}
                            helperText="Met when the ticket's status first moves on from New. Empty: no first response target."
                            onChange={(firstResponse) => set({ firstResponse })}
                        />
                        <DurationField
                            label="Resolution within"
                            value={draft.resolution}
                            issue={touched ? resolutionIssue : null}
                            helperText="Met when the ticket is Resolved or Closed. Empty: no resolution target."
                            onChange={(resolution) => set({ resolution })}
                        />
                    </Box>
                    <Autocomplete
                        multiple
                        size="small"
                        options={options.statuses}
                        value={chosenStatuses}
                        getOptionLabel={(o: ConditionOption) => o.label}
                        isOptionEqualToValue={(a, b) => a.value.toLowerCase() === b.value.toLowerCase()}
                        getOptionDisabled={() => draft.pauseStatuses.length >= MAX_PAUSE_STATUSES}
                        renderOption={(props, o) => keyedOption(props, o.value, o.label)}
                        onChange={(_, list) => set({ pauseStatuses: list.map((o) => o.value) })}
                        renderInput={(params) => (
                            <TextField {...params} label="Pause the clock while the status is" helperText="For example while waiting for the customer. Empty: the clock never pauses." sx={inputSx} />
                        )}
                    />
                    <Typography sx={hintSx}>
                        Times run only in the company&apos;s business hours and skip holidays. A ticket that is reopened carries on from where its clock stopped.
                    </Typography>
                </Section>

                <Section title="When the time is missed">
                    <Typography sx={hintSx}>
                        At 75% of a time, and again when it is missed, the person assigned, the team&apos;s lead and the assignee&apos;s manager are notified. On the
                        first miss the ticket can also be handed to someone and its priority raised.
                    </Typography>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        <Autocomplete
                            size="small"
                            options={activeUsers}
                            value={escalateUser}
                            getOptionLabel={userLabel}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            groupBy={(u) => userTierGroup(u)}
                            renderOption={(props, o) => userOptionRow(props, o.username, userLabel(o), o)}
                            onChange={(_, u) => set({ escalateTo: u?.username ?? null })}
                            renderInput={(params) => <TextField {...withUserRoleTag(params, escalateUser)} label="Reassign to" helperText="Empty: the ticket stays with its assignee." sx={inputSx} />}
                        />
                        <TextField
                            select
                            size="small"
                            label="Set priority to"
                            value={draft.escalatePriority}
                            onChange={(e) => set({ escalatePriority: e.target.value })}
                            helperText="Empty: the priority stays."
                            sx={inputSx}
                        >
                            <MenuItem value="">
                                <em>Keep the priority</em>
                            </MenuItem>
                            {options.priorities.map((p) => (
                                <MenuItem key={p.value} value={p.value}>
                                    {p.label}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                </Section>

                {touched && !valid && <Alert severity="warning">Some settings above need fixing before the policy can be saved.</Alert>}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <FormControlLabel
                    sx={{ mr: 'auto', '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }}
                    control={<Checkbox size="small" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} />}
                    label="Policy is on"
                />
                <Button variant="outlined" onClick={onClose} disabled={saving} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void submit()} disabled={saving} sx={primaryButtonSx}>
                    {saving ? 'Saving…' : policy ? 'Save policy' : 'Add policy'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
