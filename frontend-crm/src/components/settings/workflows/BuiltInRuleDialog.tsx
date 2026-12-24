'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, TextField, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { SaveActions } from '@/components/common/SaveActions';
import { SectionCard } from '@/components/forms/SectionCard';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { ConditionBuilder } from '@/components/settings/conditions/ConditionBuilder';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { errorMessage, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { validateConditions, type ConditionField, type ConditionGroup } from '@/lib/conditions/conditions';
import type { BuiltInOptionPair, BuiltInRuleInput, BuiltInSetting, BuiltInSettingValue, BuiltInSettingValues, WorkflowModule, WorkflowRule } from '@/types/workflow.types';
import { recordNounOf, smallText } from './workflowUi';

interface BuiltInRuleDialogProps {
    module: WorkflowModule;
    /** A built-in rule (`rule.builtIn` set). */
    rule: WorkflowRule;
    /** The module's condition fields; the rule tests the record's own ones. */
    fields: readonly ConditionField[];
    saving: boolean;
    onSave: (input: BuiltInRuleInput) => Promise<void>;
    onReset: () => Promise<void>;
    onClose: () => void;
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <SectionCard label={title} noGap contentSx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {children}
    </SectionCard>
);

const bodySx = { fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' } as const;

/** A list of "this option → that option" rows: each left option once. */
function OptionMapEditor({ setting, value, onChange, issue }: { setting: BuiltInSetting; value: BuiltInOptionPair[]; onChange: (next: BuiltInOptionPair[]) => void; issue: string | null }) {
    const used = new Set(value.map((p) => p.from));
    const free = setting.options.filter((o) => !used.has(o.value));
    const setRow = (i: number, patch: Partial<BuiltInOptionPair>) => onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)));
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{setting.label}</Typography>
            {value.length === 0 && <Typography sx={smallText}>No rows: nothing changes, whatever the {setting.fromLabel} becomes.</Typography>}
            {value.map((pair, i) => (
                <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <TextField
                        select
                        size="small"
                        label={setting.fromLabel}
                        value={pair.from}
                        slotProps={{ select: { clearTo: '' } }}
                        onChange={(e) => setRow(i, { from: e.target.value })}
                        sx={{ ...inputSx, flex: '1 1 180px', minWidth: 0 }}
                    >
                        {setting.options
                            .filter((o) => o.value === pair.from || !used.has(o.value))
                            .map((o) => (
                                <MenuItem key={o.value} value={o.value}>
                                    {o.label}
                                </MenuItem>
                            ))}
                    </TextField>
                    <ArrowForwardRoundedIcon aria-hidden sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)', display: { xs: 'none', sm: 'block' } }} />
                    <TextField
                        select
                        size="small"
                        label={setting.toLabel}
                        value={pair.to}
                        slotProps={{ select: { clearTo: '' } }}
                        onChange={(e) => setRow(i, { to: e.target.value })}
                        sx={{ ...inputSx, flex: '1 1 180px', minWidth: 0 }}
                    >
                        {setting.toOptions.map((o) => (
                            <MenuItem key={o.value} value={o.value}>
                                {o.label}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Tooltip title="Remove">
                        <IconButton aria-label={`Remove ${pair.from || 'this row'}`} sx={deleteIconButtonSx} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                            <DeleteOutlineRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Box>
            ))}
            {issue && <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-error-main)' }}>{issue}</Typography>}
            <Box>
                <Button
                    variant="outlined"
                    startIcon={<AddRoundedIcon />}
                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    disabled={free.length === 0 || setting.toOptions.length === 0}
                    onClick={() => onChange([...value, { from: free[0].value, to: setting.toOptions[0].value }])}
                >
                    Add {setting.fromLabel}
                </Button>
            </Box>
        </Box>
    );
}

/** What is wrong with a setting's value, or null. */
function settingIssue(setting: BuiltInSetting, value: BuiltInSettingValue): string | null {
    if (typeof value === 'number') {
        const [min, max] = [setting.min ?? 0, setting.max ?? Number.MAX_SAFE_INTEGER];
        return Number.isInteger(value) && value >= min && value <= max ? null : `Enter a whole number from ${min} to ${max}.`;
    }
    if (typeof value === 'string') return setting.options.some((o) => o.value === value) ? null : 'Pick an option.';
    const known = (options: BuiltInSetting['options'], v: string) => options.some((o) => o.value === v);
    return value.every((p) => known(setting.options, p.from) && known(setting.toOptions, p.to)) ? null : 'An option of a row no longer exists. Pick another or remove the row.';
}

/**
 * A built-in workflow rule (CRM-642): what the CRM does on its own inside a record's save. Its trigger and step are
 * fixed; an admin turns it off, narrows it with conditions on the record, changes its settings, or resets it.
 */
