'use client';

import React from 'react';
import { Autocomplete, Box, Button, IconButton, InputAdornment, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import { Select } from '@/components/common/Select';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { AsyncOptionsControl } from '@/components/common/TableFilter/TableFilterModal';
import type { AsyncFilterOptions } from '@/components/common/TableFilter/types';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import {
    MAX_DEPTH,
    MAX_RULES,
    OPERATORS_BY_KIND,
    OPERATOR_LABELS,
    isConditionGroup,
    type ConditionField,
    type ConditionFieldUnit,
    type ConditionGroup,
    type ConditionNode,
    type ConditionOperator,
    type ConditionProblem,
    type ConditionRule,
} from '@/lib/conditions/conditions';
import { keyedOption } from '@/components/common/keyedOption';

/** The "changed" tests: only rules that run on updates offer them (auto-assignment runs on create, workflows on updates too). */
const CHANGE_OPS: ReadonlySet<ConditionOperator> = new Set(['changed', 'changed_to', 'changed_from']);
const NO_VALUE: ReadonlySet<ConditionOperator> = new Set(['today', 'yesterday', 'tomorrow', 'this_week', 'this_month', 'last_7_days', 'last_30_days', 'next_7_days', 'empty', 'not_empty', 'changed']);
const DAY_COUNT: ReadonlySet<ConditionOperator> = new Set(['within_next_days', 'within_last_days', 'older_than_days']);
const LIST_OPS: ReadonlySet<ConditionOperator> = new Set(['in', 'not_in']);

/** Picks values from a list: "is any of" tests, and "changed to / from" on a dropdown. */
const isListOp = (op: ConditionOperator, field: ConditionField | undefined) => LIST_OPS.has(op) || (field?.kind === 'options' && (op === 'changed_to' || op === 'changed_from'));

export const operatorsFor = (field: ConditionField | undefined, allowChanges = false): ConditionOperator[] =>
    field ? OPERATORS_BY_KIND[field.kind].filter((op) => allowChanges || !CHANGE_OPS.has(op)) : [];

/** A new condition on `field` with its first operator. */
export function newCondition(field: ConditionField, allowChanges = false): ConditionRule {
    const op = operatorsFor(field, allowChanges)[0];
    return isListOp(op, field) ? { field: field.key, op, values: [] } : field.kind === 'boolean' ? { field: field.key, op, value: 'yes' } : { field: field.key, op, value: '' };
}

const selectSx = { fontSize: '0.84rem', borderRadius: '8px', backgroundColor: 'var(--mui-palette-background-paper)' } as const;
const addButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.8rem',
    color: 'var(--crm-text-blue-700)',
    minHeight: 32,
    '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)' },
} as const;

/**
 * A field the builder offers: the engine's field, plus what a picker of its values may need. `labelOf` names a chosen
 * value the options no longer list; `searchOptions` finds options on the server as the user types (values from a
 * large table, as in the Filter dialog). `group` is the heading the field picker lists it under (fields of one group
 * must follow each other); without any, the picker is one plain list.
 */
export type ConditionBuilderField = ConditionField & Pick<AsyncFilterOptions, 'searchOptions'> & { labelOf?: (value: string) => string | undefined; group?: string };

/** A condition's place in the tree as the key of `issues`: its index, or the indexes down to it joined by "." (`1.0`). */
export const conditionPathKey = (path: readonly number[]) => path.join('.');

/** `validateConditions` problems as the builder's `issues` (the first message of each condition). */
export function conditionIssues(problems: readonly ConditionProblem[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of problems) if (p.path.length > 0 && out[conditionPathKey(p.path)] === undefined) out[conditionPathKey(p.path)] = p.message;
    return out;
}

/** How many conditions a tree holds, groups not counted. */
export const countConditions = (group: ConditionGroup): number => group.conditions.reduce((n, node) => n + (isConditionGroup(node) ? countConditions(node) : 1), 0);

interface ConditionBuilderProps {
    value: ConditionGroup;
    onChange: (next: ConditionGroup) => void;
    fields: readonly ConditionBuilderField[];
    /** Messages by condition path (`conditionPathKey`; a top-level condition's is its index). From `validateConditions`. */
    issues?: Record<string, string>;
    disabled?: boolean;
    /** Offer "changed", "changed to" and "changed from" (rules that run when a record is updated). */
    allowChanges?: boolean;
    /** Shown while there are no conditions. */
    emptyText?: string;
    /**
     * Levels of groups the builder makes: 1 (default) is one list, as the rule editors of auto-assignment and workflows
     * need; up to the engine's 3, a group can hold groups ("Add group": AND inside OR, and the other way round).
     */
    maxDepth?: number;
}

