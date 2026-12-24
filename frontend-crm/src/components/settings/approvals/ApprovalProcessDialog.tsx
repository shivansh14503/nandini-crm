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
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { keyedOption } from '@/components/common/keyedOption';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { SectionCard } from '@/components/forms/SectionCard';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { ConditionBuilder } from '@/components/settings/conditions/ConditionBuilder';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { DragHandle, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { hintSx, moduleTitle, recordNounOf } from '@/components/settings/workflows/workflowUi';
import { validateConditions, type ConditionGroup } from '@/lib/conditions/conditions';
import { getCrmUsers } from '@/services/masterData.store';
import {
    MAX_STEPS,
    MAX_STEP_GROUPS,
    MAX_STEP_ROLES,
    MAX_STEP_USERS,
    MAX_WAIT_HOURS,
    MODULE_HOLDS,
    STEP_MODES,
    WHEN_NOBODY,
    type ApprovalModule,
    type ApprovalOptions,
    type ApprovalProcess,
    type ApprovalProcessInput,
    type ApprovalStep,
    type HoldAction,
    type StepMode,
    type WhenNobody,
} from '@/types/approval.types';
import { stepAsksOne } from '@/components/approvals/approvalUi';
import type { CrmUser } from '@/types/user.types';

/** A step as the editor holds it; `key` identifies the row while dragging. */
type DraftStep = ApprovalStep & { key: string };

interface Draft {
    name: string;
    description: string;
    isActive: boolean;
    conditions: ConditionGroup;
    steps: DraftStep[];
    /** Hours as typed; empty: never. */
    reminderHours: string;
    escalateHours: string;
    escalateTo: string | null;
    fallbackApprover: string | null;
    whenNobody: WhenNobody;
    exemptAdmins: boolean;
    holds: HoldAction[];
}

const STEP_MODE_LABELS: Record<StepMode, string> = { any: 'Any one of them (OR)', all: 'All of them (AND)' };
const STEP_MODE_HINTS: Record<StepMode, string> = {
    any: 'The first approval from any of them approves the step; the others are no longer asked.',
    all: 'Everyone asked must approve before the request moves on.',
};
const WHEN_NOBODY_LABELS: Record<WhenNobody, string> = { admins: 'Ask the approvals admins', skip: 'Skip the step' };
const WHEN_NOBODY_HINTS: Record<WhenNobody, string> = {
    admins: 'Everyone who can manage Approvals (Automation admin area) is asked. If even they can’t be asked, the request is rejected, never approved by itself.',
    skip: 'The step is passed over and shown as skipped. A request whose every step is skipped is approved with a note saying so.',
};

/** What each hold stops, as the tick box reads. */
const HOLD_LABELS: Record<HoldAction, string> = {
    pdf: 'Download or print its PDF',
    email: 'Email it to the customer',
    convert: 'Convert the lead',
    closedWon: 'Close it as Closed Won',
    quoteStage: 'Move its Quote Stage on to Negotiation or Confirmed (with its opportunity’s Sales Stage)',
};

let nextKey = 0;
const stepKey = (): string => `s${++nextKey}`;
const newStep = (): DraftStep => ({ key: stepKey(), manager: true, users: [], roleIds: [], groupIds: [], mode: 'any' });

function draftOf(module: ApprovalModule, process: ApprovalProcess | null): Draft {
    if (!process) {
        return {
            name: '',
            description: '',
            isActive: true,
            conditions: { match: 'all', conditions: [] },
            steps: [newStep()],
            reminderHours: '',
            escalateHours: '',
            escalateTo: null,
            fallbackApprover: null,
            whenNobody: 'admins',
            exemptAdmins: false,
            holds: [...MODULE_HOLDS[module]],
        };
    }
    return {
        name: process.name,
        description: process.description ?? '',
        isActive: process.isActive,
        conditions: process.conditions,
        steps: process.steps.map((s) => ({ ...s, key: stepKey() })),
        reminderHours: process.reminderHours === null ? '' : String(process.reminderHours),
        escalateHours: process.escalateHours === null ? '' : String(process.escalateHours),
        escalateTo: process.escalateTo,
        fallbackApprover: process.fallbackApprover,
        whenNobody: process.whenNobody,
        exemptAdmins: process.exemptAdmins,
        holds: process.holds,
    };
}

/** Typed hours → the number, null for "never", or undefined when it isn't a whole number of hours in range. */
function hoursOf(text: string): number | null | undefined {
    if (!text.trim()) return null;
    const n = Number(text);
    return Number.isInteger(n) && n >= 1 && n <= MAX_WAIT_HOURS ? n : undefined;
}

function stepIssue(step: ApprovalStep): string | null {
    if (!step.manager && step.users.length === 0 && step.roleIds.length === 0 && step.groupIds.length === 0) return "Pick who approves this step: the requester's manager, people, roles or groups.";
    return null;
}

const userLabel = (u: CrmUser) => (u.status && u.status !== 'Active' ? `${u.name || u.username} (inactive)` : u.name || u.username);
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <SectionCard label={title} noGap contentSx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {children}
    </SectionCard>
);

