'use client';

import React from 'react';
import {
    Box,
    ButtonBase,
    Checkbox,
    FormControl,
    FormControlLabel,
    InputLabel,
    MenuItem,
    Radio,
    Select,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tooltip,
    Typography,
} from '@mui/material';
import RadioButtonCheckedRoundedIcon from '@mui/icons-material/RadioButtonCheckedRounded';
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { MergePreview, MergePreviewEmail, MergePreviewField, MergeSide, PhoneSlot } from '@/types/recordMerge.types';
import { fmtInstantDay } from '@/utils/formats';
import { chipSx, warnChipSx } from './duplicateFinderUi';
import { MergeValue, hintSx, sectionTitleSx, tableCellSx, tableHeadCellSx } from './mergeUi';

/**
 * The Choose step of the compare-and-merge dialog (DAT-02 PR 3): which record is kept, then field by field (an
 * address or a value group as one row) which record's value the kept record ends up with, the phone slots and the
 * emails. Columns stay in the order the records were picked; "Kept" / "Merged away" follows the survivor choice.
 */

/** One record of the pair, as a column. */
export interface MergeColumn {
    id: string;
    name: string;
    side: MergeSide;
    dto: Record<string, unknown>;
}

/** One pickable row: a single field, or fields picked together (an address, the lead source…). */
export interface MergeUnit {
    key: string;
    label: string;
    section: string;
    fields: MergePreviewField[];
    grouped: boolean;
    differs: boolean;
    pickable: boolean;
    reason?: string;
}

/** Builds the rows of the compare table from the preview: grouped fields become one row, phone slots are left out. */
export function buildMergeUnits(preview: MergePreview): MergeUnit[] {
    const phoneSlots = new Set(preview.phones?.slots ?? []);
    const groupMeta = new Map(preview.groups.map((g) => [g.key, g]));
    const units: MergeUnit[] = [];
    const byGroup = new Map<string, MergeUnit>();
    for (const field of preview.fields) {
        if (phoneSlots.has(field.key)) continue;
        if (field.group) {
            let unit = byGroup.get(field.group);
            if (!unit) {
                const meta = groupMeta.get(field.group);
                unit = { key: field.group, label: meta?.label ?? '', section: field.section, fields: [], grouped: true, differs: Boolean(meta?.differs), pickable: true };
                byGroup.set(field.group, unit);
                units.push(unit);
            }
            unit.fields.push(field);
            unit.differs ||= field.differs;
            if (!field.pickable) {
                unit.pickable = false;
                unit.reason ??= field.reason;
            }
            continue;
        }
        units.push({ key: field.key, label: field.label, section: field.section, fields: [field], grouped: false, differs: field.differs, pickable: field.pickable, reason: field.reason });
    }
    for (const unit of units) if (unit.grouped && !unit.label) unit.label = unit.fields.map((f) => f.label).join(' / ');
    return units;
}

/** Units in their form sections, sections in form order. */
export function bySection(units: MergeUnit[]): { section: string; units: MergeUnit[] }[] {
    const sections: { section: string; units: MergeUnit[] }[] = [];
    for (const unit of units) {
        const name = unit.section || 'Other fields';
        let entry = sections.find((s) => s.section === name);
        if (!entry) {
            entry = { section: name, units: [] };
            sections.push(entry);
        }
        entry.units.push(unit);
    }
    return sections;
}

const valueOf = (field: MergePreviewField, side: MergeSide) => (side === 'survivor' ? field.survivorValue : field.loserValue);

/** The value(s) of one unit on one record: a single value, or "Label: value" lines for a group. */
function UnitValue({ unit, side }: { unit: MergeUnit; side: MergeSide }) {
    if (!unit.grouped) return <MergeValue value={valueOf(unit.fields[0], side)} type={unit.fields[0].type} />;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.35, minWidth: 0 }}>
            {unit.fields.map((f) => (
                <Box key={f.key} sx={{ minWidth: 0 }}>
                    <Typography component="span" sx={{ display: 'block', fontSize: '0.68rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>
                        {f.label}
                    </Typography>
                    <MergeValue value={valueOf(f, side)} type={f.type} />
                </Box>
            ))}
        </Box>
    );
}

