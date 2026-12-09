'use client';

import React, { useMemo } from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import FormatItalicRoundedIcon from '@mui/icons-material/FormatItalicRounded';
import {
    MAX_CELL_PARTS,
    newTableAggregate,
    newTableField,
    newTableItem,
    newTableText,
    tableCellPlaces,
    TABLE_ZONES,
    type BlockOf,
    type CellPartPlacement,
    type TableAggregate,
    type TableCell,
    type TableCellStyle,
    type TableNumberFormat,
    type TablePart,
} from '@/lib/pdf-document';
import type { PdfFieldDefinition, PdfListDefinition } from '@/types/pdfTemplate.types';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { tableCellActions, tableCellCaption, type TableActionGroup } from '../canvas/tableActions';
import { FieldPickerButton, PickerButton } from '../common/FieldPicker';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { findBlock } from '../state/docOps';
import { useTableEdit } from '../state/useTableEdit';
import { ColorInput, Field, NumberInput, Segmented, SelectInput, TextInput } from './controls';
import { DragList, PartLookRow, removeButtonSx, reorderInPlace, rowIdOf, rowSx, SeparatorSelect, toggleSx } from './partControls';

/**
 * Table settings (CRM-372): the selected cell's place, its row / column / merge actions (the toolbar's twins, for
 * touch and keyboard), what it prints (texts, record fields, fields of the repeating row's items, sums), reordered by
 * drag and drop, and its own look. Without a selected cell: how to start, and Add row / Add column.
 */

const AGGREGATE_LABELS: Record<TableAggregate, string> = { sum: 'Sum', count: 'Count', min: 'Lowest', max: 'Highest', avg: 'Average' };
const ACTION_LABELS: Record<string, string> = {
    rowAbove: 'Insert above',
    rowBelow: 'Insert below',
    rowDelete: 'Delete',
    colLeft: 'Insert left',
    colRight: 'Insert right',
    colDelete: 'Delete',
    mergeRight: 'Merge right',
    mergeDown: 'Merge down',
    split: 'Split',
};
const GROUP_LABELS: Record<TableActionGroup, string> = { row: 'Row', column: 'Column', merge: 'Cells' };

const hintSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' } as const;
const headingSx = { fontSize: '0.72rem', fontWeight: 700, letterSpacing: 0.3, textTransform: 'uppercase', color: 'var(--mui-palette-text-secondary)' } as const;
const smallButtonSx = { ...secondaryButtonSx, minHeight: 32, px: 1, fontSize: '0.74rem' } as const;

/** Item fields that can be added up: numbers and amounts. */
const summable = (list: PdfListDefinition | undefined) => (list?.fields ?? []).filter((f) => (f.type === 'number' || f.type === 'currency') && f.key !== 'rowNo');

function partName(part: TablePart, fields: PdfFieldDefinition[], list: PdfListDefinition | undefined): { name: string; unknown: boolean } {
    const itemLabel = (key: string) => list?.fields.find((f) => f.key === key)?.label;
    switch (part.kind) {
        case 'text':
            return { name: 'Text', unknown: false };
        case 'field': {
            const label = fields.find((f) => f.path === part.path)?.label;
            return { name: label ?? `Unknown field (${part.path})`, unknown: !label };
        }
        case 'item': {
            const label = itemLabel(part.key);
            return { name: label ?? `Unknown list field (${part.key})`, unknown: !label };
        }
        case 'aggregate': {
            if (part.fn === 'count') return { name: `Count of ${list?.label ?? 'items'}`, unknown: false };
            const label = part.key ? itemLabel(part.key) : undefined;
            return { name: `${AGGREGATE_LABELS[part.fn]} of ${label ?? part.key ?? '…'}`, unknown: !label };
        }
    }
}