interface PersonPickerProps {
    label: string;
    helperText: string;
    value: string | null;
    users: readonly CrmUser[];
    onChange: (username: string | null) => void;
}

/** One optional person, by username. A person who has left stays shown as "(inactive)" until changed. */
function PersonPicker({ label, helperText, value, users, onChange }: PersonPickerProps) {
    const active = useMemo(() => users.filter((u) => u.status === 'Active'), [users]);
    const chosen = users.find((u) => u.username.toLowerCase() === (value ?? '').toLowerCase()) ?? null;
    return (
        <Autocomplete
            size="small"
            options={active}
            value={chosen}
            getOptionLabel={userLabel}
            isOptionEqualToValue={(a, b) => a.username === b.username}
            renderOption={(props, o) => keyedOption(props, o.username, userLabel(o))}
            onChange={(_, u) => onChange(u?.username ?? null)}
            renderInput={(params) => <TextField {...params} label={label} helperText={helperText} sx={inputSx} />}
            sx={{ width: '100%', maxWidth: 420 }}
        />
    );
}

interface StepEditorProps {
    step: DraftStep;
    options: ApprovalOptions;
    users: readonly CrmUser[];
    issue: string | null;
    onChange: (next: DraftStep) => void;
}

/**
 * Who a step asks (any mix of the requester's manager, people, roles and groups: all are asked at once) and whether
 * one approval from any of them is enough (OR) or everyone must approve (AND).
 */
function StepEditor({ step, options, users, issue, onChange }: StepEditorProps) {
    const active = useMemo(() => users.filter((u) => u.status === 'Active'), [users]);
    const chosenUsers = step.users.map((name) => users.find((u) => u.username.toLowerCase() === name.toLowerCase())).filter((u): u is CrmUser => Boolean(u));
    const one = stepAsksOne(step);
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            <FormControlLabel
                sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }}
                control={<Checkbox size="small" checked={step.manager} onChange={(e) => onChange({ ...step, manager: e.target.checked })} />}
                label="The requester's manager (Reports To)"
            />
            <Autocomplete
                multiple
                size="small"
                options={active}
                value={chosenUsers}
                getOptionLabel={userLabel}
                isOptionEqualToValue={(a, b) => a.username === b.username}
                getOptionDisabled={() => step.users.length >= MAX_STEP_USERS}
                renderOption={(props, o) => keyedOption(props, o.username, userLabel(o))}
                onChange={(_, list) => onChange({ ...step, users: list.map((u) => u.username) })}
                renderInput={(params) => <TextField {...params} label="People" sx={inputSx} />}
            />
            <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                <Autocomplete
                    multiple
                    size="small"
                    options={options.roles}
                    value={options.roles.filter((r) => step.roleIds.includes(r.id))}
                    getOptionLabel={(r) => r.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    getOptionDisabled={() => step.roleIds.length >= MAX_STEP_ROLES}
                    renderOption={(props, r) => keyedOption(props, r.id, r.name)}
                    onChange={(_, list) => onChange({ ...step, roleIds: list.map((r) => r.id) })}
                    renderInput={(params) => <TextField {...params} label="Everyone with a role" sx={inputSx} />}
                />
                <Autocomplete
                    multiple
                    size="small"
                    options={options.groups}
                    value={options.groups.filter((g) => step.groupIds.includes(g.id))}
                    getOptionLabel={(g) => g.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    getOptionDisabled={() => step.groupIds.length >= MAX_STEP_GROUPS}
                    renderOption={(props, g) => keyedOption(props, g.id, g.name)}
                    onChange={(_, list) => onChange({ ...step, groupIds: list.map((g) => g.id) })}
                    renderInput={(params) => <TextField {...params} label="Members of a security group" sx={inputSx} />}
                />
            </Box>
            {issue && <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-error-main)' }}>{issue}</Typography>}
            {one ? (
                <Typography sx={hintSx}>The requester is never asked to approve their own request. Add more people, roles or groups to let any one of them, or all of them, approve.</Typography>
            ) : (
                <TextField
                    select
                    size="small"
                    label="How many must approve"
                    value={step.mode}
                    onChange={(e) => onChange({ ...step, mode: e.target.value as StepMode })}
                    helperText={`${STEP_MODE_HINTS[step.mode]} The requester is never asked to approve their own request.`}
                    sx={{ ...inputSx, maxWidth: 420 }}
                >
                    {STEP_MODES.map((mode) => (
                        <MenuItem key={mode} value={mode}>
                            {STEP_MODE_LABELS[mode]}
                        </MenuItem>
                    ))}
                </TextField>
            )}
        </Box>
    );
}

