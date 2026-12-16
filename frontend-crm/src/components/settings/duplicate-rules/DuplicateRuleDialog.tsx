'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    FormControlLabel,
    FormHelperText,
    InputLabel,
    MenuItem,
    Radio,
    RadioGroup,
    Select,
    TextField,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import {
    ACTION_DESCRIPTIONS,
    ACTION_LABELS,
    ALLOWED_TARGET_MODULES,
    METHOD_LABELS,
    MODULE_LABELS,
    ON_UPDATE_LABELS,
    targetFieldLabel,
    VALUE_TYPE_DESCRIPTIONS,
} from '@/lib/duplicates/catalog';
import {
    DUP_ACTIONS,
    LABEL_MAX_LENGTH,
    ON_UPDATE_OPTIONS,
    describeRule,
    validateModuleRules,
    type DupAction,
    type DuplicateRule,
    type DuplicateTarget,
    type DupModule,
    type MatchMethod,
    type OnUpdate,
    type TargetScope,
} from '@/lib/duplicates/rules';
import { defaultTargets, targetFieldsFor, type RuleFields } from './duplicateRulesUi';
import { DuplicateTestPanel } from './DuplicateTestPanel';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

export interface DuplicateRuleDialogProps {
    module: DupModule;
    /** The rule to edit, or a new one (not yet in `rules`). */
    rule: DuplicateRule;
    /** The module's draft rule list (the edited rule is replaced in it for validation and testing). */
    rules: DuplicateRule[];
    /** The fields rules may be on (every field of the module's form, CRM-462) and the ones they can't be on. */
    ruleFields: RuleFields;
    onSave: (rule: DuplicateRule) => void;
    onClose: () => void;
}

const sectionTitleSx = { fontSize: '0.78rem', fontWeight: 700, color: 'var(--crm-slate-900)', mb: 0.75, ...sectionTitleCaseSx } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;

/**
 * Add / edit one duplicate rule (Admin › Duplicate Rules, DAT-01). Combinations the rules can't take are disabled up
 * front (a field's methods, a module's comparable columns, Block on similar names); anything else
 * `validateModuleRules` rejects shows inline. A built-in rule keeps its field and comparison; a floor (a database
 * index) only its name can change.
 */