export function TableSettings({ block, disabled, accent }: { block: BlockOf<'table'>; disabled: boolean; accent: string }) {
    const { focusedItem, focusItem, edit } = useBuilder();
    const { registry } = useBuilderEnv();
    const tableEdit = useTableEdit();
    const p = block.props;
    const places = useMemo(() => tableCellPlaces(p), [p]);
    const cellId = focusedItem?.blockId === block.id && places.has(focusedItem.key) ? focusedItem.key : null;
    const repeatRow = p.body.find((r) => r.repeat);
    const list = repeatRow?.repeat ? registry.lists.find((l) => l.key === repeatRow.repeat?.list) : undefined;

    if (!cellId) {
        const firstCell = [...places.keys()][0];
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography sx={hintSx}>
                    Click a cell on the page to choose what it prints. Double-click a cell, or select it and press Enter, to type its text. Drag the lines between columns to resize them.
                </Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                    <Button size="small" startIcon={<AddRoundedIcon />} disabled={disabled} onClick={() => tableEdit(block.id, { kind: 'insertRow', zone: 'body', at: p.body.length })} sx={smallButtonSx}>
                        Add row
                    </Button>
                    <Button size="small" startIcon={<AddRoundedIcon />} disabled={disabled} onClick={() => tableEdit(block.id, { kind: 'insertColumn', at: p.columns.length })} sx={smallButtonSx}>
                        Add column
                    </Button>
                    {firstCell && (
                        <Button size="small" onClick={() => focusItem(block.id, firstCell)} sx={smallButtonSx}>
                            Select the first cell
                        </Button>
                    )}
                </Box>
            </Box>
        );
    }

    const place = places.get(cellId);
    const row = place ? p[place.zone][place.row] : undefined;
    const cell = row?.cells[place?.col ?? 0];
    if (!place || !row || !cell) return null;
    const inRepeat = Boolean(row.repeat);

    /** Edits the selected cell in place. */
    const setCell = (recipe: (c: TableCell) => void, coalesceKey?: string) =>
        edit(
            (d) => {
                const at = findBlock(d, block.id);
                if (at?.block.type !== 'table') return;
                for (const zone of TABLE_ZONES) {
                    for (const line of at.block.props[zone]) {
                        const target = line.cells.find((c) => c.id === cellId);
                        if (target) recipe(target);
                    }
                }
            },
            coalesceKey ? { coalesceKey: `${block.id}:${cellId}:${coalesceKey}` } : undefined,
        );
    const setPart = (index: number, recipe: (part: TablePart) => void, coalesceKey?: string) => setCell((c) => c.parts[index] && recipe(c.parts[index]), coalesceKey);
    const setStyle = (recipe: (style: TableCellStyle) => void) =>
        setCell((c) => {
            const style = { ...c.style };
            recipe(style);
            const kept = Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined)) as TableCellStyle;
            if (Object.keys(kept).length) c.style = kept;
            else delete c.style;
        });
    const addPart = (part: TablePart) => setCell((c) => void c.parts.push(part));
    const full = cell.parts.length >= MAX_CELL_PARTS;
    const sums = summable(list);
    const actions = tableCellActions(p, cellId);
    const style = cell.style ?? {};

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={headingSx}>Selected cell</Typography>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{tableCellCaption(p, cellId)}</Typography>
                    {inRepeat && <Typography sx={hintSx}>Repeats for each entry of {list?.label ?? 'its list'}.</Typography>}
                </Box>
                <Button size="small" onClick={() => focusItem(block.id, null)} sx={smallButtonSx}>
                    Done
                </Button>
            </Box>

            {!disabled && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {(['row', 'column', 'merge'] as const).map((group) => (
                        <Box key={group} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                            <Typography sx={{ ...hintSx, width: 52, flexShrink: 0 }}>{GROUP_LABELS[group]}</Typography>
                            {actions
                                .filter((a) => a.group === group)
                                .map((a) => (
                                    <Button
                                        key={a.id}
                                        size="small"
                                        title={a.label}
                                        onClick={() => tableEdit(block.id, a.edit)}
                                        sx={{ ...smallButtonSx, ...(a.danger ? { '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' } } : {}) }}
                                    >
                                        {ACTION_LABELS[a.id] ?? a.label}
                                    </Button>
                                ))}
                        </Box>
                    ))}
                </Box>
            )}

            <Typography sx={headingSx}>Prints</Typography>
            {cell.parts.length === 0 && <Typography sx={hintSx}>Nothing yet: add a text or a field.</Typography>}
            {cell.parts.length > 0 && (
                <DragList items={cell.parts} idOf={rowIdOf} disabled={disabled} gap={0.75} onReorder={(ids) => setCell((c) => reorderInPlace(c.parts, rowIdOf, ids))} rowSxOf={() => ({ ...rowSx, flexDirection: 'column', alignItems: 'stretch', gap: 0.75, backgroundColor: 'var(--mui-palette-background-paper)' })}>
                    {(part, i, handle) => {
                        const { name, unknown } = partName(part, registry.fields, list);
                        return (
                            <>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    {handle}
                                    <Typography title={name} sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: unknown ? 'normal' : 'nowrap', fontSize: '0.78rem', fontWeight: 600, color: unknown ? 'var(--mui-palette-error-main)' : 'var(--crm-slate-900)' }}>
                                        {name}
                                    </Typography>
                                    {i > 0 && (
                                        <Box sx={{ width: 112, flexShrink: 0 }}>
                                            <Segmented<CellPartPlacement>
                                                value={part.placement}
                                                onChange={(v) => setPart(i, (pt) => void (pt.placement = v))}
                                                options={[
                                                    { value: 'below', label: 'Below', title: 'On a line of its own' },
                                                    { value: 'inline', label: 'Inline', title: 'On the same line, after a separator' },
                                                ]}
                                                disabled={disabled}
                                                ariaLabel={`Where ${name} prints`}
                                            />
                                        </Box>
                                    )}
                                    <IconButton size="small" aria-label={`Remove ${name} from this cell`} title="Remove from this cell" disabled={disabled} onClick={() => setCell((c) => void c.parts.splice(i, 1))} sx={removeButtonSx}>
                                        <CloseRoundedIcon sx={{ fontSize: 15 }} />
                                    </IconButton>
                                </Box>
                                <PartBody part={part} index={i} setPart={setPart} disabled={disabled} fields={registry.fields} list={list} name={name} />
                                {i > 0 && part.placement === 'inline' && (
                                    <Field label="After">
                                        <SeparatorSelect
                                            value={part.separator}
                                            onChange={(value) =>
                                                setPart(i, (pt) => {
                                                    if (value === undefined) delete pt.separator;
                                                    else pt.separator = value;
                                                })
                                            }
                                            disabled={disabled}
                                            ariaLabel={`What goes before ${name}`}
                                        />
                                    </Field>
                                )}
                                <PartLookRow look={part} onChange={(recipe, key) => setPart(i, (pt) => recipe(pt), key)} name={name} accent={accent} disabled={disabled} coalesceKey={`size-${part.id}`} />
                            </>
                        );
                    }}
                </DragList>
            )}
            {!full && !disabled && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                    <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => addPart(newTableText('Text'))} sx={smallButtonSx}>
                        Text
                    </Button>
                    <FieldPickerButton fields={registry.fields} label="Field" variant="compact" onPick={(f) => addPart(newTableField(f.path))} />
                    {inRepeat && list && (
                        <PickerButton
                            options={list.fields.map((f) => ({ key: f.key, label: f.label, group: list.label }))}
                            label={`${list.label} field`}
                            icon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                            placeholder={`Search ${list.label} fields…`}
                            variant="compact"
                            onPick={(o) => addPart(newTableItem(o.key))}
                        />
                    )}
                    {!inRepeat && list && (
                        <PickerButton
                            options={[
                                { key: '', label: `Count of ${list.label}`, group: 'Count' },
                                ...sums.map((f) => ({ key: f.key, label: `Sum of ${f.label}`, group: 'Add up' })),
                            ]}
                            label="Sum or count"
                            icon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                            placeholder="Search fields to add up…"
                            variant="compact"
                            onPick={(o) => {
                                const f = sums.find((x) => x.key === o.key);
                                addPart(f ? newTableAggregate('sum', f.key, f.type === 'currency' ? 'currency' : 'number') : newTableAggregate('count', undefined, 'number'));
                            }}
                        />
                    )}
                </Box>
            )}
            {full && <Typography sx={hintSx}>A cell prints at most {MAX_CELL_PARTS} texts and fields.</Typography>}

            <Typography sx={headingSx}>Cell look</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 0.75 }}>
                <Field label="Align">
                    <SelectInput
                        value={style.align ?? 'default'}
                        onChange={(v) => setStyle((s) => void (s.align = v === 'default' ? undefined : v))}
                        options={[
                            { value: 'default', label: 'As its column' },
                            { value: 'left', label: 'Left' },
                            { value: 'center', label: 'Centre' },
                            { value: 'right', label: 'Right' },
                        ]}
                        disabled={disabled}
                        ariaLabel="Cell alignment"
                    />
                </Field>
                <Field label="Vertical">
                    <SelectInput
                        value={style.valign ?? 'default'}
                        onChange={(v) => setStyle((s) => void (s.valign = v === 'default' ? undefined : v))}
                        options={[
                            { value: 'default', label: 'As its row' },
                            { value: 'top', label: 'Top' },
                            { value: 'middle', label: 'Middle' },
                            { value: 'bottom', label: 'Bottom' },
                        ]}
                        disabled={disabled}
                        ariaLabel="Cell vertical alignment"
                    />
                </Field>
                <Field label="Background">
                    <ColorInput value={style.background} onChange={(v) => setStyle((s) => void (s.background = v))} accent={accent} disabled={disabled} ariaLabel="Cell background" />
                </Field>
                <Field label="Text colour">
                    <ColorInput value={style.color} onChange={(v) => setStyle((s) => void (s.color = v))} accent={accent} disabled={disabled} ariaLabel="Cell text colour" />
                </Field>
                <Field label="Weight">
                    <SelectInput
                        value={style.bold === undefined ? 'default' : style.bold ? 'bold' : 'regular'}
                        onChange={(v) => setStyle((s) => void (s.bold = v === 'default' ? undefined : v === 'bold'))}
                        options={[
                            { value: 'default', label: 'As its row' },
                            { value: 'bold', label: 'Bold' },
                            { value: 'regular', label: 'Regular' },
                        ]}
                        disabled={disabled}
                        ariaLabel="Cell text weight"
                    />
                </Field>
                <Field label="Size">
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <NumberInput value={style.sizePct} onChange={(v) => setStyle((s) => void (s.sizePct = v))} min={50} max={200} step={5} unit="%" optional disabled={disabled} ariaLabel="Cell text size" width={96} />
                        <Tooltip title="Italic" arrow>
                            <IconButton size="small" aria-label="Cell italic" aria-pressed={Boolean(style.italic)} disabled={disabled} onClick={() => setStyle((s) => void (s.italic = s.italic ? undefined : true))} sx={toggleSx(Boolean(style.italic))}>
                                <FormatItalicRoundedIcon sx={{ fontSize: 17 }} />
                            </IconButton>
                        </Tooltip>
                    </Box>
                </Field>
            </Box>
        </Box>
    );
}

