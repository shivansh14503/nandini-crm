'use client';

import React, { useState } from 'react';
import { Box, Button } from '@mui/material';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import { DATE_PATTERNS, formatDay, isBlankFormat, type FieldFormat } from '@/lib/pdf-document';
import type { PdfFieldDefinition } from '@/types/pdfTemplate.types';
import { Field, SelectInput, TextInput } from './controls';

const DEFAULT = 'default';
const SAMPLE_DAY = '2026-03-05';

const DATE_OPTIONS = [{ value: DEFAULT, label: 'Company date format' }, ...DATE_PATTERNS.map((pattern) => ({ value: pattern as string, label: formatDay(SAMPLE_DAY, pattern) }))];
const DECIMAL_OPTIONS = [{ value: DEFAULT, label: 'As on the record' }, ...[0, 1, 2, 3, 4].map((n) => ({ value: String(n), label: n === 0 ? 'No decimals' : `${n} decimal${n === 1 ? '' : 's'}` }))];
const CURRENCY_OPTIONS = [
    { value: DEFAULT, label: 'With the symbol (₹)' },
    { value: 'code', label: 'With the code (INR)' },
    { value: 'none', label: 'Number only' },
];
const CASE_OPTIONS = [
    { value: DEFAULT, label: 'As typed' },
    { value: 'upper', label: 'UPPERCASE' },
    { value: 'lower', label: 'lowercase' },
    { value: 'title', label: 'Title Case' },
];

const twoColumnsSx = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 1 } as const;

interface Props {
    /** The registry path of the field being formatted. */
    path: string;
    fields: PdfFieldDefinition[];
    format: FieldFormat | undefined;
    /** `undefined` when nothing is left set (an empty format is not stored). */
    onChange: (next: FieldFormat | undefined, coalesceKey?: string) => void;
    disabled?: boolean;
    /** Names the field in the controls' accessible labels ("Row 2"). */
    name: string;
}

/** How one printed field is shown: date pattern, decimals, currency display, case, prefix, suffix and "when empty" text (CRM-418). */
export function FieldFormatFields({ path, fields, format, onChange, disabled, name }: Props) {
    const type = fields.find((f) => f.path === path)?.type;
    const patch = (change: Partial<FieldFormat>, coalesceKey?: string) => {
        const next = { ...format, ...change };
        for (const key of Object.keys(next) as (keyof FieldFormat)[]) if (next[key] === undefined || next[key] === '') delete next[key];
        onChange(isBlankFormat(next) ? undefined : next, coalesceKey);
    };
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {type === 'date' && (
                <Field label="Date format">
                    <SelectInput value={format?.date ?? DEFAULT} options={DATE_OPTIONS} onChange={(v) => patch({ date: v === DEFAULT ? undefined : (v as FieldFormat['date']) })} disabled={disabled} ariaLabel={`${name}: date format`} />
                </Field>
            )}
            {(type === 'currency' || type === 'number') && (
                <Box sx={twoColumnsSx}>
                    <Field label="Decimals">
                        <SelectInput
                            value={format?.decimals === undefined ? DEFAULT : String(format.decimals)}
                            options={DECIMAL_OPTIONS}
                            onChange={(v) => patch({ decimals: v === DEFAULT ? undefined : Number(v) })}
                            disabled={disabled}
                            ariaLabel={`${name}: decimals`}
                        />
                    </Field>
                    {type === 'currency' && (
                        <Field label="Show as">
                            <SelectInput
                                value={format?.currency && format.currency !== 'symbol' ? format.currency : DEFAULT}
                                options={CURRENCY_OPTIONS}
                                onChange={(v) => patch({ currency: v === DEFAULT ? undefined : (v as FieldFormat['currency']) })}
                                disabled={disabled}
                                ariaLabel={`${name}: currency display`}
                            />
                        </Field>
                    )}
                </Box>
            )}
            <Field label="Letter case">
                <SelectInput value={format?.case ?? DEFAULT} options={CASE_OPTIONS} onChange={(v) => patch({ case: v === DEFAULT ? undefined : (v as FieldFormat['case']) })} disabled={disabled} ariaLabel={`${name}: letter case`} />
            </Field>
            <Box sx={twoColumnsSx}>
                <Field label="Text before">
                    <TextInput value={format?.prefix ?? ''} onChange={(v) => patch({ prefix: v }, `format-prefix-${name}`)} disabled={disabled} ariaLabel={`${name}: text before the value`} maxLength={40} />
                </Field>
                <Field label="Text after">
                    <TextInput value={format?.suffix ?? ''} onChange={(v) => patch({ suffix: v }, `format-suffix-${name}`)} disabled={disabled} ariaLabel={`${name}: text after the value`} maxLength={40} />
                </Field>
            </Box>
            <Field label="When empty, print">
                <TextInput value={format?.fallback ?? ''} onChange={(v) => patch({ fallback: v }, `format-fallback-${name}`)} disabled={disabled} placeholder="Nothing" ariaLabel={`${name}: text when empty`} maxLength={120} />
            </Field>
        </Box>
    );
}

/** The format fields behind a small "Format" button, for rows and cell parts where space is tight. */
export function FieldFormatToggle(props: Props) {
    const [open, setOpen] = useState(false);
    const set = !isBlankFormat(props.format);
    return (
        <>
            <Button
                size="small"
                startIcon={<TuneRoundedIcon sx={{ fontSize: 14 }} />}
                aria-expanded={open}
                aria-label={`${props.name}: format`}
                onClick={() => setOpen((was) => !was)}
                sx={{
                    alignSelf: 'flex-start',
                    textTransform: 'none',
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    minHeight: 32,
                    px: 1,
                    borderRadius: '7px',
                    color: set ? 'var(--crm-text-blue-700)' : 'var(--mui-palette-text-secondary)',
                    backgroundColor: set ? 'var(--mui-palette-primary-soft)' : 'transparent',
                    '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                }}
            >
                {set ? 'Format set' : 'Format'}
            </Button>
            {open && <FieldFormatFields {...props} />}
        </>
    );
}