export function BuiltInRuleDialog({ module, rule, fields, saving, onSave, onReset, onClose }: BuiltInRuleDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const builtIn = rule.builtIn;
    const noun = recordNounOf(module);
    const [isActive, setIsActive] = useState(rule.isActive);
    const [conditions, setConditions] = useState<ConditionGroup>(rule.conditions);
    const [settings, setSettings] = useState<BuiltInSettingValues>(() => Object.fromEntries((builtIn?.settings ?? []).map((s) => [s.key, s.value])));
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // The rule runs inside the save: it tests the record's own fields (not related records or `run.…`).
    const ownFields = useMemo(() => fields.filter((f) => !f.key.includes('.')), [fields]);
    const conditionIssues = useMemo(() => {
        const out: Record<string, string> = {};
        for (const p of validateConditions(conditions, ownFields)) if (p.path.length > 0 && out[p.path[0]] === undefined) out[p.path[0]] = p.message;
        return out;
    }, [conditions, ownFields]);
    if (!builtIn) return null;

    const settingIssues = Object.fromEntries(builtIn.settings.map((s) => [s.key, settingIssue(s, settings[s.key] ?? s.value)]));
    const valid = Object.keys(conditionIssues).length === 0 && Object.values(settingIssues).every((v) => !v);

    const run = async (work: () => Promise<void>) => {
        setError(null);
        try {
            await work();
        } catch (err) {
            setError(errorMessage(err));
        }
    };
    const submit = () => {
        setTouched(true);
        if (valid) void run(() => onSave({ isActive, conditions, settings }));
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>Built-in workflow rule</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <Box>
                    <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{rule.name}</Typography>
                    {rule.description && <Typography sx={{ ...smallText, mt: 0.5 }}>{rule.description}</Typography>}
                    <Typography sx={{ ...smallText, mt: 0.5 }}>
                        This rule ships with the CRM and runs inside the save of the {noun}, so its result shows at once. Turn it off, narrow it with conditions or change
                        its settings; its trigger and step stay as they are.
                    </Typography>
                </Box>

                <Section title="When">
                    <Typography sx={bodySx}>{builtIn.when}.</Typography>
                </Section>

                <Section title="If">
                    <ConditionBuilder
                        value={conditions}
                        onChange={setConditions}
                        fields={ownFields}
                        issues={touched ? conditionIssues : {}}
                        allowChanges={builtIn.changeTests}
                        emptyText={`No conditions: the rule runs for every ${noun} the trigger picks.`}
                    />
                    <Typography sx={smallText}>Conditions test the {noun}&apos;s own fields.</Typography>
                </Section>

                <Section title="Then">
                    <Typography sx={bodySx}>{builtIn.does}.</Typography>
                    {builtIn.settings.map((setting) => {
                        const value = settings[setting.key] ?? setting.value;
                        const issue = touched ? settingIssues[setting.key] : null;
                        if (typeof value === 'number') {
                            return (
                                <TextField
                                    key={setting.key}
                                    type="number"
                                    size="small"
                                    label={setting.label}
                                    value={Number.isNaN(value) ? '' : value}
                                    onChange={(e) => setSettings((s) => ({ ...s, [setting.key]: e.target.value === '' ? Number.NaN : Number(e.target.value) }))}
                                    error={Boolean(issue)}
                                    helperText={issue ?? `${setting.min ?? 0} to ${setting.max ?? ''}`.trim()}
                                    slotProps={{ htmlInput: { min: setting.min, max: setting.max, step: 1 } }}
                                    sx={{ ...inputSx, width: { xs: '100%', sm: 320 } }}
                                />
                            );
                        }
                        if (typeof value === 'string') {
                            return (
                                <TextField
                                    key={setting.key}
                                    select
                                    size="small"
                                    label={setting.label}
                                    value={setting.options.some((o) => o.value === value) ? value : ''}
                                    slotProps={{ select: { clearTo: '' } }}
                                    onChange={(e) => setSettings((s) => ({ ...s, [setting.key]: e.target.value }))}
                                    error={Boolean(issue)}
                                    helperText={issue ?? undefined}
                                    sx={{ ...inputSx, width: { xs: '100%', sm: 320 } }}
                                >
                                    {setting.options.map((o) => (
                                        <MenuItem key={o.value} value={o.value}>
                                            {o.label}
                                        </MenuItem>
                                    ))}
                                </TextField>
                            );
                        }
                        return <OptionMapEditor key={setting.key} setting={setting} value={value} onChange={(next) => setSettings((s) => ({ ...s, [setting.key]: next }))} issue={issue} />;
                    })}
                </Section>

                {touched && !valid && <Alert severity="warning">Some settings above need fixing before the rule can be saved.</Alert>}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <FormControlLabel
                    sx={{ mr: 'auto', '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }}
                    control={<Checkbox size="small" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />}
                    label="Rule is on"
                />
                <SaveActions
                    onSave={submit}
                    onCancel={onClose}
                    saving={saving}
                    saveLabel="Save rule"
                    cancelDisabled={saving}
                    reset={{ onClick: () => void run(onReset), disabled: saving || builtIn.pristine, tooltip: 'On, without conditions, with the built-in settings' }}
                />
            </DialogActions>
        </Dialog>
    );
}