/** What a part prints: its text, its field, or what it adds up; with label and "when empty" text for values. */
function PartBody({
    part,
    index,
    setPart,
    disabled,
    fields,
    list,
    name,
}: {
    part: TablePart;
    index: number;
    setPart: (index: number, recipe: (part: TablePart) => void, coalesceKey?: string) => void;
    disabled: boolean;
    fields: PdfFieldDefinition[];
    list: PdfListDefinition | undefined;
    name: string;
}) {
    if (part.kind === 'text') {
        return (
            <TextInput
                value={part.text}
                onChange={(v) => setPart(index, (pt) => pt.kind === 'text' && void (pt.text = v), `text-${part.id}`)}
                disabled={disabled}
                multiline
                placeholder="Text to print"
                ariaLabel="Text"
                maxLength={1000}
            />
        );
    }
    const sums = summable(list);
    return (
        <>
            {part.kind === 'field' && (
                <FieldPickerButton fields={fields} label="Change field" variant="compact" disabled={disabled} onPick={(f) => setPart(index, (pt) => pt.kind === 'field' && void (pt.path = f.path))} sx={{ alignSelf: 'flex-start' }} />
            )}
            {part.kind === 'item' && list && (
                <Field label="Field">
                    <SelectInput value={part.key} options={list.fields.map((f) => ({ value: f.key, label: f.label }))} onChange={(v) => setPart(index, (pt) => pt.kind === 'item' && void (pt.key = v))} disabled={disabled} ariaLabel={`${name}: which field`} />
                </Field>
            )}
            {part.kind === 'aggregate' && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 0.75 }}>
                    <Field label="Work out">
                        <SelectInput<TableAggregate>
                            value={part.fn}
                            options={(Object.keys(AGGREGATE_LABELS) as TableAggregate[]).map((fn) => ({ value: fn, label: AGGREGATE_LABELS[fn] }))}
                            onChange={(fn) =>
                                setPart(index, (pt) => {
                                    if (pt.kind !== 'aggregate') return;
                                    pt.fn = fn;
                                    if (fn !== 'count' && !pt.key && sums[0]) pt.key = sums[0].key;
                                })
                            }
                            disabled={disabled}
                            ariaLabel={`${name}: what to work out`}
                        />
                    </Field>
                    {part.fn !== 'count' && (
                        <Field label="Of">
                            <SelectInput
                                value={part.key ?? ''}
                                options={[...(part.key && !sums.some((f) => f.key === part.key) ? [{ value: part.key, label: part.key }] : []), ...sums.map((f) => ({ value: f.key, label: f.label }))]}
                                onChange={(v) => setPart(index, (pt) => pt.kind === 'aggregate' && void (pt.key = v))}
                                disabled={disabled}
                                ariaLabel={`${name}: field to add up`}
                            />
                        </Field>
                    )}
                    {part.fn !== 'count' && (
                        <Field label="Print as">
                            <Segmented<TableNumberFormat>
                                value={part.format}
                                onChange={(v) => setPart(index, (pt) => pt.kind === 'aggregate' && void (pt.format = v))}
                                options={[
                                    { value: 'currency', label: 'Amount' },
                                    { value: 'number', label: 'Number' },
                                ]}
                                disabled={disabled}
                                ariaLabel={`${name}: print as`}
                            />
                        </Field>
                    )}
                </Box>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 0.75 }}>
                <Field label="Label before it">
                    <TextInput value={part.label} onChange={(v) => setPart(index, (pt) => pt.kind !== 'text' && void (pt.label = v), `label-${part.id}`)} disabled={disabled} placeholder="e.g. Total: " ariaLabel={`${name} label`} maxLength={40} />
                </Field>
                <Field label="When empty, print">
                    <TextInput
                        value={part.fallback ?? ''}
                        onChange={(v) =>
                            setPart(
                                index,
                                (pt) => {
                                    if (pt.kind === 'text') return;
                                    if (v) pt.fallback = v;
                                    else delete pt.fallback;
                                },
                                `fallback-${part.id}`,
                            )
                        }
                        disabled={disabled}
                        placeholder="Nothing"
                        ariaLabel={`What ${name} prints when it has no value`}
                        maxLength={40}
                    />
                </Field>
            </Box>
        </>
    );
}
