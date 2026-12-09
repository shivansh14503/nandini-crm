'use client';

import React from 'react';
import { Autocomplete, Box, Button, IconButton, MenuItem, Select, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import {
    MAX_RULES,
    OPERATORS_BY_KIND,
    OPERATOR_LABELS,
    isConditionGroup,
    type ConditionField,
    type ConditionGroup,
    type ConditionOperator,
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

interface ConditionBuilderProps {
    value: ConditionGroup;
    onChange: (next: ConditionGroup) => void;
    fields: readonly ConditionField[];
    /** Messages by condition index (from `validateConditions`). */
    issues?: Record<number, string>;
    disabled?: boolean;
    /** Offer "changed", "changed to" and "changed from" (rules that run when a record is updated). */
    allowChanges?: boolean;
    /** Shown while there are no conditions. */
    emptyText?: string;
}

/**
 * The condition list of a rule (F-02 conditions, one level: what the rule editors of auto-assignment and workflows need): match all / any, then field,
 * operator and value per condition, the value input following the field's kind. Nested groups made through the API are
 * kept and shown as one line.
 */
export function ConditionBuilder({ value, onChange, fields, issues = {}, disabled, allowChanges = false, emptyText = 'No conditions: the rule takes every new record.' }: ConditionBuilderProps) {
    const byKey = new Map(fields.map((f) => [f.key, f]));
    const setAt = (i: number, rule: ConditionRule) => onChange({ ...value, conditions: value.conditions.map((c, j) => (j === i ? rule : c)) });
    const remove = (i: number) => onChange({ ...value, conditions: value.conditions.filter((_, j) => j !== i) });
    const add = () => fields[0] && onChange({ ...value, conditions: [...value.conditions, newCondition(fields[0], allowChanges)] });

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            {value.conditions.length === 0 ? (
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>{emptyText}</Typography>
            ) : (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>Records where</Typography>
                    <Select
                        size="small"
                        value={value.match}
                        disabled={disabled}
                        onChange={(e) => onChange({ ...value, match: e.target.value as 'all' | 'any' })}
                        inputProps={{ 'aria-label': 'Match' }}
                        sx={{ ...selectSx, minWidth: 120 }}
                    >
                        <MenuItem value="all">all of these hold</MenuItem>
                        <MenuItem value="any">any of these holds</MenuItem>
                    </Select>
                </Box>
            )}
            {value.conditions.map((node, i) => {
                if (isConditionGroup(node)) {
                    return (
                        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography sx={{ flex: 1, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                                A group of {node.conditions.length} conditions (made outside this screen)
                            </Typography>
                            <RemoveButton onClick={() => remove(i)} disabled={disabled} />
                        </Box>
                    );
                }
                return (
                    <ConditionRow
                        key={i}
                        rule={node}
                        field={byKey.get(node.field)}
                        fields={fields}
                        issue={issues[i]}
                        disabled={disabled}
                        allowChanges={allowChanges}
                        onChange={(rule) => setAt(i, rule)}
                        onRemove={() => remove(i)}
                    />
                );
            })}
            <Box>
                <Button
                    size="small"
                    startIcon={<AddRoundedIcon fontSize="small" />}
                    onClick={add}
                    disabled={disabled || fields.length === 0 || value.conditions.length >= MAX_RULES}
                    sx={{ textTransform: 'none', fontWeight: 600, fontSize: '0.8rem', color: 'var(--crm-text-blue-700)', minHeight: 32, '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)' } }}
                >
                    Add condition
                </Button>
            </Box>
        </Box>
    );
}

function RemoveButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
    return (
        <Tooltip title="Remove condition">
            <span>
                <IconButton
                    size="small"
                    aria-label="Remove condition"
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
    field: ConditionField | undefined;
    fields: readonly ConditionField[];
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
                    options={fields as ConditionField[]}
                    value={field ?? null}
                    disabled={disabled}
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

function ValueInput({ rule, field, disabled, onChange }: { rule: ConditionRule; field: ConditionField | undefined; disabled?: boolean; onChange: (rule: ConditionRule) => void }) {
    if (!field || NO_VALUE.has(rule.op)) return null;
    const text = (props: { value: string; onChange: (v: string) => void; label: string; type?: string; numeric?: boolean }) => (
        <TextField
            size="small"
            fullWidth
            type={props.type}
            value={props.value}
            disabled={disabled}
            onChange={(e) => props.onChange(e.target.value)}
            placeholder={props.label}
            sx={inputSx}
            slotProps={{ htmlInput: { 'aria-label': props.label, ...(props.numeric ? { inputMode: 'decimal' } : {}) } }}
        />
    );

    if (field.kind === 'options' && isListOp(rule.op, field)) {
        const options = field.options ?? [];
        const picked = (rule.values ?? []).map((v) => options.find((o) => o.value.toLowerCase() === v.toLowerCase()) ?? { value: v, label: v });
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
    return text({ value: rule.value ?? '', onChange: (v) => onChange({ ...rule, value: v }), label: DAY_COUNT.has(rule.op) ? 'Days' : 'Value', type, numeric });
}
