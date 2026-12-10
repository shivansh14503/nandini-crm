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
    Menu,
    MenuItem,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { SectionCard } from '@/components/forms/SectionCard';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { ConditionBuilder } from '@/components/settings/conditions/ConditionBuilder';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { DragHandle, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { useMergeFieldCatalog } from '@/hooks/queries/useMergeFields';
import { useWorkflowTest } from '@/hooks/queries/useWorkflows';
import { describeRule, isConditionGroup, validateConditions, type ConditionGroup, type ConditionOperator } from '@/lib/conditions/conditions';
import { getCrmUsers } from '@/services/masterData.store';
import {
    DEFAULT_DAILY_CAP,
    MAX_ACTIONS,
    MAX_DAILY_CAP,
    MAX_DATE_OFFSET_DAYS,
    MAX_WATCHED_FIELDS,
    WORKFLOW_TRIGGERS,
    type WorkflowModule,
    type WorkflowOptions,
    type WorkflowRule,
    type WorkflowRuleInput,
    type WorkflowTrigger,
    type WorkflowTriggerType,
} from '@/types/workflow.types';
import { actionForApi, actionIssue, actionTypesFor, draftKey, newDraftAction, WorkflowActionEditor, type DraftAction } from './WorkflowActionEditor';
import { ACTION_LABELS, STATUS_COLOR, STATUS_LABELS, TRIGGER_LABELS, hintSx, hourLabel, labelSx, recordNounOf, runsOnUpdate } from './workflowUi';
import { keyedOption } from '@/components/common/keyedOption';

interface Draft {
    name: string;
    description: string;
    isActive: boolean;
    trigger: WorkflowTrigger;
    conditions: ConditionGroup;
    actions: DraftAction[];
    runOnce: boolean;
    dailyCap: number;
}

const CHANGE_OPS: ReadonlySet<ConditionOperator> = new Set(['changed', 'changed_to', 'changed_from']);
/** A titled section of the editor. */
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <SectionCard label={title} noGap contentSx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {children}
    </SectionCard>
);

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function draftOf(rule: WorkflowRule | null): Draft {
    if (!rule) return { name: '', description: '', isActive: true, trigger: { type: 'created' }, conditions: { match: 'all', conditions: [] }, actions: [], runOnce: false, dailyCap: DEFAULT_DAILY_CAP };
    return {
        name: rule.name,
        description: rule.description ?? '',
        isActive: rule.isActive,
        trigger: rule.trigger,
        conditions: rule.conditions,
        actions: rule.actions.map((a) => ({ ...a, key: draftKey() }) as DraftAction),
        runOnce: rule.runOnce,
        dailyCap: rule.dailyCap,
    };
}

/** A new trigger of `type`, keeping what fits from the current one. */
function triggerOf(type: WorkflowTriggerType, current: WorkflowTrigger, dateFields: readonly { key: string }[]): WorkflowTrigger {
    switch (type) {
        case 'fieldChanged':
            return { type, fields: current.type === 'fieldChanged' ? current.fields : [] };
        case 'date':
            return current.type === 'date' ? current : { type, field: dateFields[0]?.key ?? '', days: 1, direction: 'before', hour: 9 };
        default:
            return { type };
    }
}

interface WorkflowEditorDialogProps {
    module: WorkflowModule;
    /** The rule being edited; null adds one. */
    rule: WorkflowRule | null;
    options: WorkflowOptions;
    saving: boolean;
    onSave: (input: WorkflowRuleInput) => Promise<void>;
    onClose: () => void;
}

/**
 * Add or edit a workflow rule (AUT-01): when it runs (a record is created / updated, chosen fields change, a date
 * comes up), the conditions the record must meet, the actions (dragged into order), "only once per record", the daily
 * limit, and "Test on a record": what the rule as on screen would do with a saved record, without changing anything.
 * Full screen on phones.
 */