export function DuplicateRuleDialog({ module, rule, rules, ruleFields, onSave, onClose }: DuplicateRuleDialogProps) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
    const [draft, setDraft] = useState<DuplicateRule>(rule);
    const [submitted, setSubmitted] = useState(false);
    const [testOpen, setTestOpen] = useState(false);
    const floor = Boolean(draft.locked);
    const builtIn = draft.builtIn;
    const fuzzy = draft.method === 'fuzzyName';
    const catalog = ruleFields.fields[module];
    const fieldDef = catalog[draft.field];
    // Every field of the form: built-in fields, then custom fields, then the ones no rule can be on (greyed out, with why).
    const unavailable = useMemo(() => new Map(ruleFields.unavailable[module].map((f) => [f.key, f])), [ruleFields, module]);
    const fieldGroup = (field: string) => (unavailable.has(field) ? "Can't have a rule" : catalog[field]?.custom ? 'Custom fields' : 'Form fields');
    const fieldOptions = useMemo(() => {
        const keys = [...Object.keys(catalog), ...unavailable.keys()];
        const order = ['Form fields', 'Custom fields', "Can't have a rule"];
        return keys.map((key, i) => ({ key, i })).sort((a, b) => order.indexOf(fieldGroup(a.key)) - order.indexOf(fieldGroup(b.key)) || a.i - b.i).map((o) => o.key);
        // fieldGroup reads `catalog` and `unavailable` only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [catalog, unavailable]);
    const fieldLabel = (field: string) => catalog[field]?.label ?? unavailable.get(field)?.label ?? field;

    const index = rules.findIndex((r) => r.id === rule.id);
    const list = useMemo(() => (index >= 0 ? rules.map((r, i) => (i === index ? draft : r)) : [...rules, draft]), [rules, index, draft]);
    const position = index >= 0 ? index : rules.length;
    const issues = useMemo(() => validateModuleRules(module, list, { fields: catalog }), [module, list, catalog]);
    const mine = issues.filter((issue) => issue.path[0] === position);
    const listIssues = issues.filter((issue) => issue.path.length === 0);
    const issueAt = (...path: (string | number)[]) =>
        mine.filter((issue) => path.every((p, i) => issue.path[i + 1] === p)).map((issue) => issue.message)[0];
    const show = (message?: string) => (submitted ? message : undefined);

    const setField = (field: string) => {
        const def = catalog[field];
        if (!def) return;
        const method = def.methods.includes(draft.method) ? draft.method : def.methods[0];
        setDraft((d) => ({
            ...d,
            field,
            method,
            targets: defaultTargets(catalog, module, field, method),
            action: method === 'fuzzyName' && d.action === 'block' ? 'warn' : d.action,
        }));
    };

    const setMethod = (method: MatchMethod) =>
        setDraft((d) => ({
            ...d,
            method,
            // Keep the targets that still fit; fill in the defaults when none do.
            targets: (() => {
                const kept = d.targets
                    .map((t) => ({ ...t, fields: t.fields.filter((f) => targetFieldsFor(catalog, module, d.field, method, t.module).includes(f)) }))
                    .filter((t) => t.fields.length > 0);
                return kept.length > 0 ? kept : defaultTargets(catalog, module, d.field, method);
            })(),
            action: method === 'fuzzyName' && d.action === 'block' ? 'warn' : d.action,
        }));

    const targetOf = (target: DupModule) => draft.targets.find((t) => t.module === target);
    const setTarget = (target: DupModule, next: DuplicateTarget | null) =>
        setDraft((d) => {
            const others = d.targets.filter((t) => t.module !== target);
            if (!next) return { ...d, targets: others };
            // Kept in the order of the allowed modules, so the description reads the same each time.
            const order = ALLOWED_TARGET_MODULES[module];
            return { ...d, targets: [...others, next].sort((a, b) => order.indexOf(a.module) - order.indexOf(b.module)) };
        });

    const save = () => {
        setSubmitted(true);
        if (mine.length > 0 || listIssues.length > 0) return;
        onSave({ ...draft, label: draft.label.trim() });
    };

    return (
        <Dialog
            open
            onClose={onClose}
            fullScreen={fullScreen}
            fullWidth
            maxWidth="md"
            scroll="paper"
            aria-labelledby="duplicate-rule-dialog-title"
            slotProps={{
                paper: {
                    sx: {
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        backgroundImage: 'none',
                        borderRadius: fullScreen ? 0 : '14px',
                        border: fullScreen ? 'none' : '1px solid var(--mui-palette-border-main)',
                    },
                },
            }}
        >
            <DialogTitle id="duplicate-rule-dialog-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', px: { xs: 2, sm: 3 } }}>
                {index >= 0 ? 'Edit duplicate rule' : 'Add duplicate rule'}
                <Typography sx={{ ...hintSx, fontSize: '0.78rem', mt: 0.25 }}>{MODULE_LABELS[module]}</Typography>
            </DialogTitle>
            <DialogContent dividers sx={{ px: { xs: 2, sm: 3 }, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
                {floor && (
                    <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        A database unique index enforces this rule, so it always blocks and only its name can change.
                    </Alert>
                )}

                <TextField
                    size="small"
                    label="Name"
                    required
                    value={draft.label}
                    onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
                    placeholder="e.g. Same mobile number"
                    error={Boolean(show(issueAt('label')))}
                    helperText={show(issueAt('label'))}
                    sx={inputSx}
                    slotProps={{ htmlInput: { maxLength: LABEL_MAX_LENGTH } }}
                />

                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                    <Autocomplete
                        size="small"
                        disableClearable
                        options={fieldOptions}
                        value={draft.field}
                        groupBy={fieldGroup}
                        getOptionLabel={fieldLabel}
                        getOptionDisabled={(field) => unavailable.has(field)}
                        renderOption={({ key, ...props }, field) => (
                            <li key={key} {...props}>
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.84rem' }}>{fieldLabel(field)}</Typography>
                                    {unavailable.has(field) && <Typography sx={hintSx}>{unavailable.get(field)?.reason}</Typography>}
                                </Box>
                            </li>
                        )}
                        onChange={(_, field) => field && setField(field)}
                        disabled={builtIn}
                        renderInput={(params) => (
                            <TextField
                                {...params}
                                label="Field"
                                sx={inputSx}
                                error={Boolean(show(issueAt('field')))}
                                helperText={
                                    show(issueAt('field')) ??
                                    (builtIn
                                        ? "A built-in rule's field can't change."
                                        : fieldDef?.valueType
                                          ? `Compared with the same field of other ${MODULE_LABELS[module]} records: ${VALUE_TYPE_DESCRIPTIONS[fieldDef.valueType]}.`
                                          : 'Any field of the form. The field of the record being saved.')
                                }
                            />
                        )}
                    />
                    <FormControl size="small" sx={inputSx} disabled={builtIn} error={Boolean(show(issueAt('method')))}>
                        <InputLabel id="duplicate-rule-method">Compare as</InputLabel>
                        <Select labelId="duplicate-rule-method" label="Compare as" value={draft.method} onChange={(e) => setMethod(e.target.value as MatchMethod)}>
                            {(fieldDef?.methods ?? [draft.method]).map((method) => (
                                <MenuItem key={method} value={method}>
                                    {METHOD_LABELS[method]}
                                </MenuItem>
                            ))}
                        </Select>
                        <FormHelperText>{show(issueAt('method')) ?? (builtIn ? "A built-in rule's comparison can't change." : 'How values are compared.')}</FormHelperText>
                    </FormControl>
                </Box>

                <Box>
                    <Typography sx={sectionTitleSx}>Compare with</Typography>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                        {ALLOWED_TARGET_MODULES[module].map((target) => {
                            const columns = targetFieldsFor(catalog, module, draft.field, draft.method, target);
                            const current = targetOf(target);
                            const unavailable = columns.length === 0;
                            const fieldsIssue = current ? show(issueAt('targets', draft.targets.indexOf(current), 'fields')) : undefined;
                            const scopeIssue = current ? show(issueAt('targets', draft.targets.indexOf(current), 'scope')) : undefined;
                            return (
                                <Box
                                    key={target}
                                    sx={{
                                        display: 'grid',
                                        gridTemplateColumns: {
                                            xs: 'minmax(0, 1fr)',
                                            md: target === 'leads' ? 'minmax(0, 0.7fr) minmax(0, 1.5fr) minmax(0, 0.8fr)' : 'minmax(0, 0.7fr) minmax(0, 2.3fr)',
                                        },
                                        gap: 1.25,
                                        alignItems: 'start',
                                        p: 1.25,
                                        borderRadius: '10px',
                                        border: '1px solid var(--mui-palette-border-main)',
                                        backgroundColor: current ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                                    }}
                                >
                                    <FormControlLabel
                                        sx={{ m: 0, minHeight: 40 }}
                                        control={
                                            <Checkbox
                                                checked={Boolean(current)}
                                                disabled={floor || unavailable}
                                                onChange={(e) =>
                                                    setTarget(target, e.target.checked ? { module: target, fields: columns, scope: target === 'leads' ? 'open' : 'live' } : null)
                                                }
                                            />
                                        }
                                        label={
                                            <Box>
                                                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{MODULE_LABELS[target]}</Typography>
                                                {unavailable && <Typography sx={hintSx}>Nothing to compare with</Typography>}
                                            </Box>
                                        }
                                    />
                                    {!unavailable && (
                                        <Autocomplete
                                            multiple
                                            size="small"
                                            disableClearable
                                            options={columns}
                                            value={current?.fields ?? []}
                                            getOptionLabel={(f) => targetFieldLabel(target, f, ruleFields.fields)}
                                            disabled={floor || !current}
                                            onChange={(_, fields) => current && setTarget(target, { ...current, fields })}
                                            renderInput={(params) => (
                                                <TextField {...params} label={`${MODULE_LABELS[target]} fields`} sx={inputSx} error={Boolean(fieldsIssue)} helperText={fieldsIssue} />
                                            )}
                                        />
                                    )}
                                    {!unavailable && target === 'leads' && (
                                        <FormControl size="small" sx={inputSx} disabled={floor || !current} error={Boolean(scopeIssue)}>
                                            <InputLabel id={`duplicate-rule-scope-${target}`}>Which leads</InputLabel>
                                            <Select
                                                labelId={`duplicate-rule-scope-${target}`}
                                                label="Which leads"
                                                value={current?.scope ?? 'open'}
                                                onChange={(e) => current && setTarget(target, { ...current, scope: e.target.value as TargetScope })}
                                            >
                                                <MenuItem value="open">Open leads</MenuItem>
                                                <MenuItem value="live">All live leads</MenuItem>
                                            </Select>
                                            {scopeIssue && <FormHelperText>{scopeIssue}</FormHelperText>}
                                        </FormControl>
                                    )}
                                </Box>
                            );
                        })}
                    </Box>
                    {show(issueAt('targets')) && (
                        <Typography role="alert" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)', mt: 0.75 }}>
                            {show(issueAt('targets'))}
                        </Typography>
                    )}
                    {draft.targets.length > 0 && <Typography sx={{ ...hintSx, mt: 0.75 }}>{describeRule(draft, module, ruleFields.fields)}</Typography>}
                </Box>

                <Box>
                    <Typography id="duplicate-rule-action" sx={sectionTitleSx}>
                        On a match
                    </Typography>
                    <RadioGroup
                        aria-labelledby="duplicate-rule-action"
                        value={draft.action}
                        onChange={(e) => setDraft((d) => ({ ...d, action: e.target.value as DupAction }))}
                        sx={{ gap: 0.25 }}
                    >
                        {DUP_ACTIONS.map((action) => (
                            <FormControlLabel
                                key={action}
                                value={action}
                                disabled={floor || (action === 'block' && fuzzy)}
                                control={<Radio size="small" />}
                                sx={{ m: 0, alignItems: 'flex-start', minHeight: 40, '& .MuiRadio-root': { mt: -0.5 } }}
                                label={
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{ACTION_LABELS[action]}</Typography>
                                        <Typography sx={hintSx}>
                                            {action === 'block' && fuzzy
                                                ? 'Not for similar names: different records may have similar names.'
                                                : ACTION_DESCRIPTIONS[action].charAt(0).toUpperCase() + ACTION_DESCRIPTIONS[action].slice(1) + '.'}
                                        </Typography>
                                    </Box>
                                }
                            />
                        ))}
                    </RadioGroup>
                    {show(issueAt('action')) && (
                        <Typography role="alert" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>
                            {show(issueAt('action'))}
                        </Typography>
                    )}
                </Box>

                <FormControl size="small" sx={{ ...inputSx, maxWidth: { sm: 360 } }} disabled={floor} error={Boolean(show(issueAt('onUpdate')))}>
                    <InputLabel id="duplicate-rule-on-update">When editing a record</InputLabel>
                    <Select
                        labelId="duplicate-rule-on-update"
                        label="When editing a record"
                        value={draft.onUpdate}
                        onChange={(e) => setDraft((d) => ({ ...d, onUpdate: e.target.value as OnUpdate }))}
                    >
                        {ON_UPDATE_OPTIONS.map((option) => (
                            <MenuItem key={option} value={option}>
                                {ON_UPDATE_LABELS[option]}
                            </MenuItem>
                        ))}
                    </Select>
                    <FormHelperText>{show(issueAt('onUpdate')) ?? 'A new record and a restore are always checked.'}</FormHelperText>
                </FormControl>

                {submitted && (mine.length > 0 || listIssues.length > 0) && (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {[...listIssues, ...mine].map((issue) => issue.message).filter((m, i, all) => all.indexOf(m) === i).join(' ')}
                    </Alert>
                )}

                <Box sx={{ borderTop: '1px solid var(--mui-palette-border-light)', pt: 1.5 }}>
                    <Button
                        onClick={() => setTestOpen((o) => !o)}
                        aria-expanded={testOpen}
                        endIcon={<ExpandMoreRoundedIcon sx={{ transform: testOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                        sx={{ ...secondaryButtonSx, minHeight: 40, px: 1.5 }}
                    >
                        Test this rule
                    </Button>
                    <Collapse in={testOpen} unmountOnExit>
                        <Box sx={{ pt: 1.5 }}>
                            <DuplicateTestPanel module={module} rules={list} catalog={catalog} fields={[draft.field]} idPrefix={`duplicate-rule-test-${draft.id}`} />
                        </Box>
                    </Collapse>
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={save} sx={{ ...primaryButtonSx, minHeight: 40 }}>
                    {index >= 0 ? 'Apply' : 'Add rule'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
