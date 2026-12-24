'use client';

import React, { useMemo, useState } from 'react';
import { Autocomplete, Box, Button, Chip, IconButton, Link, Menu, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded';
import LockRoundedIcon from '@mui/icons-material/LockRounded';
import {
    ALLOWED_CHARS,
    CASE_STYLES,
    checkTypesFor,
    defaultCheckMessage,
    FIELD_CHECK_SPECS,
    fieldCheckIssue,
    fieldCheckProblems,
    lockedFormatOf,
    TALLY_SERIAL_FIELD,
    type FieldCheck,
    type FieldCheckType,
} from '@/lib/field-checks/fieldChecks';
import { ROUTES } from '@/config/constants';
import { fieldRuleContext } from '@/utils/fieldRules';
import { DragHandle, LabeledSwitch, inputSx, secondaryButtonSx } from './builderUi';
import { useDragReorder } from './useDragReorder';

export interface FieldChecksEditorProps {
    /** The field being edited (its label names it in the messages). */
    field: { fieldKey: string; fieldType: string; isSystem: boolean; label: string };
    checks: FieldCheck[];
    onChange: (checks: FieldCheck[]) => void;
    /** Other forms with the same field (CRM-546: same key, type, options, validations and field rules), e.g. "Development Projects". */
    sameFieldElsewhere: string[];
    applyElsewhere: boolean;
    onApplyElsewhereChange: (apply: boolean) => void;
}

const newCheckId = () => `check-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** A fresh check of `type`, with a sensible starting value where the check needs one. */
function newCheck(type: FieldCheckType): FieldCheck {
    const spec = FIELD_CHECK_SPECS[type];
    const check: FieldCheck = { id: newCheckId(), type, enabled: true };
    if (spec.input === 'list') check.values = [];
    if (spec.input === 'chars') check.value = 'digits';
    if (spec.input === 'case') check.value = 'upper';
    return check;
}

const smallLabelSx = { fontSize: '0.72rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', mb: 0.4 } as const;

/** The value box of one check, by what its value is. */
function CheckValueInput({ check, onChange }: { check: FieldCheck; onChange: (patch: Partial<FieldCheck>) => void }) {
    const spec = FIELD_CHECK_SPECS[check.type];
    const label = `${spec.label} value`;
    switch (spec.input) {
        case 'none':
            return null;
        case 'count':
        case 'days':
        case 'number':
            return (
                <TextField
                    size="small"
                    value={check.value ?? ''}
                    onChange={(e) => onChange({ value: e.target.value.replace(spec.input === 'number' ? /[^\d.-]/g : /\D/g, '') })}
                    placeholder={spec.example}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 120 } }}
                    slotProps={{
                        htmlInput: { inputMode: spec.input === 'number' ? 'decimal' : 'numeric', 'aria-label': label, maxLength: 12 },
                        input: { endAdornment: spec.input === 'days' ? <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-muted)' }}>days</Typography> : undefined },
                    }}
                />
            );
        case 'date':
            return (
                <TextField
                    size="small"
                    type="date"
                    value={check.value ?? ''}
                    onChange={(e) => onChange({ value: e.target.value })}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 170 } }}
                    slotProps={{ htmlInput: { 'aria-label': label } }}
                />
            );
        case 'chars':
        case 'case': {
            const choices = spec.input === 'chars' ? ALLOWED_CHARS : CASE_STYLES;
            return (
                <TextField
                    select
                    size="small"
                    value={check.value ?? ''}
                    onChange={(e) => onChange({ value: e.target.value })}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 220 } }}
                    slotProps={{ select: { clearTo: '' }, htmlInput: { 'aria-label': label } }}
                >
                    {Object.entries(choices).map(([value, text]) => (
                        <MenuItem key={value} value={value} sx={{ fontSize: '0.85rem' }}>
                            {text}
                        </MenuItem>
                    ))}
                </TextField>
            );
        }
        case 'list':
            return (
                <Autocomplete<string, true, false, true>
                    multiple
                    freeSolo
                    autoSelect
                    size="small"
                    options={[]}
                    value={check.values ?? []}
                    onChange={(_, values) => onChange({ values: [...new Set(values.map((v) => v.trim()).filter(Boolean))] })}
                    sx={{ minWidth: 0, flex: { sm: '1 1 220px' }, width: { xs: '100%', sm: 'auto' } }}
                    renderValue={(values, getItemProps) =>
                        values.map((value, index) => {
                            const { key, ...itemProps } = getItemProps({ index });
                            return <Chip key={key} {...itemProps} size="small" label={value} />;
                        })
                    }
                    renderInput={(params) => (
                        <TextField
                            {...params}
                            placeholder={(check.values ?? []).length ? '' : `e.g. ${spec.example ?? ''}, press Enter`}
                            sx={inputSx}
                            slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': label, maxLength: 100 } }}
                        />
                    )}
                />
            );
        case 'text':
        case 'pattern':
            return (
                <TextField
                    size="small"
                    value={check.value ?? ''}
                    onChange={(e) => onChange({ value: e.target.value })}
                    placeholder={spec.example}
                    sx={{
                        ...inputSx,
                        flex: { sm: '1 1 200px' },
                        width: { xs: '100%', sm: 'auto' },
                        ...(spec.input === 'pattern' ? { '& input': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } } : {}),
                    }}
                    slotProps={{ htmlInput: { 'aria-label': label, maxLength: spec.input === 'pattern' ? 200 : 100 } }}
                />
            );
        default:
            return null;
    }
}

/**
 * Form Builder › field › Validations (Jira CRM-449): the checks a field's value must pass, run in order (drag to
 * reorder, Alt + ↑ / ↓ from the keyboard), each with an on / off switch, its own message and a remove button; a
 * "Try a value" box shows what a value would get. The same checks run in the form and on the server.
 */
export function FieldChecksEditor({ field, checks, onChange, sameFieldElsewhere, applyElsewhere, onApplyElsewhereChange }: FieldChecksEditorProps) {
    const offered = checkTypesFor(field.fieldType);
    const locked = lockedFormatOf(field);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const [sample, setSample] = useState('');
    const problems = useMemo(() => fieldCheckProblems(field.fieldType, checks), [field.fieldType, checks]);
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: checks,
        canDrag: checks.length > 1,
        onReorder: (ids) => onChange(ids.map((id) => checks.find((c) => c.id === id)).filter((c): c is FieldCheck => Boolean(c))),
    });

    if (offered.length === 0 && !locked) return null;

    const update = (id: string, patch: Partial<FieldCheck>) => onChange(checks.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    const remove = (id: string) => onChange(checks.filter((c) => c.id !== id));
    const addable = offered.filter((type) => !checks.some((c) => c.type === type));
    const target = { label: field.label || 'This field', fieldType: field.fieldType };
    const sampleValue = field.fieldType === 'multiselect' ? sample.split(',').map((v) => v.trim()).filter(Boolean) : sample;
    const sampleIssue = sample.trim() && problems.length === 0 ? fieldCheckIssue(target, checks, sampleValue, fieldRuleContext()) : undefined;
    const tally = field.isSystem && field.fieldKey === TALLY_SERIAL_FIELD.fieldKey;

    return (
        <Box sx={{ mt: 2.5, p: { xs: 1.5, sm: 2 }, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)' }}>Validations</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 220px', minWidth: 0 }}>
                    Checks the value must pass, in this order. The first one that fails shows its message.
                </Typography>
            </Box>

            {locked && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: 0.9, mb: 1, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                    <LockRoundedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)', flexShrink: 0 }} />
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', minWidth: 0, overflowWrap: 'anywhere' }}>
                        Always checked: {field.label || 'the value'} {locked}.
                    </Typography>
                </Box>
            )}

            {orderedItems.length > 0 && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {orderedItems.map((check) => {
                        const index = checks.findIndex((c) => c.id === check.id);
                        const spec = FIELD_CHECK_SPECS[check.type];
                        const rowProblems = problems.filter((p) => p.index === index);
                        return (
                            <Box
                                key={check.id}
                                {...getRowDragProps(check)}
                                sx={{
                                    p: 1.25,
                                    borderRadius: '8px',
                                    border: `1px solid ${rowProblems.length ? 'var(--mui-palette-error-softBorder)' : 'var(--mui-palette-border-main)'}`,
                                    backgroundColor: 'var(--mui-palette-background-paper)',
                                    opacity: check.enabled ? 1 : 0.75,
                                    minWidth: 0,
                                }}
                            >
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                                    <DragHandle disabled={checks.length < 2} title={checks.length > 1 ? 'Drag to reorder (or Alt + ↑ / ↓)' : undefined} />
                                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)', minWidth: { sm: 150 }, flex: { xs: '1 1 auto', sm: '0 0 auto' } }}>{spec.label}</Typography>
                                    <Box sx={{ display: 'flex', flex: '1 1 200px', minWidth: 0, order: { xs: 3, sm: 0 }, width: { xs: '100%', sm: 'auto' } }}>
                                        <CheckValueInput check={check} onChange={(patch) => update(check.id, patch)} />
                                    </Box>
                                    <Box sx={{ display: 'flex', alignItems: 'center', ml: 'auto', gap: 0.25 }}>
                                        <LabeledSwitch checked={check.enabled} onChange={(enabled) => update(check.id, { enabled })} label={`${spec.label} on`} />
                                        <Tooltip title="Remove check">
                                            <IconButton
                                                size="small"
                                                aria-label={`Remove ${spec.label}`}
                                                onClick={() => remove(check.id)}
                                                sx={{
                                                    width: 32,
                                                    height: 32,
                                                    color: 'var(--mui-palette-text-muted)',
                                                    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                                                }}
                                            >
                                                <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                            </IconButton>
                                        </Tooltip>
                                    </Box>
                                </Box>
                                <Box sx={{ mt: 1, pl: { sm: 4 } }}>
                                    <TextField
                                        size="small"
                                        fullWidth
                                        value={check.message ?? ''}
                                        onChange={(e) => update(check.id, { message: e.target.value })}
                                        placeholder={check.type === 'pattern' ? 'Message people see when the value does not match (required)' : defaultCheckMessage(target, check, checks)}
                                        sx={inputSx}
                                        slotProps={{ htmlInput: { maxLength: 300, 'aria-label': `${spec.label} message` } }}
                                    />
                                    {rowProblems.map((p) => (
                                        <Typography key={p.message} sx={{ mt: 0.5, fontSize: '0.74rem', color: 'var(--mui-palette-error-main)' }}>
                                            {p.message}
                                        </Typography>
                                    ))}
                                </Box>
                            </Box>
                        );
                    })}
                </Box>
            )}
            {problems
                .filter((p) => p.index < 0)
                .map((p) => (
                    <Typography key={p.message} sx={{ mt: 1, fontSize: '0.76rem', color: 'var(--mui-palette-error-main)' }}>
                        {p.message}
                    </Typography>
                ))}

            {offered.length > 0 && (
                <Box sx={{ mt: 1.25, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddRoundedIcon sx={{ fontSize: 18 }} />}
                        disabled={addable.length === 0}
                        onClick={(e) => setMenuAnchor(e.currentTarget)}
                        sx={{ ...secondaryButtonSx, backgroundColor: 'var(--mui-palette-background-paper)' }}
                    >
                        Add check
                    </Button>
                    {checks.length === 0 && <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-muted)' }}>No checks: any value is accepted.</Typography>}
                    <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
                        {addable.map((type) => (
                            <MenuItem
                                key={type}
                                onClick={() => {
                                    onChange([...checks, newCheck(type)]);
                                    setMenuAnchor(null);
                                }}
                                sx={{ fontSize: '0.85rem' }}
                            >
                                {FIELD_CHECK_SPECS[type].label}
                            </MenuItem>
                        ))}
                    </Menu>
                </Box>
            )}

            {checks.length > 0 && (
                <Box sx={{ mt: 2 }}>
                    <Typography sx={smallLabelSx}>Try a value</Typography>
                    <TextField
                        size="small"
                        fullWidth
                        value={sample}
                        onChange={(e) => setSample(e.target.value)}
                        placeholder={field.fieldType === 'multiselect' ? 'Comma-separated options' : field.fieldType === 'date' ? 'YYYY-MM-DD' : 'Type a value to test the checks'}
                        sx={inputSx}
                        slotProps={{ htmlInput: { 'aria-label': 'Try a value' } }}
                    />
                    {sample.trim() && problems.length === 0 && (
                        <Box sx={{ mt: 0.6, display: 'flex', alignItems: 'flex-start', gap: 0.6 }}>
                            {sampleIssue ? (
                                <ErrorRoundedIcon sx={{ fontSize: 16, mt: '1px', color: 'var(--mui-palette-error-main)' }} />
                            ) : (
                                <CheckCircleRoundedIcon sx={{ fontSize: 16, mt: '1px', color: 'var(--mui-palette-success-main)' }} />
                            )}
                            <Typography sx={{ fontSize: '0.78rem', color: sampleIssue ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-success-main)', overflowWrap: 'anywhere' }}>
                                {sampleIssue ?? 'Passes every check.'}
                            </Typography>
                        </Box>
                    )}
                </Box>
            )}

            {sameFieldElsewhere.length > 0 && (
                <Box sx={{ mt: 1.5, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <LabeledSwitch checked={applyElsewhere} onChange={onApplyElsewhereChange} label="Apply to the same field in other forms" />
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', minWidth: 0, flex: '1 1 220px' }}>
                        Apply to the same field in other forms ({sameFieldElsewhere.join(', ')})
                    </Typography>
                </Box>
            )}

            <Typography sx={{ mt: 1.5, fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)', lineHeight: 1.5 }}>
                Values already saved stay as they are and are checked the next time they are changed.
                {tally && ' These checks also apply to the Tally Serial Nos typed on opportunity products.'} To stop duplicate values, use{' '}
                <Link href={ROUTES.ADMIN_DUPLICATE_RULES} target="_blank" rel="noopener noreferrer" sx={{ color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                    Duplicate Rules
                </Link>
                .
            </Typography>
        </Box>
    );
}
