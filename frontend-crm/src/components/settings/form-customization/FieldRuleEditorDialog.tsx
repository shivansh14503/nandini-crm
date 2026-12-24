'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    MenuItem,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { ConditionBuilder, conditionPathKey } from '@/components/settings/conditions/ConditionBuilder';
import { keyedOption } from '@/components/common/keyedOption';
import type { ConditionField } from '@/lib/conditions/conditions';
import {
    COMPARE_OP_WORDS,
    FIELD_RULE_ACTION_LABELS,
    FIELD_RULE_ACTION_TYPES,
    MAX_RULE_ACTIONS,
    MAX_RULE_MESSAGE,
    MAX_RULE_NAME,
    compareOpsFor,
    defaultCheckMessage,
    validateFieldRules,
    type FieldRule,
    type FieldRuleAction,
    type FieldRuleActionType,
    type RuleTargetField,
} from '@/lib/conditions/fieldRules';
import { LabeledSwitch, inputSx, primaryButtonSx, secondaryButtonSx } from './builderUi';

const labelSx = { fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.75 } as const;
const hintSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' } as const;

/** What each action does, under its picker. */
function actionHint(action: FieldRuleAction): string {
    switch (action.type) {
        case 'show':
            return action.clear
                ? 'The fields are hidden until a rule that shows them holds. Their values are emptied while hidden.'
                : 'The fields are hidden until a rule that shows them holds. Their values are kept while hidden.';
        case 'hide':
            return action.clear
                ? 'The fields are hidden while this rule holds (hiding wins over showing), and their values emptied.'
                : 'The fields are hidden while this rule holds (hiding wins over showing). Their values are kept.';
        case 'require':
            return 'The fields must be filled in while this rule holds (only while they are shown).';
        case 'set_value':
            return action.lock
                ? 'Filled in and locked while the rule holds: the user can\'t change it, and a save with another value is refused.'
                : 'Filled in when the rule starts to hold on the form. The user can still change it.';
        case 'limit_options':
            return 'The dropdown offers only these options while this rule holds.';
        case 'check':
            return 'Saving is refused while the check fails (an empty field is left to Require).';
    }
}

const isMulti = (type: FieldRuleActionType) => type === 'show' || type === 'hide' || type === 'require';

/** A new action of `type`, keeping the fields that still fit it. */
function retype(action: FieldRuleAction, type: FieldRuleActionType): FieldRuleAction {
    return { type, fields: isMulti(type) ? action.fields : action.fields.slice(0, 1) };
}

interface ValueInputProps {
    target: RuleTargetField | undefined;
    value: string;
    onChange: (value: string) => void;
    label: string;
    error?: boolean;
    disabled?: boolean;
}

/** A value for a field, picked the way the field takes it (an option, Yes / No, a date, a number or text). */
function ValueInput({ target, value, onChange, label, error, disabled }: ValueInputProps) {
    if (target?.kind === 'options') {
        const options = target.options ?? [];
        return (
            <Autocomplete
                size="small"
                disabled={disabled}
                options={options}
                value={options.find((o) => o.value.toLowerCase() === value.toLowerCase()) ?? null}
                getOptionLabel={(o) => o.label}
                isOptionEqualToValue={(a, b) => a.value === b.value}
                renderOption={(props, o) => keyedOption(props, o.value, o.label)}
                onChange={(_, o) => onChange(o?.value ?? '')}
                renderInput={(params) => <TextField {...params} label={label} error={error} sx={inputSx} />}
            />
        );
    }
    if (target?.kind === 'boolean') {
        return (
            <TextField select size="small" label={label} value={value} slotProps={{ select: { clearTo: '' } }} onChange={(e) => onChange(e.target.value)} error={error} disabled={disabled} sx={inputSx}>
                <MenuItem value="yes">Yes</MenuItem>
                <MenuItem value="no">No</MenuItem>
            </TextField>
        );
    }
    return (
        <TextField
            size="small"
            label={label}
            type={target?.kind === 'date' ? 'date' : target?.kind === 'number' ? 'number' : 'text'}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            error={error}
            disabled={disabled}
            slotProps={{ inputLabel: { shrink: true } }}
            sx={inputSx}
        />
    );
}