interface ApprovalProcessDialogProps {
    module: ApprovalModule;
    /** The process being edited; null adds one. */
    process: ApprovalProcess | null;
    options: ApprovalOptions;
    saving: boolean;
    onSave: (input: ApprovalProcessInput) => Promise<void>;
    onClose: () => void;
}

/**
 * Add or edit an approval process (AUT-03): the records it is for (entry conditions), the steps in order with who
 * approves each, reminders and escalation in business hours, and the fallback approver for a step that finds nobody.
 * Full screen on phones.
 */
export function ApprovalProcessDialog({ module, process, options, saving, onSave, onClose }: ApprovalProcessDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [draft, setDraft] = useState<Draft>(() => draftOf(module, process));
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const users = useMemo(() => getCrmUsers().filter((u) => u.listed !== false), []);
    const noun = recordNounOf(module);

    const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

    // ── Checks ──
    const nameIssue = draft.name.trim() ? null : 'Give the process a name.';
    const conditionIssues = useMemo(() => {
        const out: Record<string, string> = {};
        for (const p of validateConditions(draft.conditions, options.fields)) if (p.path.length > 0 && out[p.path[0]] === undefined) out[p.path[0]] = p.message;
        return out;
    }, [draft.conditions, options.fields]);
    const stepIssues = Object.fromEntries(draft.steps.map((s) => [s.key, stepIssue(s)])) as Record<string, string | null>;
    const stepsIssue = draft.steps.length === 0 ? 'Add at least one step.' : null;
    const reminderHours = hoursOf(draft.reminderHours);
    const escalateHours = hoursOf(draft.escalateHours);
    const hoursIssue = `Enter whole hours from 1 to ${MAX_WAIT_HOURS}, or leave it empty.`;
    const valid =
        !nameIssue && !stepsIssue && reminderHours !== undefined && escalateHours !== undefined && Object.keys(conditionIssues).length === 0 && Object.values(stepIssues).every((v) => !v);

    const submit = async () => {
        setTouched(true);
        if (!valid || reminderHours === undefined || escalateHours === undefined) return;
        setError(null);
        try {
            await onSave({
                name: draft.name.trim(),
                description: draft.description.trim() ? draft.description : null,
                isActive: draft.isActive,
                conditions: draft.conditions,
                steps: draft.steps.map((s) => ({ manager: s.manager, users: s.users, roleIds: s.roleIds, groupIds: s.groupIds, mode: stepAsksOne(s) ? 'any' : s.mode })),
                reminderHours,
                escalateHours,
                escalateTo: escalateHours === null ? null : draft.escalateTo,
                fallbackApprover: draft.fallbackApprover,
                whenNobody: draft.whenNobody,
                exemptAdmins: draft.exemptAdmins,
                holds: MODULE_HOLDS[module].filter((hold) => draft.holds.includes(hold)),
            });
        } catch (err) {
            setError(errorMessage(err));
        }
    };

    const rows = useMemo(() => draft.steps.map((s) => ({ id: s.key, step: s })), [draft.steps]);
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: rows,
        canDrag: !saving,
        onReorder: (ids) => {
            const byKey = new Map(draft.steps.map((s) => [s.key, s]));
            set({ steps: ids.map((id) => byKey.get(id)).filter((s): s is DraftStep => Boolean(s)) });
        },
    });

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{process ? 'Edit approval process' : 'Add approval process'}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <Section title="Process">
                    <TextField
                        size="small"
                        label="Name"
                        value={draft.name}
                        onChange={(e) => set({ name: e.target.value })}
                        error={touched && Boolean(nameIssue)}
                        helperText={touched && nameIssue ? nameIssue : 'Shown to the requester and the approvers, for example "Discount over 15%".'}
                        slotProps={{ htmlInput: { maxLength: 120 } }}
                        sx={inputSx}
                        autoFocus={!process}
                    />
                    <LongTextInput label="Description" inputLabel="Description" value={draft.description} onChange={(description) => set({ description })} size="small" />
                </Section>

                <Section title={`Which ${moduleTitle(module).toLowerCase()} need this approval`}>
                    <ConditionBuilder
                        value={draft.conditions}
                        onChange={(conditions) => set({ conditions })}
                        fields={options.fields}
                        issues={touched ? conditionIssues : {}}
                        emptyText={`No conditions: every ${noun} needs this approval.`}
                    />
                    <Typography sx={hintSx}>
                        {module === 'opportunities'
                            ? 'Whoever changes an opportunity to Closed Won, or marks one of its sub-opportunities as Closed Won, is asked to send the opportunity for approval first (built-in rules in Workflows). Before that it works as usual: nothing is held.'
                            : `A ${noun} is checked each time it is saved, and its editor is asked to send it for approval.`}{' '}
                        Once approved, it needs approval again only when one of the values tested here changes.
                    </Typography>
                </Section>

                <Section title="Steps">
                    {orderedItems.length === 0 ? (
                        <Typography sx={{ fontSize: '0.82rem', color: touched ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)' }}>{stepsIssue}</Typography>
                    ) : (
                        <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {orderedItems.map(({ step }, i) => (
                                <Box
                                    component="li"
                                    key={step.key}
                                    {...getRowDragProps({ id: step.key, step })}
                                    sx={{ listStyle: 'none', p: 1.25, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}
                                >
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                                        <DragHandle title="Drag to change the order" />
                                        <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Step {i + 1}</Typography>
                                        <Tooltip title="Remove step">
                                            <IconButton aria-label={`Remove step ${i + 1}`} sx={deleteIconButtonSx} onClick={() => set({ steps: draft.steps.filter((s) => s.key !== step.key) })}>
                                                <DeleteOutlineRoundedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </Box>
                                    <StepEditor
                                        step={step}
                                        options={options}
                                        users={users}
                                        issue={touched ? stepIssues[step.key] : null}
                                        onChange={(next) => set({ steps: draft.steps.map((s) => (s.key === step.key ? next : s)) })}
                                    />
                                </Box>
                            ))}
                        </Box>
                    )}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Button
                            variant="outlined"
                            startIcon={<AddRoundedIcon />}
                            onClick={() => set({ steps: [...draft.steps, newStep()] })}
                            disabled={draft.steps.length >= MAX_STEPS}
                            sx={{ ...secondaryButtonSx, minHeight: 40 }}
                        >
                            Add step
                        </Button>
                        <Typography sx={hintSx}>Steps are asked one after the other, from the top (each must pass). Within a step, everyone it names is asked at once. One rejection rejects the request.</Typography>
                    </Box>
                    <PersonPicker
                        label="Fallback approver"
                        helperText="Asked when a step finds nobody (no manager, an empty role or group)."
                        value={draft.fallbackApprover}
                        users={users}
                        onChange={(fallbackApprover) => set({ fallbackApprover })}
                    />
                    <TextField
                        select
                        size="small"
                        label={draft.fallbackApprover ? 'When the fallback approver can’t be asked either' : 'When a step finds nobody to ask'}
                        value={draft.whenNobody}
                        onChange={(e) => set({ whenNobody: e.target.value as WhenNobody })}
                        helperText={WHEN_NOBODY_HINTS[draft.whenNobody]}
                        sx={{ ...inputSx, maxWidth: 420 }}
                    >
                        {WHEN_NOBODY.map((value) => (
                            <MenuItem key={value} value={value}>
                                {WHEN_NOBODY_LABELS[value]}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Box>
                        <FormControlLabel
                            sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }}
                            control={<Checkbox size="small" checked={draft.exemptAdmins} onChange={(e) => set({ exemptAdmins: e.target.checked })} />}
                            label="An admin with no manager needs no approval"
                        />
                        <Typography sx={hintSx}>
                            For someone whose role has full admin access and who reports to nobody (Reports To in Admin › Users): this process doesn’t apply to what they save.
                        </Typography>
                    </Box>
                </Section>

                {MODULE_HOLDS[module].length > 0 && (
                    <Section title="Until it is approved">
                        <Typography sx={hintSx}>
                            A {noun} this process applies to can’t do what is ticked while it needs approval, waits for it, or was rejected or recalled. It can’t be
                            changed at all while it waits.
                        </Typography>
                        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                            {MODULE_HOLDS[module].map((hold) => (
                                <FormControlLabel
                                    key={hold}
                                    control={
                                        <Checkbox
                                            size="small"
                                            checked={draft.holds.includes(hold)}
                                            onChange={(e) => set({ holds: e.target.checked ? [...draft.holds, hold] : draft.holds.filter((h) => h !== hold) })}
                                        />
                                    }
                                    label={HOLD_LABELS[hold]}
                                    sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }}
                                />
                            ))}
                        </Box>
                    </Section>
                )}

                <Section title="Reminders and escalation">
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        <TextField
                            size="small"
                            type="number"
                            label="Remind approvers after (business hours)"
                            value={draft.reminderHours}
                            onChange={(e) => set({ reminderHours: e.target.value })}
                            error={touched && reminderHours === undefined}
                            helperText={touched && reminderHours === undefined ? hoursIssue : 'Empty: no reminder.'}
                            slotProps={{ htmlInput: { min: 1, max: MAX_WAIT_HOURS } }}
                            sx={inputSx}
                        />
                        <TextField
                            size="small"
                            type="number"
                            label="Escalate after (business hours)"
                            value={draft.escalateHours}
                            onChange={(e) => set({ escalateHours: e.target.value })}
                            error={touched && escalateHours === undefined}
                            helperText={touched && escalateHours === undefined ? hoursIssue : 'Empty: never escalated.'}
                            slotProps={{ htmlInput: { min: 1, max: MAX_WAIT_HOURS } }}
                            sx={inputSx}
                        />
                    </Box>
                    {draft.escalateHours.trim() && (
                        <PersonPicker
                            label="Escalate to"
                            helperText="Also asked once a step has waited that long. Empty: the manager of each approver still waiting."
                            value={draft.escalateTo}
                            users={users}
                            onChange={(escalateTo) => set({ escalateTo })}
                        />
                    )}
                    <Typography sx={hintSx}>Hours are counted in the company&apos;s business hours, from when the step started.</Typography>
                </Section>

                {touched && !valid && <Alert severity="warning">Some settings above need fixing before the process can be saved.</Alert>}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <FormControlLabel
                    sx={{ mr: 'auto', '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }}
                    control={<Checkbox size="small" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} />}
                    label="Process is on"
                />
                <Button variant="outlined" onClick={onClose} disabled={saving} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void submit()} disabled={saving} sx={primaryButtonSx}>
                    {saving ? 'Saving…' : process ? 'Save process' : 'Add process'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
