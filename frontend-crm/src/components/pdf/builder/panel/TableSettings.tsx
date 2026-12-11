'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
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
    type TableNumberFormat,
    type TablePart,
} from '@/lib/pdf-document';
import type { PdfFieldDefinition, PdfListDefinition } from '@/types/pdfTemplate.types';
import { tableCellActions, tableCellCaption } from '../canvas/tableActions';
import { FieldPickerButton, PickerButton } from '../common/FieldPicker';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { findBlock } from '../state/docOps';
import { useTableEdit } from '../state/useTableEdit';
import { ColorInput, Field, Segmented, SelectInput, TextInput } from './controls';
import { FieldFormatToggle } from './FieldFormatFields';
import { DragList, PartLookRow, removeButtonSx, reorderInPlace, rowIdOf, rowSx, SeparatorSelect } from './partControls';
import { TableLookSettings } from './TableLookSettings';
import { applyTableStyle, headingSx, hintSx, smallButtonSx, TableActionButtons, TableStyleFields, twoColumnsSx, type SetTableProps } from './tablePanelParts';
import { TableColumnSettings, TableRowSettings } from './TableRowColumnSettings';

/**
 * Table settings. With a cell selected on the page, four views: the cell (what it prints: texts, record fields, fields
 * of the repeating row's items, sums, reordered by drag and drop; merges; its look) (CRM-372), its row and its column
 * (CRM-373), and the whole table. Without one: how to start, and the table's look.
 */

type Scope = 'cell' | 'row' | 'column' | 'table';

const AGGREGATE_LABELS: Record<TableAggregate, string> = { sum: 'Sum', count: 'Count', min: 'Lowest', max: 'Highest', avg: 'Average' };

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

export function TableSettings({ block, set, disabled, accent }: { block: BlockOf<'table'>; set: SetTableProps; disabled: boolean; accent: string }) {
    const { focusedItem, focusItem, edit } = useBuilder();
    const { registry } = useBuilderEnv();
    const tableEdit = useTableEdit();
    const [scope, setScope] = useState<Scope>('cell');
    const p = block.props;
    const places = useMemo(() => tableCellPlaces(p), [p]);
    const cellId = focusedItem?.blockId === block.id && places.has(focusedItem.key) ? focusedItem.key : null;
    const repeatRow = p.body.find((r) => r.repeat);
    const list = repeatRow?.repeat ? registry.lists.find((l) => l.key === repeatRow.repeat?.list) : undefined;

    if (!cellId) {
        const firstCell = [...places.keys()][0];
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                <Typography sx={hintSx}>
                    Click a cell on the page to choose what it prints, or to set up its row and column. Double-click a cell, or select it and press Enter, to type its text. Drag the lines between columns to resize them.
                </Typography>
                {firstCell && (
                    <Button size="small" onClick={() => focusItem(block.id, firstCell)} sx={{ ...smallButtonSx, alignSelf: 'flex-start' }}>
                        Select the first cell
                    </Button>
                )}
                <TableLookSettings blockId={block.id} props={p} set={set} disabled={disabled} accent={accent} />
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
    const addPart = (part: TablePart) => setCell((c) => void c.parts.push(part));
    const full = cell.parts.length >= MAX_CELL_PARTS;
    const sums = summable(list);
    const actions = tableCellActions(p, cellId);

    const scoped = { blockId: block.id, props: p, cellId, place, set, disabled, accent };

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
            <Segmented<Scope>
                value={scope}
                onChange={setScope}
                options={[
                    { value: 'cell', label: 'Cell', title: 'What this cell prints, and its look' },
                    { value: 'row', label: 'Row', title: "This cell's row: heading, body or footer, repeat over a list, look" },
                    { value: 'column', label: 'Column', title: "This cell's column: width and look" },
                    { value: 'table', label: 'Table', title: 'The whole table: style, borders, colours' },
                ]}
                ariaLabel="Settings of the cell, its row, its column or the table"
            />
            {scope === 'row' && <TableRowSettings {...scoped} />}
            {scope === 'column' && <TableColumnSettings {...scoped} />}
            {scope === 'table' && <TableLookSettings blockId={block.id} props={p} set={set} disabled={disabled} accent={accent} />}
            {scope === 'cell' && (
                <>
                    {!disabled && <TableActionButtons actions={actions} group="merge" label="Cells" onRun={(a) => tableEdit(block.id, a.edit)} />}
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
                                        <PartBody part={part} index={i} setPart={setPart} disabled={disabled} fields={registry.fields} list={list} name={name} accent={accent} />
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
                    <TableStyleFields style={cell.style ?? {}} onChange={(recipe, key) => setCell((c) => applyTableStyle(c, recipe), key)} inherit="As its row" name="Cell" accent={accent} disabled={disabled} />
                </>
            )}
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
    accent,
}: {
    part: TablePart;
    index: number;
    setPart: (index: number, recipe: (part: TablePart) => void, coalesceKey?: string) => void;
    disabled: boolean;
    fields: PdfFieldDefinition[];
    list: PdfListDefinition | undefined;
    name: string;
    accent: string;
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
            {part.kind === 'field' && (
                <FieldFormatToggle path={part.path} fields={fields} format={part.format} onChange={(next, key) => setPart(index, (pt) => pt.kind === 'field' && void (pt.format = next), key)} disabled={disabled} name={name} />
            )}
            {part.kind === 'item' && list && (
                <Field label="Field">
                    <SelectInput value={part.key} options={list.fields.map((f) => ({ value: f.key, label: f.label }))} onChange={(v) => setPart(index, (pt) => pt.kind === 'item' && void (pt.key = v))} disabled={disabled} ariaLabel={`${name}: which field`} />
                </Field>
            )}
            {part.kind === 'aggregate' && (
                <Box sx={twoColumnsSx}>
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
            <Box sx={twoColumnsSx}>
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
            {part.label && (
                <Box sx={twoColumnsSx}>
                    <Field label="Label colour">
                        <ColorInput value={part.labelColor} onChange={(v) => setPart(index, (pt) => pt.kind !== 'text' && void (pt.labelColor = v))} accent={accent} disabled={disabled} ariaLabel={`${name} label colour`} />
                    </Field>
                    <Field label="Label weight">
                        <SelectInput
                            value={part.labelBold === undefined ? 'default' : part.labelBold ? 'bold' : 'regular'}
                            onChange={(v) =>
                                setPart(index, (pt) => {
                                    if (pt.kind === 'text') return;
                                    if (v === 'default') delete pt.labelBold;
                                    else pt.labelBold = v === 'bold';
                                })
                            }
                            options={[
                                { value: 'default', label: 'As the value' },
                                { value: 'bold', label: 'Bold' },
                                { value: 'regular', label: 'Regular' },
                            ]}
                            disabled={disabled}
                            ariaLabel={`${name} label weight`}
                        />
                    </Field>
                </Box>
            )}
        </>
    );
}