interface ActionEditorProps {
    action: FieldRuleAction;
    onChange: (next: FieldRuleAction) => void;
    onRemove: () => void;
    targets: readonly RuleTargetField[];
    problem?: string;
    index: number;
}

/** One "then" line: what it does, on which fields, and the value / options / check it needs. */
function ActionEditor({ action, onChange, onRemove, targets, problem, index }: ActionEditorProps) {
    const byKey = useMemo(() => new Map(targets.map((t) => [t.key, t])), [targets]);
    const target = byKey.get(action.fields[0] ?? '');
    const set = (patch: Partial<FieldRuleAction>) => onChange({ ...action, ...patch });
    // Show / hide can't be on a field the system needs; the rest can be on any field (check: number, date or text).
    const pickable = targets.filter((t) => {
        if (action.type === 'show' || action.type === 'hide') return !t.locked;
        if (action.type === 'set_value') return Boolean(t.kind);
        if (action.type === 'limit_options') return t.kind === 'options';
        if (action.type === 'check') return compareOpsFor(t.kind).length > 0;
        return true;
    });
    const fieldPicker = isMulti(action.type) ? (
        <Autocomplete
            multiple
            size="small"
            options={pickable}
            value={action.fields.map((key) => byKey.get(key) ?? { key, label: key, fieldType: 'text', locked: false })}
            getOptionLabel={(t) => t.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            renderOption={(props, t) => keyedOption(props, t.key, t.label)}
            onChange={(_, next) => set({ fields: next.map((t) => t.key) })}
            renderInput={(params) => <TextField {...params} label="Fields" sx={inputSx} />}
        />
    ) : (
        <Autocomplete
            size="small"
            options={pickable}
            value={target ?? null}
            getOptionLabel={(t) => t.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            renderOption={(props, t) => keyedOption(props, t.key, t.label)}
            // A new field starts its value, options and check afresh.
            onChange={(_, t) => onChange({ type: action.type, fields: t ? [t.key] : [] })}
            renderInput={(params) => <TextField {...params} label="Field" sx={inputSx} />}
        />
    );
    const ops = compareOpsFor(target?.kind);
    const compareWith: 'field' | 'value' = action.compareValue !== undefined ? 'value' : 'field';
    const sameKind = targets.filter((t) => t.key !== target?.key && t.kind && t.kind === target?.kind);

    return (
        <Box
            sx={{
                p: 1.5,
                borderRadius: '10px',
                border: `1px solid ${problem ? 'var(--mui-palette-error-softBorder)' : 'var(--mui-palette-border-main)'}`,
                backgroundColor: 'var(--mui-palette-background-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 1.25,
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'grid', gap: 1.25, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: 'minmax(0, 220px) minmax(0, 1fr) auto' } }}>
                <TextField
                    select
                    size="small"
                    label={`Action ${index + 1}`}
                    value={action.type}
                    onChange={(e) => onChange(retype(action, e.target.value as FieldRuleActionType))}
                    sx={inputSx}
                >
                    {FIELD_RULE_ACTION_TYPES.map((type) => (
                        <MenuItem key={type} value={type}>
                            {FIELD_RULE_ACTION_LABELS[type]}
                        </MenuItem>
                    ))}
                </TextField>
                <Box sx={{ minWidth: 0, gridColumn: { xs: '1 / -1', md: 'auto' }, gridRow: { xs: 2, md: 'auto' } }}>{fieldPicker}</Box>
                <Tooltip title="Remove this action">
                    <IconButton
                        aria-label={`Remove action ${index + 1}`}
                        onClick={onRemove}
                        sx={{
                            width: 40,
                            height: 40,
                            gridColumn: { xs: 2, md: 'auto' },
                            gridRow: { xs: 1, md: 'auto' },
                            color: 'var(--mui-palette-text-secondary)',
                            border: '1px solid var(--mui-palette-border-main)',
                            '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
                        }}
                    >
                        <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            </Box>

            {(action.type === 'show' || action.type === 'hide') && (
                <LabeledSwitch
                    checked={Boolean(action.clear)}
                    onChange={(clear) => set({ clear: clear || undefined })}
                    label={action.type === 'show' ? 'Empty the values while the fields are hidden' : 'Empty the values when this rule hides them'}
                />
            )}

            {action.type === 'set_value' && target && (
                <>
                    <ValueInput target={target} label="Value to fill in" value={action.value ?? ''} onChange={(value) => set({ value })} />
                    <LabeledSwitch
                        checked={Boolean(action.lock)}
                        onChange={(lock) => set({ lock: lock || undefined, message: lock ? action.message : undefined })}
                        label="Lock the value while the rule holds"
                    />
                    {action.lock && (
                        <TextField
                            size="small"
                            label="Message when another value is saved (optional)"
                            value={action.message ?? ''}
                            placeholder={`${target.label} must be ${action.value || '…'} here.`}
                            onChange={(e) => set({ message: e.target.value || undefined })}
                            slotProps={{ htmlInput: { maxLength: MAX_RULE_MESSAGE }, inputLabel: { shrink: true } }}
                            sx={inputSx}
                        />
                    )}
                </>
            )}

            {action.type === 'limit_options' && target && (
                <Autocomplete
                    multiple
                    size="small"
                    options={target.options ?? []}
                    value={(action.options ?? []).map((v) => target.options?.find((o) => o.value.toLowerCase() === v.toLowerCase()) ?? { value: v, label: v })}
                    getOptionLabel={(o) => o.label}
                    isOptionEqualToValue={(a, b) => a.value === b.value}
                    renderOption={(props, o) => keyedOption(props, o.value, o.label)}
                    onChange={(_, next) => set({ options: next.map((o) => o.value) })}
                    renderInput={(params) => <TextField {...params} label="Options offered" sx={inputSx} />}
                />
            )}

            {action.type === 'check' && target && ops.length > 0 && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 220px) auto minmax(0, 1fr)' }, alignItems: 'center' }}>
                        <TextField select size="small" label={`${target.label}…`} value={action.op ?? ''} onChange={(e) => set({ op: e.target.value as FieldRuleAction['op'] })} sx={inputSx}>
                            {ops.map((op) => (
                                <MenuItem key={op} value={op}>
                                    {COMPARE_OP_WORDS[op]}
                                </MenuItem>
                            ))}
                        </TextField>
                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            value={compareWith}
                            onChange={(_, next: 'field' | 'value' | null) => {
                                if (!next || next === compareWith) return;
                                const rest: FieldRuleAction = { ...action, compareField: undefined, compareValue: undefined };
                                onChange(next === 'value' ? { ...rest, compareValue: '' } : rest);
                            }}
                            sx={{ '& .MuiToggleButton-root': { textTransform: 'none', fontSize: '0.78rem', px: 1.5, minHeight: 36 } }}
                        >
                            <ToggleButton value="field">Another field</ToggleButton>
                            <ToggleButton value="value">A value</ToggleButton>
                        </ToggleButtonGroup>
                        {compareWith === 'field' ? (
                            <Autocomplete
                                size="small"
                                options={sameKind}
                                value={byKey.get(action.compareField ?? '') ?? null}
                                getOptionLabel={(t) => t.label}
                                isOptionEqualToValue={(a, b) => a.key === b.key}
                                renderOption={(props, t) => keyedOption(props, t.key, t.label)}
                                onChange={(_, t) => set({ compareField: t?.key })}
                                renderInput={(params) => <TextField {...params} label="Field" sx={inputSx} />}
                            />
                        ) : (
                            <ValueInput target={target} label="Value" value={action.compareValue ?? ''} onChange={(compareValue) => set({ compareValue })} />
                        )}
                    </Box>
                    <TextField
                        size="small"
                        label="Message when the check fails (optional)"
                        value={action.message ?? ''}
                        placeholder={defaultCheckMessage(action, byKey)}
                        onChange={(e) => set({ message: e.target.value || undefined })}
                        slotProps={{ htmlInput: { maxLength: MAX_RULE_MESSAGE }, inputLabel: { shrink: true } }}
                        sx={inputSx}
                    />
                </Box>
            )}

            <Typography sx={hintSx}>{actionHint(action)}</Typography>
            {problem && (
                <Typography role="alert" sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-error-main)' }}>
                    {problem}
                </Typography>
            )}
        </Box>
    );
}