/** What every level of the builder shares. */
interface BuilderContext {
    fields: readonly ConditionBuilderField[];
    byKey: ReadonlyMap<string, ConditionBuilderField>;
    issues: Record<string, string>;
    disabled?: boolean;
    allowChanges: boolean;
    maxDepth: number;
    /** No room for another condition (the engine's limit, counted over the whole tree). */
    full: boolean;
}

/**
 * The conditions of a rule or a report (F-02): match all / any, then field, operator and value per condition, the
 * value input following the field's kind. With `maxDepth` above 1 a group can hold groups, each with its own
 * all / any; otherwise nested groups made through the API are kept and shown as one line.
 */
export function ConditionBuilder({
    value,
    onChange,
    fields,
    issues = {},
    disabled,
    allowChanges = false,
    emptyText = 'No conditions: the rule takes every new record.',
    maxDepth = 1,
}: ConditionBuilderProps) {
    const context: BuilderContext = {
        fields,
        byKey: new Map(fields.map((f) => [f.key, f])),
        issues,
        disabled,
        allowChanges,
        maxDepth: Math.min(Math.max(1, maxDepth), MAX_DEPTH),
        full: countConditions(value) >= MAX_RULES,
    };
    return <GroupEditor group={value} onChange={onChange} path={[]} context={context} emptyText={emptyText} />;
}

/** One group: its all / any choice, its conditions and groups, and the buttons that add to it. */
function GroupEditor({
    group,
    onChange,
    onRemove,
    path,
    context,
    emptyText,
}: {
    group: ConditionGroup;
    onChange: (next: ConditionGroup) => void;
    /** Nested groups only. */
    onRemove?: () => void;
    path: number[];
    context: BuilderContext;
    emptyText: string;
}) {
    const { fields, byKey, issues, disabled, allowChanges, maxDepth, full } = context;
    const depth = path.length + 1;
    const nested = depth > 1;
    const setAt = (i: number, node: ConditionNode) => onChange({ ...group, conditions: group.conditions.map((c, j) => (j === i ? node : c)) });
    const remove = (i: number) => onChange({ ...group, conditions: group.conditions.filter((_, j) => j !== i) });
    const append = (node: ConditionNode) => onChange({ ...group, conditions: [...group.conditions, node] });
    const matchSelect = (
        <Select
            size="small"
            value={group.match}
            disabled={disabled}
            onChange={(e) => onChange({ ...group, match: e.target.value as 'all' | 'any' })}
            inputProps={{ 'aria-label': 'Match' }}
            sx={{ ...selectSx, minWidth: 120 }}
        >
            <MenuItem value="all">{maxDepth > 1 ? 'all of these hold (AND)' : 'all of these hold'}</MenuItem>
            <MenuItem value="any">{maxDepth > 1 ? 'any of these holds (OR)' : 'any of these holds'}</MenuItem>
        </Select>
    );

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
                minWidth: 0,
                ...(nested
                    ? { p: 1, pl: 1.25, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', borderLeft: '3px solid var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-background-paper)' }
                    : {}),
            }}
        >
            {nested ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>Group where</Typography>
                        {matchSelect}
                    </Box>
                    <RemoveButton label="Remove group" onClick={() => onRemove?.()} disabled={disabled} />
                </Box>
            ) : group.conditions.length === 0 ? (
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>{emptyText}</Typography>
            ) : (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>Records where</Typography>
                    {matchSelect}
                </Box>
            )}
            {nested && group.conditions.length === 0 && (
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>This group is empty. Add a condition to it, or remove it.</Typography>
            )}
            {group.conditions.map((node, i) => {
                const here = [...path, i];
                if (isConditionGroup(node)) {
                    if (depth < maxDepth) {
                        return <GroupEditor key={i} group={node} onChange={(next) => setAt(i, next)} onRemove={() => remove(i)} path={here} context={context} emptyText={emptyText} />;
                    }
                    return (
                        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography sx={{ flex: 1, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                                A group of {countConditions(node)} conditions (made outside this screen)
                            </Typography>
                            <RemoveButton label="Remove group" onClick={() => remove(i)} disabled={disabled} />
                        </Box>
                    );
                }
                return (
                    <ConditionRow
                        key={i}
                        rule={node}
                        field={byKey.get(node.field)}
                        fields={fields}
                        issue={issues[conditionPathKey(here)]}
                        disabled={disabled}
                        allowChanges={allowChanges}
                        onChange={(rule) => setAt(i, rule)}
                        onRemove={() => remove(i)}
                    />
                );
            })}
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                <Button
                    size="small"
                    startIcon={<AddRoundedIcon fontSize="small" />}
                    onClick={() => fields[0] && append(newCondition(fields[0], allowChanges))}
                    disabled={disabled || fields.length === 0 || full}
                    sx={addButtonSx}
                >
                    Add condition
                </Button>
                {depth < maxDepth && (
                    <Button
                        size="small"
                        startIcon={<AddRoundedIcon fontSize="small" />}
                        // A new group starts with the other choice: OR inside AND, AND inside OR.
                        onClick={() => fields[0] && append({ match: group.match === 'all' ? 'any' : 'all', conditions: [newCondition(fields[0], allowChanges)] })}
                        disabled={disabled || fields.length === 0 || full}
                        sx={addButtonSx}
                    >
                        Add group
                    </Button>
                )}
            </Box>
        </Box>
    );
}

