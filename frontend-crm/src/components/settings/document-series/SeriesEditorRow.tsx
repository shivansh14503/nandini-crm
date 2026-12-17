'use client';

import React, { useRef, useState } from 'react';
import NextLink from 'next/link';
import { Box, Button, ButtonBase, Chip, ListItemText, Menu, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import ArrowDropDownRoundedIcon from '@mui/icons-material/ArrowDropDownRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { SwitchRow } from '@/components/common/SwitchRow';
import { Badge, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import {
    buildNumber,
    DATE_FORMAT_PRESETS,
    dayKey,
    parseDayKey,
    FY_FORMATS,
    MAX_CODE_LENGTH,
    MAX_STARTING_NUMBER,
    NUMBER_BLOCKS,
    parsePattern,
    RESET_PERIOD_LABELS,
    RESET_PERIODS,
    type BlockName,
    type CalendarDay,
    type NumberingSettings,
    type ResetPeriod,
} from '@/lib/numbering/numbering';
import { fmtDay } from '@/utils/formats';
import type { DraftSeries, SeriesPreview } from './numberingDraft';

const fieldLabelSx = { fontSize: '0.75rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
const hintSx = { fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', mt: 0.4 } as const;
const monoSx = { fontFamily: 'monospace', fontSize: '0.8rem', overflowWrap: 'anywhere', wordBreak: 'break-word' } as const;

const blockChipSx = {
    height: 32,
    borderRadius: '8px',
    fontSize: '0.76rem',
    fontWeight: 600,
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover, &:focus-visible': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

/** One preview line: what it shows, and the number. */
function PreviewLine({ caption, value, strong }: { caption: string; value: string; strong?: boolean }) {
    return (
        <Box sx={{ '& + &': { mt: 1 } }}>
            <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>{caption}</Typography>
            <Typography sx={{ ...monoSx, fontWeight: 700, fontSize: strong ? '0.92rem' : '0.8rem', color: strong ? 'var(--crm-text-blue-700)' : 'var(--crm-slate-900)' }}>
                {value}
            </Typography>
        </Box>
    );
}

/** A block chip that opens a list of formats to pick from (Date, Financial year). */
function FormatMenuChip({ label, hint, options, onPick }: { label: string; hint: string; options: { token: string; example: string; label?: string }[]; onPick: (token: string) => void }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    return (
        <>
            <Tooltip title={hint} describeChild>
                <Chip
                    label={
                        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>
                            {label}
                            <ArrowDropDownRoundedIcon sx={{ fontSize: 20, mr: -0.75 }} />
                        </Box>
                    }
                    variant="outlined"
                    onClick={(e) => setAnchor(e.currentTarget)}
                    aria-haspopup="menu"
                    sx={blockChipSx}
                />
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { maxHeight: 360 } } }}>
                {options.map((o) => (
                    <MenuItem
                        key={o.token}
                        onClick={() => {
                            setAnchor(null);
                            onPick(o.token);
                        }}
                        sx={{ fontSize: '0.82rem', gap: 2 }}
                    >
                        <ListItemText
                            primary={o.label ?? o.token}
                            secondary={o.example}
                            slotProps={{ primary: { sx: { fontFamily: o.label ? undefined : 'monospace', fontSize: '0.82rem' } }, secondary: { sx: { ...monoSx, fontSize: '0.75rem' } } }}
                        />
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}

const linkSx = { color: 'var(--crm-text-blue-700)', fontWeight: 600, '&:hover': { color: 'var(--crm-text-blue-600)' } } as const;

/**
 * One module's series on the Numbering tab: a row showing its next number that opens into the pattern editor (blocks
 * inserted at the cursor, like the File names tab), its reset period and counter, per-company counting (quotations),
 * the day a change applies from (saved series), and a live preview.
 */
export function SeriesEditorRow({
    row,
    status,
    preview,
    warning,
    missingCodes,
    earliestScheduleDay,
    settings,
    today,
    open,
    onToggle,
    onChange,
    onRemove,
    numberOn,
}: {
    row: DraftSeries;
    /** New in this draft, or changed since saved. */
    status: 'new' | 'unsaved' | null;
    preview: SeriesPreview;
    warning: string | null;
    /** Active issuing companies without a Number code while the pattern writes `{company}` (quotations). */
    missingCodes: string[];
    /** `YYYY-MM-DD`: the earliest day a change can be scheduled for (tomorrow). */
    earliestScheduleDay: string;
    settings: NumberingSettings;
    today: CalendarDay;
    open: boolean;
    onToggle: () => void;
    onChange: (patch: Partial<DraftSeries>) => void;
    onRemove: () => void;
    /** The number a record created on `day` would get (null while the pattern has problems). */
    numberOn: (day: CalendarDay) => string | null;
}) {
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [forDay, setForDay] = useState('');
    const bodyId = `series-${row.module}`;
    const issues = preview.issues;
    const sample = (pattern: string) => {
        const { parts, issues: bad } = parsePattern(pattern);
        return bad.length ? '' : buildNumber(parts, row, settings, today, 1);
    };

    /** Puts `token` where the cursor is (over the selection), then the cursor after it. */
    const insert = (token: string) => {
        const el = inputRef.current;
        const start = el?.selectionStart ?? row.pattern.length;
        const end = el?.selectionEnd ?? row.pattern.length;
        onChange({ pattern: row.pattern.slice(0, start) + token + row.pattern.slice(end) });
        requestAnimationFrame(() => {
            el?.focus();
            el?.setSelectionRange(start + token.length, start + token.length);
        });
    };

    const blocks = NUMBER_BLOCKS.filter((b) => b.name !== 'parent' || row.module === 'subOpportunity');
    const dateOptions = DATE_FORMAT_PRESETS.map((f) => ({ token: `{date:${f}}`, example: sample(`{date:${f}}`) }));
    const fyOptions = [
        { token: '{fy}', label: 'As set in Common settings', example: sample('{fy}') },
        ...FY_FORMATS.map((f) => ({ token: `{fy:${f}}`, example: sample(`{fy:${f}}`) })),
    ];
    const menuOf: Partial<Record<BlockName, { token: string; example: string; label?: string }[]>> = {
        date: dateOptions,
        fy: fyOptions,
        fyEnd: [
            { token: '{fyEnd:YY}', example: sample('{fyEnd:YY}') },
            { token: '{fyEnd:YYYY}', example: sample('{fyEnd:YYYY}') },
        ],
    };
    const day = parseDayKey(forDay);
    const scheduled = row.appliesFrom !== null;
    const numberInput = (value: number | null) => (value === null || Number.isNaN(value) ? '' : value);

    return (
        <Box sx={{ borderTop: '1px solid var(--mui-palette-border-light)', '&:first-of-type': { borderTop: 'none' } }}>
            <ButtonBase
                onClick={onToggle}
                aria-expanded={open}
                aria-controls={bodyId}
                sx={{
                    width: '100%',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    px: { xs: 1.5, sm: 2 },
                    py: 1.25,
                    minHeight: 48,
                    transition: 'background-color 0.15s ease',
                    '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' },
                    '&.Mui-focusVisible': { boxShadow: 'inset 0 0 0 2px rgb(var(--crm-accent-rgb) / 0.35)' },
                }}
            >
                <Box sx={{ width: { xs: 'auto', sm: 210 }, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{row.label}</Typography>
                    {status === 'new' ? <Badge tone="custom">New</Badge> : status === 'unsaved' ? <Badge tone="unsaved">Unsaved</Badge> : null}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {issues.length ? (
                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--mui-palette-error-main)' }}>{issues[0]}</Typography>
                    ) : (
                        <Typography sx={{ ...monoSx, fontWeight: 700, color: 'var(--crm-text-blue-700)' }}>{preview.next}</Typography>
                    )}
                    <Typography sx={{ ...monoSx, fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                        {row.pattern} · {RESET_PERIOD_LABELS[row.resetPeriod].toLowerCase()}
                        {row.appliesFrom && parseDayKey(row.appliesFrom) ? ` · from ${fmtDay(row.appliesFrom)}` : ''}
                    </Typography>
                </Box>
                <ExpandMoreRoundedIcon sx={{ color: 'var(--mui-palette-text-muted)', transition: 'transform 0.15s ease', transform: open ? 'rotate(180deg)' : 'none', flexShrink: 0 }} />
            </ButtonBase>

            {open && (
                <Box id={bodyId} sx={{ px: { xs: 1.5, sm: 2 }, pb: 2, pt: 0.5, display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 320px)' } }}>
                    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        <Box>
                            <Typography component="label" htmlFor={`${bodyId}-pattern`} sx={{ ...fieldLabelSx, display: 'block' }}>
                                Number pattern
                            </Typography>
                            <TextField
                                id={`${bodyId}-pattern`}
                                fullWidth
                                size="small"
                                value={row.pattern}
                                onChange={(e) => onChange({ pattern: e.target.value })}
                                error={issues.length > 0}
                                inputRef={inputRef}
                                slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }}
                                sx={{ ...inputSx, '& .MuiOutlinedInput-input': { fontFamily: 'monospace', fontSize: '0.85rem' } }}
                            />
                            {issues.map((issue) => (
                                <Typography key={issue} sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-error-main)', mt: 0.5 }}>
                                    {issue}
                                </Typography>
                            ))}
                            {warning && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-warning-dark)', mt: 0.5 }}>{warning}</Typography>}
                            {missingCodes.length > 0 && (
                                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-warning-dark)', mt: 0.5 }}>
                                    {missingCodes.join(', ')} {missingCodes.length > 1 ? 'have' : 'has'} no Number code, so {missingCodes.length > 1 ? 'their' : 'its'} quotation
                                    numbers leave {'{company}'} out. Set one on{' '}
                                    <Box component={NextLink} href={ROUTES.COMPANY_DETAILS} sx={linkSx}>
                                        Company Details
                                    </Box>
                                    .
                                </Typography>
                            )}
                        </Box>

                        <Box>
                            <Typography sx={fieldLabelSx}>Insert a block</Typography>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                                {blocks.map((b) => {
                                    const options = menuOf[b.name];
                                    return options ? (
                                        <FormatMenuChip key={b.name} label={b.label} hint={b.hint} options={options} onPick={insert} />
                                    ) : (
                                        <Tooltip key={b.name} title={`${b.token}: ${b.hint}`} describeChild>
                                            <Chip label={b.label} variant="outlined" onClick={() => insert(b.token)} sx={blockChipSx} />
                                        </Tooltip>
                                    );
                                })}
                            </Box>
                            <Typography sx={{ ...hintSx, mt: 1 }}>
                                Type fixed text and separators (letters, digits, / - _ .) around the blocks. {'{seq:4}'} is the running number with at least 4
                                digits; dates are the day the record is created.
                            </Typography>
                        </Box>

                        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' } }}>
                            <Box>
                                <Typography component="label" htmlFor={`${bodyId}-reset`} sx={{ ...fieldLabelSx, display: 'block' }}>
                                    Start again
                                </Typography>
                                <TextField
                                    id={`${bodyId}-reset`}
                                    select
                                    fullWidth
                                    size="small"
                                    value={row.resetPeriod}
                                    onChange={(e) => onChange({ resetPeriod: e.target.value as ResetPeriod, nextNumber: null })}
                                    sx={inputSx}
                                >
                                    {RESET_PERIODS.map((reset) => (
                                        <MenuItem key={reset} value={reset} sx={{ fontSize: '0.85rem' }}>
                                            {RESET_PERIOD_LABELS[reset]}
                                        </MenuItem>
                                    ))}
                                </TextField>
                            </Box>
                            <Box>
                                <Typography component="label" htmlFor={`${bodyId}-start`} sx={{ ...fieldLabelSx, display: 'block' }}>
                                    Starting number
                                </Typography>
                                <TextField
                                    id={`${bodyId}-start`}
                                    fullWidth
                                    size="small"
                                    type="number"
                                    value={numberInput(row.startingNumber)}
                                    onChange={(e) => onChange({ startingNumber: e.target.value === '' ? NaN : Number(e.target.value), nextNumber: null })}
                                    slotProps={{ htmlInput: { min: 1, max: MAX_STARTING_NUMBER } }}
                                    sx={inputSx}
                                />
                                <Typography sx={hintSx}>Each period starts here.</Typography>
                            </Box>
                            {!row.perCompany && !scheduled && (
                                <Box>
                                    <Typography component="label" htmlFor={`${bodyId}-next`} sx={{ ...fieldLabelSx, display: 'block' }}>
                                        Next number
                                    </Typography>
                                    <TextField
                                        id={`${bodyId}-next`}
                                        fullWidth
                                        size="small"
                                        type="number"
                                        value={numberInput(row.nextNumber ?? preview.counted)}
                                        onChange={(e) => {
                                            const value = e.target.value === '' ? NaN : Number(e.target.value);
                                            onChange({ nextNumber: value === preview.counted ? null : value });
                                        }}
                                        slotProps={{ htmlInput: { min: preview.counted, max: MAX_STARTING_NUMBER } }}
                                        sx={inputSx}
                                    />
                                    <Typography sx={hintSx}>Last issued this period: {preview.lastIssued.toLocaleString('en-IN')}. Can only move forward.</Typography>
                                </Box>
                            )}
                        </Box>

                        <SwitchRow
                            checked={row.allCaps}
                            onChange={(allCaps) => onChange({ allCaps })}
                            label="All capitals"
                            hint="Write the whole number in capital letters (Dec becomes DEC, inv becomes INV)."
                        />
                        {row.module === 'quotation' && (
                            <SwitchRow
                                checked={row.perCompany}
                                onChange={(perCompany) => onChange({ perCompany, nextNumber: null })}
                                label="Count separately for each issuing company"
                                hint="Each issuing company's quotations run 0001, 0002… on their own. The pattern needs {company} to keep them apart."
                            />
                        )}

                        {row.current && (
                            <Box>
                                <Typography component="label" htmlFor={`${bodyId}-from`} sx={{ ...fieldLabelSx, display: 'block' }}>
                                    Applies from
                                </Typography>
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                                    <TextField
                                        id={`${bodyId}-from`}
                                        size="small"
                                        type="date"
                                        value={row.appliesFrom ?? ''}
                                        onChange={(e) => onChange({ appliesFrom: e.target.value || null, nextNumber: null })}
                                        slotProps={{ htmlInput: { min: earliestScheduleDay } }}
                                        sx={{ ...inputSx, width: { xs: '100%', sm: 220 } }}
                                    />
                                    {scheduled && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            sx={secondaryButtonSx}
                                            onClick={() => row.current && onChange({ ...row.current, appliesFrom: null, nextNumber: null })}
                                        >
                                            Drop scheduled change
                                        </Button>
                                    )}
                                </Box>
                                <Typography sx={hintSx}>
                                    {scheduled && row.current
                                        ? `Until then records keep the current pattern ${row.current.pattern} (${RESET_PERIOD_LABELS[row.current.resetPeriod].toLowerCase()}).`
                                        : 'Leave empty to apply changes when you save. Pick a day to keep the current numbers until then, e.g. the start of the next financial year.'}
                                </Typography>
                            </Box>
                        )}
                    </Box>

                    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        <Box sx={{ borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)', p: 1.5 }}>
                            <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--crm-slate-600)', mb: 0.75 }}>
                                Preview
                            </Typography>
                            {preview.next ? (
                                <>
                                    <PreviewLine
                                        caption={row.appliesFrom && parseDayKey(row.appliesFrom) ? `First record from ${fmtDay(row.appliesFrom)}` : 'Next record (today)'}
                                        value={preview.next}
                                        strong
                                    />
                                    {scheduled && numberOn(today) && <PreviewLine caption="Next record today (current pattern)" value={numberOn(today) ?? ''} />}
                                    {preview.byCompany.length > 1 && (
                                        <Box sx={{ my: 1, pl: 1, borderLeft: '2px solid var(--mui-palette-border-main)' }}>
                                            {preview.byCompany.map((c) => (
                                                <PreviewLine key={c.companyName} caption={`Issued from ${c.companyName}`} value={c.number} />
                                            ))}
                                        </Box>
                                    )}
                                    {preview.afterReset && <PreviewLine caption={`First after the count starts again, ${fmtDay(dayKey(preview.afterReset.day))}`} value={preview.afterReset.number} />}
                                    {preview.overflow && <PreviewLine caption={`Number ${preview.overflow.value.toLocaleString('en-IN')} (more digits than set)`} value={preview.overflow.number} />}
                                    <Typography sx={{ fontSize: '0.7rem', mt: 1, color: preview.longest > MAX_CODE_LENGTH ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)' }}>
                                        Longest possible: {preview.longest} of {MAX_CODE_LENGTH} characters
                                    </Typography>
                                </>
                            ) : (
                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>Fix the pattern to see its numbers.</Typography>
                            )}
                        </Box>

                        <Box>
                            <Typography component="label" htmlFor={`${bodyId}-day`} sx={{ ...fieldLabelSx, display: 'block' }}>
                                Preview for a date
                            </Typography>
                            <TextField id={`${bodyId}-day`} fullWidth size="small" type="date" value={forDay} onChange={(e) => setForDay(e.target.value)} sx={inputSx} />
                            {day && numberOn(day) && <PreviewLine caption={`Next record on ${fmtDay(forDay)}`} value={numberOn(day) ?? ''} />}
                        </Box>

                        <Box>
                            <Button
                                size="small"
                                variant="outlined"
                                startIcon={<DeleteOutlineRoundedIcon />}
                                onClick={onRemove}
                                sx={{
                                    ...secondaryButtonSx,
                                    '&:hover': {
                                        color: 'var(--mui-palette-error-main)',
                                        backgroundColor: 'var(--mui-palette-error-soft)',
                                        borderColor: 'var(--mui-palette-error-softBorder)',
                                    },
                                }}
                            >
                                Remove series
                            </Button>
                            <Typography sx={hintSx}>Back to the original numbering after saving; existing numbers stay.</Typography>
                        </Box>
                    </Box>
                </Box>
            )}
        </Box>
    );
}