interface FieldRuleEditorDialogProps {
    /** The rule being edited (a new one has no actions yet). */
    rule: FieldRule;
    isNew: boolean;
    conditionFields: readonly ConditionField[];
    targets: readonly RuleTargetField[];
    onSave: (rule: FieldRule) => void;
    onClose: () => void;
}

/**
 * Add or edit a field rule (Form Builder › Field Rules, CRM-407): a name, when it holds (the shared condition builder,
 * groups up to 3 levels, no "changed" tests) and what it does to the form's fields. Full screen on phones.
 */
export function FieldRuleEditorDialog({ rule, isNew, conditionFields, targets, onSave, onClose }: FieldRuleEditorDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [draft, setDraft] = useState<FieldRule>(rule);
    const [touched, setTouched] = useState(false);
    const set = (patch: Partial<FieldRule>) => setDraft((d) => ({ ...d, ...patch }));

    const problems = useMemo(() => validateFieldRules([draft], conditionFields, targets), [draft, conditionFields, targets]);
    const nameProblem = problems.find((p) => p.path[1] === 'name')?.message;
    const conditionIssues = useMemo(() => {
        const out: Record<string, string> = {};
        for (const p of problems) {
            if (p.path[1] !== 'when') continue;
            const key = conditionPathKey(p.path.slice(2) as number[]);
            if (out[key] === undefined) out[key] = p.message;
        }
        return out;
    }, [problems]);
    const actionProblem = (index: number) => problems.find((p) => p.path[1] === 'actions' && p.path[2] === index)?.message;
    const listProblem = problems.find((p) => p.path[1] === 'actions' && p.path.length === 2)?.message;

    const setAction = (index: number, next: FieldRuleAction) => set({ actions: draft.actions.map((a, i) => (i === index ? next : a)) });
    const addAction = () => set({ actions: [...draft.actions, { type: 'show', fields: [] }] });

    const submit = () => {
        setTouched(true);
        if (problems.length > 0) return;
        onSave({ ...draft, name: draft.name.trim(), actions: draft.actions.map((a) => (a.message?.trim() ? { ...a, message: a.message.trim() } : { ...a, message: undefined })) });
    };

    return (
        <Dialog open onClose={onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{isNew ? 'Add field rule' : 'Edit field rule'}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
                <TextField
                    label="Rule name"
                    size="small"
                    value={draft.name}
                    onChange={(e) => set({ name: e.target.value })}
                    error={touched && Boolean(nameProblem)}
                    helperText={touched && nameProblem ? nameProblem : 'e.g. Advance Amount at Advance Received'}
                    slotProps={{ htmlInput: { maxLength: MAX_RULE_NAME } }}
                    sx={inputSx}
                />

                <Box>
                    <Typography sx={labelSx}>When the form&apos;s values match…</Typography>
                    <ConditionBuilder
                        value={draft.when}
                        onChange={(when) => set({ when })}
                        fields={conditionFields}
                        issues={touched ? conditionIssues : {}}
                        maxDepth={3}
                        emptyText="No conditions: the rule always holds."
                    />
                </Box>

                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    <Typography sx={{ ...labelSx, mb: 0 }}>…then</Typography>
                    {draft.actions.map((action, index) => (
                        <ActionEditor
                            // Actions have no id: the index keys them, and removing one re-renders the rest.
                            key={index}
                            index={index}
                            action={action}
                            onChange={(next) => setAction(index, next)}
                            onRemove={() => set({ actions: draft.actions.filter((_, i) => i !== index) })}
                            targets={targets}
                            problem={touched ? actionProblem(index) : undefined}
                        />
                    ))}
                    {touched && listProblem && (
                        <Typography role="alert" sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-error-main)' }}>
                            {listProblem}
                        </Typography>
                    )}
                    <Box>
                        <Button
                            variant="outlined"
                            size="small"
                            startIcon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                            onClick={addAction}
                            disabled={draft.actions.length >= MAX_RULE_ACTIONS}
                            sx={{ ...secondaryButtonSx, minHeight: 32 }}
                        >
                            Add action
                        </Button>
                    </Box>
                </Box>

                {touched && problems.length > 0 && <Alert severity="error">Fix the highlighted parts of the rule to save it.</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={submit} sx={primaryButtonSx}>
                    {isNew ? 'Add rule' : 'Apply'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