/** A value that can be picked: radio semantics, keyboard accessible (Enter / Space), picked cells tinted. */
function PickCell({
    picked,
    disabled,
    label,
    onPick,
    children,
    header,
}: {
    picked: boolean;
    disabled: boolean;
    label: string;
    onPick: () => void;
    children: React.ReactNode;
    /** Shown above the value (phone layout: the record's name). */
    header?: React.ReactNode;
}) {
    return (
        <ButtonBase
            // A div, not a button: the value inside may hold a "Show more" toggle (long text), and buttons can't nest.
            component="div"
            role="radio"
            aria-checked={picked}
            aria-label={label}
            disabled={disabled}
            onClick={onPick}
            sx={{
                width: '100%',
                minHeight: 40,
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'flex-start',
                gap: 1,
                p: 1,
                textAlign: 'left',
                borderRadius: '8px',
                border: '1px solid',
                borderColor: picked ? 'var(--mui-palette-primary-softBorder)' : 'transparent',
                backgroundColor: picked ? 'var(--mui-palette-primary-soft)' : 'transparent',
                transition: 'all 0.15s ease',
                '&:hover': disabled ? undefined : { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                '&.Mui-disabled': { opacity: 1 },
            }}
        >
            {!disabled &&
                (picked ? (
                    <RadioButtonCheckedRoundedIcon sx={{ fontSize: 18, mt: '1px', flexShrink: 0, color: 'var(--crm-text-blue-600)' }} />
                ) : (
                    <RadioButtonUncheckedRoundedIcon sx={{ fontSize: 18, mt: '1px', flexShrink: 0, color: 'var(--mui-palette-text-muted)' }} />
                ))}
            <Box sx={{ flex: 1, minWidth: 0 }}>
                {header}
                {children}
            </Box>
        </ButtonBase>
    );
}

/** "Kept" / "Merged away" chip of a record. */
export function SideChip({ side }: { side: MergeSide }) {
    return side === 'survivor' ? (
        <Box
            component="span"
            sx={{ ...chipSx, borderColor: 'var(--mui-palette-primary-softBorder)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' }}
        >
            Kept
        </Box>
    ) : (
        <Box component="span" sx={warnChipSx}>
            Merged away
        </Box>
    );
}

/** The two records with "Keep this record": switching re-runs the preview. */
export function SurvivorPicker({
    columns,
    disabled,
    onKeep,
    ownerOf,
}: {
    columns: MergeColumn[];
    disabled: boolean;
    onKeep: (id: string) => void;
    ownerOf: (dto: Record<string, unknown>) => string;
}) {
    return (
        <Box role="radiogroup" aria-label="Record to keep" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.25 }}>
            {columns.map((col) => {
                const kept = col.side === 'survivor';
                const created = typeof col.dto.createdAt === 'string' ? fmtInstantDay(col.dto.createdAt) : '';
                const status = typeof col.dto.status === 'string' ? col.dto.status : '';
                return (
                    <Box
                        key={col.id}
                        sx={{
                            minWidth: 0,
                            borderRadius: '10px',
                            border: '1px solid',
                            borderColor: kept ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
                            backgroundColor: kept ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                            p: 1.25,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 0.5,
                        }}
                    >
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Typography sx={{ flex: '1 1 140px', minWidth: 0, fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                {col.name}
                            </Typography>
                            <SideChip side={col.side} />
                        </Box>
                        <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>
                            Owner: {ownerOf(col.dto) || '—'}
                            {created ? ` · Created ${created}` : ''}
                            {status ? ` · ${status}` : ''}
                        </Typography>
                        <FormControlLabel
                            sx={{ m: 0, minHeight: 40, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-700)' } }}
                            control={<Radio size="small" checked={kept} disabled={disabled} onChange={() => onKeep(col.id)} />}
                            label="Keep this record"
                        />
                    </Box>
                );
            })}
        </Box>
    );
}

export interface CompareFieldsProps {
    sections: { section: string; units: MergeUnit[] }[];
    columns: MergeColumn[];
    pickOf: (unit: MergeUnit) => MergeSide;
    onPick: (unit: MergeUnit, recordId: string) => void;
    disabled: boolean;
    /** Below `md`: field-first cards with the two values stacked. */
    stacked: boolean;
}

/** The fields: a table on desktop (scrolls inside), cards with stacked options on phones and tablets. */
export function CompareFields({ sections, columns, pickOf, onPick, disabled, stacked }: CompareFieldsProps) {
    if (sections.length === 0) {
        return <Typography sx={{ ...hintSx, py: 1 }}>Both records hold the same values in every field.</Typography>;
    }
    if (stacked) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {sections.map(({ section, units }) => (
                    <Box key={section} component="section" aria-label={section} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <Typography sx={{ ...sectionTitleSx, fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--mui-palette-text-secondary)' }}>
                            {section}
                        </Typography>
                        {units.map((unit) => (
                            <Box
                                key={unit.key}
                                role={unit.pickable ? 'radiogroup' : undefined}
                                aria-label={unit.label}
                                sx={{ borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', p: 1, minWidth: 0 }}
                            >
                                <UnitLabel unit={unit} />
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 0.5 }}>
                                    {columns.map((col) => (
                                        <PickCell
                                            key={col.id}
                                            picked={unit.pickable ? pickOf(unit) === col.side : col.side === 'survivor'}
                                            disabled={disabled || !unit.pickable}
                                            label={`${unit.label}: use the value of ${col.name}`}
                                            onPick={() => onPick(unit, col.id)}
                                            header={
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mb: 0.25 }}>
                                                    <Typography component="span" sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                                        {col.name}
                                                    </Typography>
                                                    <SideChip side={col.side} />
                                                </Box>
                                            }
                                        >
                                            <UnitValue unit={unit} side={col.side} />
                                        </PickCell>
                                    ))}
                                </Box>
                            </Box>
                        ))}
                    </Box>
                ))}
            </Box>
        );
    }
    return (
        <Box sx={{ overflowX: 'auto', minWidth: 0, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px' }}>
            <Table size="small" sx={{ minWidth: 640, tableLayout: 'fixed' }} aria-label="Fields to keep">
                <TableHead>
                    <TableRow>
                        <TableCell sx={{ ...tableHeadCellSx, width: '26%' }}>Field</TableCell>
                        {columns.map((col) => (
                            <TableCell key={col.id} sx={tableHeadCellSx}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', textTransform: 'none', letterSpacing: 0 }}>
                                    <Box component="span" sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                                        {col.name}
                                    </Box>
                                    <SideChip side={col.side} />
                                </Box>
                            </TableCell>
                        ))}
                    </TableRow>
                </TableHead>
                <TableBody>
                    {sections.map(({ section, units }) => (
                        <React.Fragment key={section}>
                            <TableRow>
                                <TableCell colSpan={1 + columns.length} sx={{ ...tableCellSx, py: 0.6, fontWeight: 700, fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                                    {section}
                                </TableCell>
                            </TableRow>
                            {units.map((unit) => (
                                <TableRow key={unit.key}>
                                    <TableCell sx={tableCellSx}>
                                        <UnitLabel unit={unit} />
                                    </TableCell>
                                    {columns.map((col) => (
                                        <TableCell key={col.id} sx={{ ...tableCellSx, p: 0.5 }}>
                                            <PickCell
                                                picked={unit.pickable ? pickOf(unit) === col.side : col.side === 'survivor'}
                                                disabled={disabled || !unit.pickable}
                                                label={`${unit.label}: use the value of ${col.name}`}
                                                onPick={() => onPick(unit, col.id)}
                                            >
                                                <UnitValue unit={unit} side={col.side} />
                                            </PickCell>
                                        </TableCell>
                                    ))}
                                </TableRow>
                            ))}
                        </React.Fragment>
                    ))}
                </TableBody>
            </Table>
        </Box>
    );
}

function UnitLabel({ unit }: { unit: MergeUnit }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
            <Typography component="span" sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                {unit.label}
            </Typography>
            {unit.grouped && <Typography component="span" sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>Picked together</Typography>}
            {!unit.pickable && (
                <Typography component="span" sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.4 }}>
                    {unit.reason || 'The kept record’s value stays.'}
                </Typography>
            )}
        </Box>
    );
}