export function WorkflowEditorDialog({ module, rule, options, saving, onSave, onClose }: WorkflowEditorDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [draft, setDraft] = useState<Draft>(() => draftOf(rule));
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [testRef, setTestRef] = useState('');
    const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
    const test = useWorkflowTest();
    const catalog = useMergeFieldCatalog(module);
    const users = useMemo(() => getCrmUsers().filter((u) => u.listed !== false), []);
    const noun = recordNounOf(module);

    const dateFields = useMemo(() => options.fields.filter((f) => f.kind === 'date'), [options.fields]);
    const allowChanges = runsOnUpdate(draft.trigger);

    const set = (patch: Partial<Draft>) => {
        setDraft((d) => ({ ...d, ...patch }));
        test.reset();
    };
    const setAction = (key: string, next: DraftAction) => set({ actions: draft.actions.map((a) => (a.key === key ? next : a)) });

    // ── Checks ──
    const nameIssue = draft.name.trim() ? null : 'Give the rule a name.';
    const triggerIssue =
        draft.trigger.type === 'fieldChanged' && draft.trigger.fields.length === 0
            ? 'Pick the fields whose change runs the rule.'
            : draft.trigger.type === 'date' && !draft.trigger.field
              ? 'Pick the date field.'
              : draft.trigger.type === 'date' && (!Number.isInteger(draft.trigger.days) || draft.trigger.days < 0 || draft.trigger.days > MAX_DATE_OFFSET_DAYS)
                ? `Enter 0 to ${MAX_DATE_OFFSET_DAYS} days.`
                : null;
    const conditionIssues = useMemo(() => {
        const out: Record<string, string> = {};
        for (const p of validateConditions(draft.conditions, options.fields)) if (p.path.length > 0 && out[p.path[0]] === undefined) out[p.path[0]] = p.message;
        if (!allowChanges)
            draft.conditions.conditions.forEach((c, i) => {
                if (!isConditionGroup(c) && CHANGE_OPS.has(c.op) && out[i] === undefined)
                    out[i] = `"${describeRule(c, options.fields)}" only works when the rule runs on updates.`;
            });
        return out;
    }, [draft.conditions, options.fields, allowChanges]);
    const actionIssues = useMemo(
        () => Object.fromEntries(draft.actions.map((a) => [a.key, actionIssue(a, options, catalog.data)])) as Record<string, string | null>,
        [draft.actions, options, catalog.data],
    );
    const actionsIssue = draft.actions.length === 0 ? 'Add at least one action.' : null;
    const capIssue = Number.isInteger(draft.dailyCap) && draft.dailyCap >= 1 && draft.dailyCap <= MAX_DAILY_CAP ? null : `Enter 1 to ${MAX_DAILY_CAP.toLocaleString('en-IN')}.`;
    const valid =
        !nameIssue && !triggerIssue && !actionsIssue && !capIssue && Object.keys(conditionIssues).length === 0 && Object.values(actionIssues).every((v) => !v);

    const input = (): WorkflowRuleInput => ({
        name: draft.name.trim() || 'This rule',
        description: draft.description.trim() ? draft.description : null,
        isActive: draft.isActive,
        trigger: draft.trigger.type === 'fieldChanged' ? { type: 'fieldChanged', fields: draft.trigger.fields.slice(0, MAX_WATCHED_FIELDS) } : draft.trigger,
        conditions: draft.conditions,
        actions: draft.actions.map(actionForApi),
        runOnce: draft.runOnce,
        dailyCap: draft.dailyCap,
    });

    const submit = async () => {
        setTouched(true);
        if (!valid) return;
        setError(null);
        try {
            await onSave(input());
        } catch (err) {
            setError(errorMessage(err));
        }
    };

    const runTest = () => {
        if (!testRef.trim()) return;
        if (!valid) {
            setTouched(true);
            return;
        }
        test.mutate({ module, record: testRef.trim(), rule: input() });
    };

    const rows = useMemo(() => draft.actions.map((a) => ({ id: a.key, action: a })), [draft.actions]);
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: rows,
        canDrag: !saving,
        onReorder: (ids) => {
            const byKey = new Map(draft.actions.map((a) => [a.key, a]));
            set({ actions: ids.map((id) => byKey.get(id)).filter((a): a is DraftAction => Boolean(a)) });
        },
    });

    const actionTypes = actionTypesFor(options);
    const trigger = draft.trigger;

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{rule ? 'Edit workflow rule' : 'Add workflow rule'}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <Section title="Rule">
                    <TextField
                        label="Rule name"
                        size="small"
                        value={draft.name}
                        onChange={(e) => set({ name: e.target.value })}
                        error={touched && Boolean(nameIssue)}
                        helperText={touched && nameIssue ? nameIssue : `e.g. Alert the owner when a ${noun} is marked Hot`}
                        slotProps={{ htmlInput: { maxLength: 120 } }}
                        sx={inputSx}
                    />
                    <LongTextInput label="Description" inputLabel="Description" value={draft.description} onChange={(description) => set({ description })} size="small" helperText="What the rule is for (optional)." />
                </Section>

                <Section title="When">
                    <TextField
                        select
                        size="small"
                        label="Run the rule when"
                        value={trigger.type}
                        onChange={(e) => set({ trigger: triggerOf(e.target.value as WorkflowTriggerType, trigger, dateFields) })}
                        sx={{ ...inputSx, maxWidth: 420 }}
                    >
                        {WORKFLOW_TRIGGERS.map((t) => (
                            <MenuItem key={t} value={t} disabled={t === 'date' && dateFields.length === 0}>
                                {TRIGGER_LABELS[t].replace('A record', `A ${noun}`)}
                            </MenuItem>
                        ))}
                    </TextField>
                    {trigger.type === 'fieldChanged' && (
                        <Autocomplete
                            multiple
                            size="small"
                            options={options.fields}
                            value={trigger.fields.map((k) => options.fields.find((f) => f.key === k) ?? { key: k, label: k, kind: 'text' as const })}
                            getOptionLabel={(f) => f.label}
                            isOptionEqualToValue={(a, b) => a.key === b.key}
                            renderOption={(props, f) => keyedOption(props, f.key, f.label)}
                            onChange={(_, next) => set({ trigger: { type: 'fieldChanged', fields: next.slice(0, MAX_WATCHED_FIELDS).map((f) => f.key) } })}
                            renderInput={(params) => (
                                <TextField {...params} label="Fields" error={touched && Boolean(triggerIssue)} helperText={touched && triggerIssue ? triggerIssue : 'Runs when any of these changes on a save.'} sx={inputSx} />
                            )}
                        />
                    )}
                    {trigger.type === 'date' && (
                        <>
                            <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', md: 'minmax(0, 0.7fr) minmax(0, 0.8fr) minmax(0, 1.4fr) minmax(0, 0.8fr)' } }}>
                                <TextField
                                    size="small"
                                    type="number"
                                    label="Days"
                                    value={Number.isFinite(trigger.days) ? trigger.days : ''}
                                    onChange={(e) => set({ trigger: { ...trigger, days: e.target.value === '' ? Number.NaN : Math.trunc(Number(e.target.value)) } })}
                                    slotProps={{ htmlInput: { min: 0, max: MAX_DATE_OFFSET_DAYS } }}
                                    error={touched && Boolean(triggerIssue)}
                                    sx={inputSx}
                                />
                                <TextField select size="small" label="Before / after" value={trigger.direction} onChange={(e) => set({ trigger: { ...trigger, direction: e.target.value as 'before' | 'after' } })} sx={inputSx}>
                                    <MenuItem value="before">before</MenuItem>
                                    <MenuItem value="after">after</MenuItem>
                                </TextField>
                                <TextField select size="small" label="Date field" value={trigger.field} onChange={(e) => set({ trigger: { ...trigger, field: e.target.value } })} sx={inputSx}>
                                    {dateFields.map((f) => (
                                        <MenuItem key={f.key} value={f.key}>
                                            {f.label}
                                        </MenuItem>
                                    ))}
                                </TextField>
                                <TextField select size="small" label="From" value={trigger.hour} onChange={(e) => set({ trigger: { ...trigger, hour: Number(e.target.value) } })} sx={inputSx}>
                                    {HOURS.map((h) => (
                                        <MenuItem key={h} value={h}>
                                            {hourLabel(h)}
                                        </MenuItem>
                                    ))}
                                </TextField>
                            </Box>
                            <Typography sx={{ ...hintSx, color: touched && triggerIssue ? 'var(--mui-palette-error-main)' : hintSx.color }}>
                                {touched && triggerIssue
                                    ? triggerIssue
                                    : `Checked every 15 minutes from that hour (company time). 0 days runs on the date itself. Each ${noun} date runs once.`}
                            </Typography>
                        </>
                    )}
                </Section>

                <Section title="If">
                    <ConditionBuilder
                        value={draft.conditions}
                        onChange={(conditions) => set({ conditions })}
                        fields={options.fields}
                        issues={touched ? conditionIssues : {}}
                        allowChanges={allowChanges}
                        emptyText={`No conditions: the rule runs for every ${noun} the trigger picks.`}
                    />
                    {allowChanges && <Typography sx={hintSx}>&quot;changed&quot;, &quot;changed to&quot; and &quot;changed from&quot; compare the save with the {noun} before it.</Typography>}
                </Section>

                <Section title="Then">
                    {orderedItems.length === 0 ? (
                        <Typography sx={{ fontSize: '0.82rem', color: touched ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)' }}>
                            {touched ? actionsIssue : 'No actions yet. Add what the rule should do.'}
                        </Typography>
                    ) : (
                        <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {orderedItems.map(({ action }, i) => (
                                <Box
                                    component="li"
                                    key={action.key}
                                    {...getRowDragProps({ id: action.key, action })}
                                    sx={{ listStyle: 'none', p: 1.25, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}
                                >
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                                        <DragHandle title="Drag to change the order" />
                                        <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                            {i + 1}. {ACTION_LABELS[action.type]}
                                        </Typography>
                                        <Tooltip title="Remove action">
                                            <IconButton aria-label={`Remove action ${i + 1}`} sx={deleteIconButtonSx} onClick={() => set({ actions: draft.actions.filter((a) => a.key !== action.key) })}>
                                                <DeleteOutlineRoundedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </Box>
                                    <WorkflowActionEditor
                                        module={module}
                                        action={action}
                                        options={options}
                                        catalog={catalog.data}
                                        catalogLoading={catalog.isLoading}
                                        users={users}
                                        issue={touched ? actionIssues[action.key] : null}
                                        onChange={(next) => setAction(action.key, next)}
                                    />
                                </Box>
                            ))}
                        </Box>
                    )}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Button
                            variant="outlined"
                            startIcon={<AddRoundedIcon />}
                            onClick={(e) => setAddAnchor(e.currentTarget)}
                            disabled={draft.actions.length >= MAX_ACTIONS}
                            aria-haspopup="menu"
                            sx={{ ...secondaryButtonSx, minHeight: 40 }}
                        >
                            Add action
                        </Button>
                        <Typography sx={hintSx}>Actions run from the top. Drag one by its grip to change the order. A failed action doesn&apos;t stop the next.</Typography>
                    </Box>
                    <Menu anchorEl={addAnchor} open={Boolean(addAnchor)} onClose={() => setAddAnchor(null)}>
                        {actionTypes.map((type) => (
                            <MenuItem
                                key={type}
                                onClick={() => {
                                    set({ actions: [...draft.actions, newDraftAction(type, options)] });
                                    setAddAnchor(null);
                                }}
                                sx={{ fontSize: '0.86rem' }}
                            >
                                {ACTION_LABELS[type]}
                            </MenuItem>
                        ))}
                    </Menu>
                </Section>

                <Section title="Limits">
                    <FormControlLabel
                        control={<Checkbox size="small" checked={draft.runOnce} onChange={(e) => set({ runOnce: e.target.checked })} />}
                        label={<Typography sx={{ fontSize: '0.84rem' }}>Only once per {noun}</Typography>}
                    />
                    <Typography sx={{ ...hintSx, mt: -1 }}>
                        Off: the rule runs on every save that matches{trigger.type === 'date' ? ', and once for each date' : ''}. Changing when it runs starts the count again.
                    </Typography>
                    <TextField
                        size="small"
                        type="number"
                        label="Most runs a day"
                        value={Number.isFinite(draft.dailyCap) ? draft.dailyCap : ''}
                        onChange={(e) => set({ dailyCap: e.target.value === '' ? Number.NaN : Math.trunc(Number(e.target.value)) })}
                        error={touched && Boolean(capIssue)}
                        helperText={touched && capIssue ? capIssue : 'A safety limit: past it, the rule waits for the next day.'}
                        slotProps={{ htmlInput: { min: 1, max: MAX_DAILY_CAP } }}
                        sx={{ ...inputSx, maxWidth: 240 }}
                    />
                </Section>

                <Box sx={{ p: 1.5, borderRadius: '10px', border: '1px dashed var(--mui-palette-border-strong)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                    <Typography sx={{ ...labelSx, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        <ScienceOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} /> Test on a {noun}
                    </Typography>
                    <Typography sx={{ ...hintSx, mb: 1 }}>See what this rule, as it is on screen, would do with a saved {noun}. Nothing is changed or sent.</Typography>
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        <TextField
                            size="small"
                            placeholder={`The ${noun}'s number or id`}
                            value={testRef}
                            onChange={(e) => setTestRef(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    runTest();
                                }
                            }}
                            slotProps={{ htmlInput: { 'aria-label': `${noun} number or id` } }}
                            sx={{ ...inputSx, flex: '1 1 220px' }}
                        />
                        <Button variant="outlined" onClick={runTest} disabled={test.isPending || !testRef.trim()} sx={secondaryButtonSx}>
                            {test.isPending ? 'Testing…' : 'Test'}
                        </Button>
                    </Box>
                    {test.isError && (
                        <Alert severity="error" sx={{ mt: 1 }}>
                            {errorMessage(test.error)}
                        </Alert>
                    )}
                    {test.data && (
                        <Box sx={{ mt: 1.25, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                            <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                {test.data.record.label}: {test.data.matched ? 'the conditions hold' : "the conditions don't hold, so nothing would happen"}
                            </Typography>
                            {test.data.conditions.map((c, i) => (
                                <Typography key={i} sx={{ fontSize: '0.8rem', color: c.matched ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-error-main)' }}>
                                    {c.matched ? '✓' : '✗'} {options.fields.find((f) => f.key === c.field)?.label ?? c.field}
                                </Typography>
                            ))}
                            {(test.data.actions ?? []).map((a, i) => (
                                <Typography key={i} sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                                    <Box component="span" sx={{ fontWeight: 700, color: STATUS_COLOR[a.status] }}>
                                        {i + 1}. {ACTION_LABELS[a.type]} ({STATUS_LABELS[a.status].toLowerCase()}):
                                    </Box>{' '}
                                    {a.message}
                                </Typography>
                            ))}
                        </Box>
                    )}
                </Box>

                {touched && !valid && <Alert severity="warning">Some settings above need fixing before the rule can be saved or tested.</Alert>}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <FormControlLabel
                    sx={{ mr: 'auto', '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }}
                    control={<Checkbox size="small" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} />}
                    label="Rule is on"
                />
                <Button variant="outlined" onClick={onClose} disabled={saving} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void submit()} disabled={saving} sx={primaryButtonSx}>
                    {saving ? 'Saving…' : rule ? 'Save rule' : 'Add rule'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