function RemoveButton({ onClick, disabled, label = 'Remove condition' }: { onClick: () => void; disabled?: boolean; label?: string }) {
    return (
        <Tooltip title={label}>
            <span>
                <IconButton
                    size="small"
                    aria-label={label}
                    onClick={onClick}
                    disabled={disabled}
                    sx={{ width: 36, height: 36, color: 'var(--mui-palette-text-muted)', '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}
                >
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </span>
        </Tooltip>
    );
}

function ConditionRow({
    rule,
    field,
    fields,
    issue,
    disabled,
    allowChanges,
    onChange,
    onRemove,
}: {
    rule: ConditionRule;
    field: ConditionBuilderField | undefined;
    fields: readonly ConditionBuilderField[];
    issue?: string;
    disabled?: boolean;
    allowChanges: boolean;
    onChange: (rule: ConditionRule) => void;
    onRemove: () => void;
}) {
    const ops = operatorsFor(field, allowChanges);
    const setOp = (op: ConditionOperator) => {
        if (isListOp(op, field)) onChange({ field: rule.field, op, values: rule.values ?? [] });
        else if (NO_VALUE.has(op)) onChange({ field: rule.field, op });
        else onChange({ field: rule.field, op, value: field?.kind === 'boolean' ? (rule.value ?? 'yes') : '', ...(op === 'between' ? { value2: '' } : {}) });
    };

    return (
        <Box
            sx={{
                p: 1,
                borderRadius: '10px',
                border: `1px solid ${issue ? 'var(--mui-palette-error-softBorder)' : 'var(--mui-palette-border-main)'}`,
                backgroundColor: 'var(--mui-palette-background-subtle)',
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: 'minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1.4fr) auto' }, gap: 1, alignItems: 'start' }}>
                <Autocomplete
                    size="small"
                    options={fields as ConditionBuilderField[]}
                    value={field ?? null}
                    disabled={disabled}
                    groupBy={fields.some((f) => f.group) ? (f) => f.group ?? '' : undefined}
                    getOptionLabel={(f) => f.label}
                    isOptionEqualToValue={(a, b) => a.key === b.key}
                    renderOption={(props, f) => keyedOption(props, f.key, f.label)}
                    onChange={(_, next) => next && onChange(newCondition(next, allowChanges))}
                    renderInput={(params) => <TextField {...params} placeholder="Field" sx={inputSx} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Field' } }} />}
                    sx={{ minWidth: 0 }}
                />
                <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                    <RemoveButton onClick={onRemove} disabled={disabled} />
                </Box>
                <Select
                    size="small"
                    value={ops.includes(rule.op) ? rule.op : ''}
                    disabled={disabled || !field}
                    onChange={(e) => setOp(e.target.value as ConditionOperator)}
                    inputProps={{ 'aria-label': 'Test' }}
                    sx={{ ...selectSx, gridColumn: { xs: '1 / -1', md: 'auto' } }}
                >
                    {ops.map((op) => (
                        <MenuItem key={op} value={op} sx={{ fontSize: '0.84rem' }}>
                            {OPERATOR_LABELS[op]}
                        </MenuItem>
                    ))}
                </Select>
                <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, minWidth: 0 }}>
                    <ValueInput rule={rule} field={field} disabled={disabled} onChange={onChange} />
                </Box>
                <Box sx={{ display: { xs: 'none', md: 'block' } }}>
                    <RemoveButton onClick={onRemove} disabled={disabled} />
                </Box>
            </Box>
            {issue && (
                <Typography role="alert" sx={{ mt: 0.5, fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>
                    {issue}
                </Typography>
            )}
        </Box>
    );
}

/**
 * What a number box asks for, so nobody has to guess (CRM-668): the kind of number with an example, and the ₹ or %
 * sign beside it where the field has one. Amounts in the record's own currency (a quotation may be in dollars) get no
 * sign.
 */
const NUMBER_HINTS: Readonly<Record<ConditionFieldUnit | 'number' | 'days', { hint: string; sign?: { text: string; at: 'start' | 'end' } }>> = {
    number: { hint: 'Number, e.g. 10' },
    days: { hint: 'Days, e.g. 7' },
    amount: { hint: 'Amount, e.g. 5000' },
    rupees: { hint: 'Amount in rupees, e.g. 50000', sign: { text: '₹', at: 'start' } },
    percent: { hint: 'Percent, e.g. 10', sign: { text: '%', at: 'end' } },
};

function ValueInput({ rule, field, disabled, onChange }: { rule: ConditionRule; field: ConditionBuilderField | undefined; disabled?: boolean; onChange: (rule: ConditionRule) => void }) {
    if (!field || NO_VALUE.has(rule.op)) return null;
    const numberHint = DAY_COUNT.has(rule.op) || field.kind === 'days' ? NUMBER_HINTS.days : field.kind === 'number' ? NUMBER_HINTS[field.unit ?? 'number'] : undefined;
    const sign = numberHint?.sign;
    const text = (props: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; type?: string; numeric?: boolean }) => (
        <TextField
            size="small"
            fullWidth
            type={props.type}
            value={props.value}
            disabled={disabled}
            onChange={(e) => props.onChange(e.target.value)}
            placeholder={props.placeholder ?? props.label}
            sx={inputSx}
            slotProps={{
                htmlInput: { 'aria-label': props.label, ...(props.numeric ? { inputMode: 'decimal' } : {}) },
                ...(sign
                    ? {
                          input: {
                              [sign.at === 'start' ? 'startAdornment' : 'endAdornment']: (
                                  <InputAdornment position={sign.at} sx={{ '& .MuiTypography-root': { fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)' } }}>
                                      {sign.text}
                                  </InputAdornment>
                              ),
                          },
                      }
                    : {}),
            }}
        />
    );

    if (field.kind === 'options' && isListOp(rule.op, field)) {
        if (field.searchOptions) {
            return <AsyncOptionsControl field={field} condition={{ op: 'in', values: rule.values ?? [] }} disabled={disabled} onChange={(c) => onChange({ ...rule, values: c?.values ?? [] })} />;
        }
        const options = field.options ?? [];
        const picked = (rule.values ?? []).map((v) => options.find((o) => o.value.toLowerCase() === v.toLowerCase()) ?? { value: v, label: field.labelOf?.(v) ?? v });
        return (
            <Autocomplete
                multiple
                size="small"
                options={options as { value: string; label: string }[]}
                value={picked}
                disabled={disabled}
                getOptionLabel={(o) => o.label}
                isOptionEqualToValue={(a, b) => a.value.toLowerCase() === b.value.toLowerCase()}
                renderOption={(props, o) => keyedOption(props, o.value, o.label)}
                onChange={(_, next) => onChange({ ...rule, values: next.map((o) => o.value) })}
                renderInput={(params) => <TextField {...params} placeholder={picked.length ? '' : 'Pick values'} sx={inputSx} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Values' } }} />}
            />
        );
    }
    if (field.kind === 'boolean') {
        return (
            <Select size="small" fullWidth value={rule.value === 'no' ? 'no' : 'yes'} disabled={disabled} onChange={(e) => onChange({ ...rule, value: e.target.value })} inputProps={{ 'aria-label': 'Value' }} sx={selectSx}>
                <MenuItem value="yes">Yes</MenuItem>
                <MenuItem value="no">No</MenuItem>
            </Select>
        );
    }
    const isDate = field.kind === 'date' && !DAY_COUNT.has(rule.op);
    const numeric = field.kind === 'number' || field.kind === 'days' || DAY_COUNT.has(rule.op);
    const type = isDate ? 'date' : undefined;
    if (rule.op === 'between') {
        return (
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', minWidth: 0 }}>
                {text({ value: rule.value ?? '', onChange: (v) => onChange({ ...rule, value: v }), label: 'From', type, numeric })}
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>and</Typography>
                {text({ value: rule.value2 ?? '', onChange: (v) => onChange({ ...rule, value2: v }), label: 'To', type, numeric })}
            </Box>
        );
    }
    return text({ value: rule.value ?? '', onChange: (v) => onChange({ ...rule, value: v }), label: DAY_COUNT.has(rule.op) ? 'Days' : 'Value', placeholder: numberHint?.hint, type, numeric });
}