/** One `Select` per phone slot over the numbers of both records; a number in no slot is dropped (and named). */
export function PhoneSlots({
    phones,
    values,
    disabled,
    onChange,
}: {
    phones: NonNullable<MergePreview['phones']>;
    values: Record<PhoneSlot, string | null>;
    disabled: boolean;
    onChange: (slot: PhoneSlot, value: string | null) => void;
}) {
    const used = new Map<string, PhoneSlot>();
    for (const slot of phones.slots) {
        const v = values[slot];
        if (v) used.set(v, slot);
    }
    const required = new Set(phones.required ?? []);
    const slotLabel = (slot: PhoneSlot) => phones.labels?.[slot] ?? slot.replace(/([A-Z0-9]+)/g, ' $1').replace(/^./, (c) => c.toUpperCase());
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.25 }}>
            {phones.slots.map((slot) => {
                const id = `merge-phone-${slot}`;
                const value = values[slot] ?? '';
                return (
                    <FormControl key={slot} size="small" sx={{ ...inputSx, minWidth: 0 }} disabled={disabled} error={required.has(slot) && !value}>
                        <InputLabel id={id}>
                            {slotLabel(slot)}
                            {required.has(slot) ? ' *' : ''}
                        </InputLabel>
                        <Select
                            labelId={id}
                            label={`${slotLabel(slot)}${required.has(slot) ? ' *' : ''}`}
                            value={value}
                            onChange={(e) => onChange(slot, e.target.value ? String(e.target.value) : null)}
                            renderValue={(v) => phones.options.find((o) => o.value === v)?.display ?? (v ? String(v) : '')}
                        >
                            {!required.has(slot) && (
                                <MenuItem value="" sx={{ minHeight: 40, fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)' }}>
                                    Empty
                                </MenuItem>
                            )}
                            {phones.options.map((o) => {
                                const elsewhere = used.get(o.value);
                                return (
                                    <MenuItem key={o.value} value={o.value} disabled={Boolean(elsewhere && elsewhere !== slot)} sx={{ minHeight: 40, fontSize: '0.84rem', display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                                        <span>{o.display}</span>
                                        <Box component="span" sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>
                                            {elsewhere && elsewhere !== slot ? `in ${slotLabel(elsewhere)}` : o.from === 'survivor' ? 'kept record' : 'merged record'}
                                        </Box>
                                    </MenuItem>
                                );
                            })}
                        </Select>
                    </FormControl>
                );
            })}
        </Box>
    );
}

/** Numbers that end up in no slot. */
export function droppedNumbers(phones: MergePreview['phones'], values: Record<PhoneSlot, string | null>): string[] {
    if (!phones) return [];
    const placed = new Set(phones.slots.map((s) => values[s]).filter(Boolean));
    return phones.options.filter((o) => !placed.has(o.value)).map((o) => o.display);
}

/**
 * The emails of both records: the kept record's stay; each of the merged record's is kept (moved) unless unticked
 * (it then stays on the merged-away record). An address both hold merges into the kept record's row (opt-outs kept).
 */
export function EmailChoices({
    emails,
    leaveOnLoser,
    primaryId,
    finalIds,
    disabled,
    onToggleKeep,
    onPrimary,
}: {
    emails: MergePreviewEmail[];
    leaveOnLoser: Set<string>;
    primaryId: string | null;
    finalIds: Set<string>;
    disabled: boolean;
    onToggleKeep: (id: string) => void;
    onPrimary: (id: string) => void;
}) {
    const byId = new Map(emails.map((e) => [e.id, e]));
    return (
        <Box sx={{ overflowX: 'auto', minWidth: 0, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px' }}>
            <Table size="small" sx={{ minWidth: 520 }} aria-label="Emails">
                <TableHead>
                    <TableRow>
                        <TableCell sx={{ ...tableHeadCellSx, width: 130 }}>Keep on merged record</TableCell>
                        <TableCell sx={tableHeadCellSx}>Email</TableCell>
                        <TableCell sx={{ ...tableHeadCellSx, width: 90 }}>Primary</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {emails.map((email) => {
                        const fromSurvivor = email.from === 'survivor';
                        const kept = fromSurvivor || !leaveOnLoser.has(email.id);
                        const collides = email.collidesWith ? byId.get(email.collidesWith) : undefined;
                        const isFinal = finalIds.has(email.id);
                        return (
                            <TableRow key={email.id} sx={{ '&:last-child td': { borderBottom: 0 } }}>
                                <TableCell sx={{ ...tableCellSx, py: 0 }}>
                                    <Tooltip title={fromSurvivor ? 'The kept record keeps its own emails.' : kept ? 'Moves to the kept record' : 'Stays on the merged-away record'}>
                                        <span>
                                            <Checkbox
                                                size="small"
                                                checked={kept}
                                                disabled={disabled || fromSurvivor}
                                                onChange={() => onToggleKeep(email.id)}
                                                slotProps={{ input: { 'aria-label': `Keep ${email.email} on the merged record` } }}
                                            />
                                        </span>
                                    </Tooltip>
                                </TableCell>
                                <TableCell sx={tableCellSx}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                        <Box component="span" sx={{ overflowWrap: 'anywhere', ...(!kept && { color: 'var(--mui-palette-text-secondary)', textDecoration: 'line-through' }) }}>
                                            {email.email}
                                        </Box>
                                        <Box component="span" sx={{ ...chipSx, fontSize: '0.62rem', py: 0 }}>
                                            {fromSurvivor ? 'Kept record' : 'Merged record'}
                                        </Box>
                                        {email.isOptedOut && (
                                            <Box component="span" sx={{ ...warnChipSx, fontSize: '0.62rem', py: 0 }}>
                                                Opted out
                                            </Box>
                                        )}
                                        {email.isInvalidBounce && (
                                            <Box component="span" sx={{ ...warnChipSx, fontSize: '0.62rem', py: 0 }}>
                                                Bounced
                                            </Box>
                                        )}
                                        {collides && kept && (
                                            <Tooltip title="Both records hold this address: it merges into the kept record’s row, keeping an opt-out or bounce of either.">
                                                <Box component="span" sx={{ ...chipSx, fontSize: '0.62rem', py: 0 }}>
                                                    Will merge with {collides.email}
                                                </Box>
                                            </Tooltip>
                                        )}
                                    </Box>
                                </TableCell>
                                <TableCell sx={{ ...tableCellSx, py: 0 }}>
                                    <Radio
                                        size="small"
                                        checked={isFinal && primaryId === email.id}
                                        disabled={disabled || !isFinal}
                                        onChange={() => onPrimary(email.id)}
                                        slotProps={{ input: { 'aria-label': `Make ${email.email} the primary email` } }}
                                    />
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </Box>
    );
}
