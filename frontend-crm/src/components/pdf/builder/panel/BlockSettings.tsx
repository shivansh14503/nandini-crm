'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Box, Button, Checkbox, Divider, IconButton, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import DriveFileMoveOutlinedIcon from '@mui/icons-material/DriveFileMoveOutlined';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import {
    BLOCK_LABELS,
    blockToTable,
    canTurnIntoTable,
    CODE_KIND_LABELS,
    CODE_KINDS,
    codeText,
    columnHidesWhenEmpty,
    COLUMNS_LIMITS,
    lineItemColumnFrom,
    MAX_CELL_PARTS,
    newCellPart,
    newId,
    type Block,
    type BlockOf,
    type BlockType,
    type CellPart,
    type CellPartPlacement,
    type LineItemsDrop,
    type TermsNameDisplay,
    type TermsSectionKey,
} from '@/lib/pdf-document';
import type { LineItemColumnDefinition, LineItemColumnGroup, PdfFieldDefinition } from '@/types/pdfTemplate.types';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ISSUER_TEXT, recordNoun } from '../blockMeta';
import type { DragSource } from '../dnd/BuilderDnd';
import { FieldPickerButton, PickerButton, type PickerOption } from '../common/FieldPicker';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { findBlock } from '../state/docOps';
import { useLineItemsDrop } from '../state/useLineItemsDrop';
import { ColorInput, Field, NumberInput, PanelSection, Segmented, SelectInput, SwitchRow, TextInput } from './controls';
import { ColumnsLayoutFields } from './ColumnsLayoutFields';
import { FieldFormatFields, FieldFormatToggle } from './FieldFormatFields';
import { DragList, PartLookRow, removeButtonSx, reorderInPlace, rowIdOf, rowSx, SeparatorSelect } from './partControls';
import { ImageUploadField } from './ImageUploadField';
import { TableSettings } from './TableSettings';

/** The "<Block> settings" accordion: what the block shows (its props), per block type. */

type Props<T extends BlockType> = {
    block: BlockOf<T>;
    set: (recipe: (props: BlockOf<T>['props']) => void, coalesceKey?: string) => void;
    disabled: boolean;
    fields: PdfFieldDefinition[];
    accent: string;
};

const keyOf = (item: { key: string }) => item.key;

function fieldLabel(fields: PdfFieldDefinition[], path: string): string {
    return fields.find((f) => f.path === path)?.label ?? `Unknown field (${path})`;
}

// ─── Per type ───────────────────────────────────────────────────────────────────

function TextLike({ block }: { block: BlockOf<'title'> | BlockOf<'text'> }) {
    const { setEditingBlock } = useBuilder();
    const { readOnly } = useBuilderEnv();
    return (
        <Button variant="outlined" size="small" startIcon={<EditOutlinedIcon sx={{ fontSize: 16 }} />} disabled={readOnly} onClick={() => setEditingBlock(block.id)} sx={{ ...secondaryButtonSx, alignSelf: 'flex-start' }}>
            Edit text on the page
        </Button>
    );
}

function ImageSettings({ block, set, disabled }: Props<'image'>) {
    const { module, notify } = useBuilderEnv();
    const p = block.props;
    return (
        <>
            <Field label="Image">
                <Segmented
                    value={p.source}
                    onChange={(v) => set((pp) => void (pp.source = v))}
                    options={[
                        { value: 'logo', label: 'Logo', title: 'Company logo' },
                        { value: 'seal', label: 'Seal', title: 'Company seal' },
                        { value: 'asset', label: 'Upload', title: 'Uploaded image' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Image source"
                />
            </Field>
            {p.source === 'asset' ? (
                <ImageUploadField value={p.assetKey} onChange={(key) => set((pp) => void (pp.assetKey = key))} onError={(m) => notify(m, 'error')} disabled={disabled} removable={false} />
            ) : (
                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Uses the {p.source} of {ISSUER_TEXT[module]} (Admin › Company Details), else the one set in Document settings → Company.
                </Typography>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                <Field label="Width" hint="0 = natural">
                    <NumberInput value={p.widthMm} onChange={(v) => set((pp) => void (pp.widthMm = v ?? 0), 'img-w')} min={0} max={300} unit="mm" disabled={disabled} ariaLabel="Image width" />
                </Field>
                <Field label="Height" hint="0 = auto">
                    <NumberInput value={p.heightMm} onChange={(v) => set((pp) => void (pp.heightMm = v ?? 0), 'img-h')} min={0} max={300} unit="mm" disabled={disabled} ariaLabel="Image height" />
                </Field>
            </Box>
            <Field label="Alignment">
                <Segmented
                    value={p.align}
                    onChange={(v) => set((pp) => void (pp.align = v))}
                    options={[
                        { value: 'left', label: 'Left' },
                        { value: 'center', label: 'Center' },
                        { value: 'right', label: 'Right' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Image alignment"
                />
            </Field>
            <Field label="Alt text">
                <TextInput value={p.alt} onChange={(v) => set((pp) => void (pp.alt = v), 'img-alt')} disabled={disabled} ariaLabel="Alt text" maxLength={120} />
            </Field>
        </>
    );
}

function DividerSettings({ block, set, disabled, accent }: Props<'divider'>) {
    const p = block.props;
    return (
        <>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                <Field label="Thickness">
                    <NumberInput value={p.thickness} onChange={(v) => set((pp) => void (pp.thickness = v ?? 1), 'div-t')} min={0.5} max={10} step={0.5} unit="px" disabled={disabled} ariaLabel="Line thickness" />
                </Field>
                <Field label="Width">
                    <NumberInput value={p.widthPct} onChange={(v) => set((pp) => void (pp.widthPct = v ?? 100), 'div-w')} min={5} max={100} unit="%" disabled={disabled} ariaLabel="Line width" />
                </Field>
            </Box>
            <Field label="Line style">
                <Segmented
                    value={p.lineStyle}
                    onChange={(v) => set((pp) => void (pp.lineStyle = v))}
                    options={[
                        { value: 'solid', label: 'Solid' },
                        { value: 'dashed', label: 'Dashed' },
                        { value: 'dotted', label: 'Dotted' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Line style"
                />
            </Field>
            <Field label="Colour">
                <ColorInput value={p.color} onChange={(v) => set((pp) => void (pp.color = v ?? '#cbd5e1'))} accent={accent} allowNone={false} disabled={disabled} ariaLabel="Line colour" />
            </Field>
        </>
    );
}

function FieldSettings({ block, set, disabled, fields, accent }: Props<'field'>) {
    const p = block.props;
    return (
        <>
            <Field label="Field">
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)', flex: 1, minWidth: 0 }} noWrap>
                        {fieldLabel(fields, p.path)}
                    </Typography>
                    <FieldPickerButton
                        fields={fields}
                        label="Change"
                        variant="compact"
                        disabled={disabled}
                        onPick={(f) =>
                            set((pp) => {
                                pp.path = f.path;
                                pp.label = f.label;
                            })
                        }
                    />
                </Box>
            </Field>
            <Field label="Label">
                <TextInput value={p.label} onChange={(v) => set((pp) => void (pp.label = v), 'field-label')} disabled={disabled} ariaLabel="Field label" maxLength={80} />
            </Field>
            <SwitchRow label="Show label" checked={p.showLabel} onChange={(v) => set((pp) => void (pp.showLabel = v))} disabled={disabled} />
            <Field label="Layout">
                <Segmented
                    value={p.layout}
                    onChange={(v) => set((pp) => void (pp.layout = v))}
                    options={[
                        { value: 'inline', label: 'Label: value' },
                        { value: 'stacked', label: 'Label above' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Field layout"
                />
            </Field>
            <SwitchRow label="Bold label" checked={p.labelBold} onChange={(v) => set((pp) => void (pp.labelBold = v))} disabled={disabled} />
            <Field label="Label colour">
                <ColorInput value={p.labelColor} onChange={(v) => set((pp) => void (pp.labelColor = v))} accent={accent} disabled={disabled} ariaLabel="Label colour" />
            </Field>
            <Divider />
            <FieldFormatFields path={p.path} fields={fields} format={p.format} onChange={(next, key) => set((pp) => void (pp.format = next), key)} disabled={disabled} name="Value" />
        </>
    );
}

function DetailsListSettings({ block, set, disabled, fields, accent }: Props<'detailsList'>) {
    const p = block.props;
    return (
        <>
            <Field label="Rows">
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    <DragList items={p.rows} idOf={rowIdOf} disabled={disabled} gap={0.75} onReorder={(ids) => set((pp) => reorderInPlace(pp.rows, rowIdOf, ids))} rowSxOf={() => ({ ...rowSx, flexDirection: 'column', alignItems: 'stretch' })}>
                        {(row, i, handle) => (
                            <>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    {handle}
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <TextInput value={row.label} onChange={(v) => set((pp) => void (pp.rows[i].label = v), `row-${row.id}`)} disabled={disabled} ariaLabel={`Row ${i + 1} label`} maxLength={80} />
                                    </Box>
                                    <IconButton size="small" aria-label={`Remove row ${i + 1}`} disabled={disabled} onClick={() => set((pp) => void pp.rows.splice(i, 1))} sx={removeButtonSx}>
                                        <CloseRoundedIcon sx={{ fontSize: 15 }} />
                                    </IconButton>
                                </Box>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', flex: 1, minWidth: 0 }} noWrap title={row.path}>
                                        {fieldLabel(fields, row.path)}
                                    </Typography>
                                    <Tooltip title="Hide the row when the value is empty" arrow>
                                        <Box component="label" sx={{ display: 'flex', alignItems: 'center', fontSize: '0.68rem', color: 'var(--mui-palette-text-secondary)' }}>
                                            <Checkbox size="small" checked={row.hideIfEmpty} disabled={disabled} onChange={(e) => set((pp) => void (pp.rows[i].hideIfEmpty = e.target.checked))} sx={{ p: 0.25 }} />
                                            Hide empty
                                        </Box>
                                    </Tooltip>
                                    <FieldPickerButton fields={fields} label="Field" variant="compact" disabled={disabled} onPick={(f) => set((pp) => void (pp.rows[i].path = f.path))} />
                                </Box>
                                <FieldFormatToggle path={row.path} fields={fields} format={row.format} onChange={(next, key) => set((pp) => void (pp.rows[i].format = next), key)} disabled={disabled} name={`Row ${i + 1}`} />
                            </>
                        )}
                    </DragList>
                    <FieldPickerButton
                        fields={fields}
                        label="Add row"
                        disabled={disabled || p.rows.length >= 40}
                        onPick={(f) => set((pp) => void pp.rows.push({ id: newId('r'), path: f.path, label: f.label, hideIfEmpty: true }))}
                        sx={{ alignSelf: 'flex-start' }}
                    />
                </Box>
            </Field>
            <Field label="Label column width">
                <NumberInput value={p.labelWidthPct} onChange={(v) => set((pp) => void (pp.labelWidthPct = v ?? 40), 'dl-w')} min={10} max={80} unit="%" disabled={disabled} ariaLabel="Label column width" />
            </Field>
            <SwitchRow label="Bold values" checked={p.valueBold} onChange={(v) => set((pp) => void (pp.valueBold = v))} disabled={disabled} />
            <SwitchRow label="Borders" checked={p.bordered} onChange={(v) => set((pp) => void (pp.bordered = v))} disabled={disabled} />
            <Field label="Label colour">
                <ColorInput value={p.labelColor} onChange={(v) => set((pp) => void (pp.labelColor = v))} accent={accent} disabled={disabled} ariaLabel="Label colour" />
            </Field>
        </>
    );
}

function AddressSettings({ block, set, disabled }: Props<'address'>) {
    const p = block.props;
    return (
        <>
            <Field label="Address">
                <Segmented
                    value={p.which}
                    onChange={(v) => set((pp) => void (pp.which = v))}
                    options={[
                        { value: 'billing', label: 'Billing' },
                        { value: 'shipping', label: 'Shipping' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Which address"
                />
            </Field>
            <Field label="Heading" hint="Leave empty for none">
                <TextInput value={p.title} onChange={(v) => set((pp) => void (pp.title = v), 'addr-title')} disabled={disabled} ariaLabel="Address heading" maxLength={80} />
            </Field>
            <Field label="Lines">
                {(['street', 'city', 'state', 'postalCode', 'country'] as const).map((part) => (
                    <SwitchRow
                        key={part}
                        label={{ street: 'Street', city: 'City', state: 'State', postalCode: 'Postal code', country: 'Country' }[part]}
                        checked={p.parts[part]}
                        onChange={(v) => set((pp) => void (pp.parts[part] = v))}
                        disabled={disabled}
                    />
                ))}
            </Field>
        </>
    );
}

const COLUMN_GROUP_ORDER: readonly LineItemColumnGroup[] = ['Line item', 'Product', 'GST'];

type ColumnOption = PickerOption & { column: LineItemColumnDefinition };

/** The registry's columns not in `present` yet, grouped for the Add column / Add field pickers (catalog order within a group). */
function columnOptions(registry: LineItemColumnDefinition[], present: readonly { key: string }[]): ColumnOption[] {
    return COLUMN_GROUP_ORDER.flatMap((group) =>
        registry.filter((c) => c.group === group && !present.some((col) => col.key === c.key)).map((c) => ({ key: c.key, label: c.label, group: c.group, column: c })),
    );
}

type LineItemColumn = BlockOf<'lineItems'>['props']['columns'][number];

/** "Move" menu of a cell part: into another column's cells, or out as a column of its own (the drag's menu twin). */
function MovePartMenu({ name, otherColumns, onMove, disabled }: { name: string; otherColumns: { key: string; label: string }[]; onMove: (drop: LineItemsDrop | 'ownColumn') => void; disabled: boolean }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const pick = (drop: LineItemsDrop | 'ownColumn') => {
        setAnchor(null);
        onMove(drop);
    };
    return (
        <>
            <Tooltip title="Move to another column" arrow>
                <span>
                    <IconButton size="small" aria-label={`Move ${name} to another column`} aria-haspopup="menu" disabled={disabled} onClick={(e) => setAnchor(e.currentTarget)} sx={{ ...removeButtonSx, '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}>
                        <DriveFileMoveOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                </span>
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { maxHeight: 320, minWidth: 200 } } }}>
                <MenuItem onClick={() => pick('ownColumn')} sx={{ fontSize: '0.82rem' }}>
                    Make it a column of its own
                </MenuItem>
                {otherColumns.length > 0 && <Divider />}
                {otherColumns.map((c) => (
                    <MenuItem key={c.key} onClick={() => pick({ zone: 'cell', key: c.key })} sx={{ fontSize: '0.82rem' }}>
                        Into {c.label}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}

/**
 * "Fields in this cell" of a line-item column (CRM-369): more values printed in the column's cells after its own, each
 * under it or on the same line, with an optional label and its own colour, size and weight. Reordered by drag and drop.
 */
function CellPartsEditor({
    column,
    registry,
    update,
    disabled,
    accent,
    open,
    onToggle,
    otherColumns,
    onMovePart,
}: {
    column: LineItemColumn;
    registry: LineItemColumnDefinition[];
    /** Edits the column's parts in place (an empty list removes them). */
    update: (recipe: (parts: CellPart[]) => void, coalesceKey?: string) => void;
    disabled: boolean;
    accent: string;
    /** Open while the column is the one selected (on the page or here). */
    open: boolean;
    onToggle: () => void;
    /** The table's other shown columns, for the Move menu. */
    otherColumns: { key: string; label: string }[];
    onMovePart: (partId: string, drop: LineItemsDrop | 'ownColumn') => void;
}) {
    const parts = column.parts ?? [];
    const labelOf = (key: string) => registry.find((c) => c.key === key)?.label;
    const addable = columnOptions(registry, [{ key: column.key }, ...parts]);
    const summary = parts.map((part) => labelOf(part.key) ?? part.key).join(', ');
    return (
        <Box sx={{ pl: 3.25, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Button
                size="small"
                variant="text"
                onClick={onToggle}
                aria-expanded={open}
                endIcon={<ExpandMoreRoundedIcon sx={{ fontSize: 18, transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : 'none' }} />}
                sx={{ alignSelf: 'flex-start', textTransform: 'none', fontSize: '0.72rem', fontWeight: 600, minHeight: 32, px: 0.75, color: 'var(--crm-text-blue-700)', maxWidth: '100%' }}
            >
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {parts.length ? `Also in this cell: ${summary}` : 'Add more fields to this cell'}
                </Box>
            </Button>
            {open && (
                // Presses inside stay here: they must not start dragging the column itself.
                <Box onPointerDown={(e) => e.stopPropagation()} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {parts.length > 0 && (
                        <DragList items={parts} idOf={rowIdOf} disabled={disabled} gap={0.75} onReorder={(ids) => update((list) => reorderInPlace(list, rowIdOf, ids))} rowSxOf={() => ({ ...rowSx, flexDirection: 'column', alignItems: 'stretch', gap: 0.75, backgroundColor: 'var(--mui-palette-background-paper)' })}>
                            {(part, i, handle) => {
                                const name = labelOf(part.key);
                                return (
                                    <>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                            {handle}
                                            <Typography
                                                title={name ?? part.key}
                                                sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: name ? 'nowrap' : 'normal', fontSize: '0.78rem', fontWeight: 600, color: name ? 'var(--crm-slate-900)' : 'var(--mui-palette-error-main)' }}
                                            >
                                                {name ?? `Unknown field (${part.key}): remove it to save`}
                                            </Typography>
                                            <Box sx={{ width: 112, flexShrink: 0 }}>
                                                <Segmented<CellPartPlacement>
                                                    value={part.placement}
                                                    onChange={(v) => update((list) => void (list[i].placement = v))}
                                                    options={[
                                                        { value: 'below', label: 'Below', title: 'On a line of its own' },
                                                        { value: 'inline', label: 'Inline', title: 'On the same line, after a separator' },
                                                    ]}
                                                    disabled={disabled}
                                                    ariaLabel={`Where ${name ?? part.key} prints`}
                                                />
                                            </Box>
                                            <MovePartMenu name={name ?? part.key} otherColumns={otherColumns} onMove={(drop) => onMovePart(part.id, drop)} disabled={disabled} />
                                            <IconButton size="small" aria-label={`Remove ${name ?? part.key} from this cell`} title="Remove from this cell" disabled={disabled} onClick={() => update((list) => void list.splice(i, 1))} sx={removeButtonSx}>
                                                <CloseRoundedIcon sx={{ fontSize: 15 }} />
                                            </IconButton>
                                        </Box>
                                        <TextInput value={part.label} onChange={(v) => update((list) => void (list[i].label = v), `part-label-${part.id}`)} disabled={disabled} placeholder="Label before the value, e.g. HSN: " ariaLabel={`${name ?? part.key} label`} maxLength={40} />
                                        <Box sx={{ display: 'grid', gridTemplateColumns: part.placement === 'inline' ? { xs: '1fr', sm: '1fr 1fr' } : '1fr', gap: 0.75 }}>
                                            {part.placement === 'inline' && (
                                                <Field label="After">
                                                    <SeparatorSelect
                                                        value={part.separator}
                                                        onChange={(value) =>
                                                            update((list) => {
                                                                if (value === undefined) delete list[i].separator;
                                                                else list[i].separator = value;
                                                            })
                                                        }
                                                        disabled={disabled}
                                                        ariaLabel={`What goes before ${name ?? part.key}`}
                                                    />
                                                </Field>
                                            )}
                                            <Field label="When empty, print">
                                                <TextInput
                                                    value={part.fallback ?? ''}
                                                    onChange={(v) =>
                                                        update((list) => {
                                                            if (v) list[i].fallback = v;
                                                            else delete list[i].fallback;
                                                        }, `part-fallback-${part.id}`)
                                                    }
                                                    disabled={disabled}
                                                    placeholder="Nothing"
                                                    ariaLabel={`What ${name ?? part.key} prints when a line item has no value`}
                                                    maxLength={40}
                                                />
                                            </Field>
                                        </Box>
                                        <PartLookRow look={part} onChange={(recipe, key) => update((list) => recipe(list[i]), key)} name={name ?? part.key} accent={accent} disabled={disabled} coalesceKey={`part-size-${part.id}`} />
                                    </>
                                );
                            }}
                        </DragList>
                    )}
                    {addable.length > 0 && parts.length < MAX_CELL_PARTS && (
                        <PickerButton
                            options={addable}
                            label="Add field to this cell"
                            icon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                            placeholder="Search line item, product and GST fields…"
                            variant="compact"
                            disabled={disabled}
                            onPick={(o) => update((list) => void list.push(newCellPart(o.key)))}
                            sx={{ alignSelf: 'flex-start' }}
                        />
                    )}
                </Box>
            )}
        </Box>
    );
}

const chipSx = {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: 32,
    px: 1.25,
    borderRadius: '16px',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    color: 'var(--crm-slate-700)',
    fontSize: '0.74rem',
    fontWeight: 600,
    cursor: 'grab',
    userSelect: 'none',
    WebkitTouchCallout: 'none',
    transition: 'border-color 120ms, background-color 120ms, color 120ms',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
    '&:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)', outlineOffset: 2 },
} as const;

/** A line-item field to drag onto the table; a tap or Enter adds it without dragging. */
function FieldChip({ column, used, disabled, onActivate }: { column: LineItemColumnDefinition; used: boolean; disabled: boolean; onActivate: () => void }) {
    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
        id: `line-item-field:${column.key}`,
        data: { source: 'line-item-field', key: column.key, label: column.label } satisfies DragSource,
        disabled,
    });
    return (
        <Box
            ref={setNodeRef}
            {...attributes}
            {...listeners}
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled}
            aria-label={`${column.label}${used ? ' (in the table)' : ''}`}
            onClick={() => !disabled && onActivate()}
            onKeyDown={(e) => {
                if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onActivate();
                }
            }}
            sx={{
                ...chipSx,
                ...(used ? { borderColor: 'var(--mui-palette-primary-softBorder)', color: 'var(--crm-text-blue-700)' } : {}),
                opacity: disabled ? 0.5 : isDragging ? 0.4 : 1,
                cursor: disabled ? 'default' : 'grab',
            }}
        >
            {column.label}
        </Box>
    );
}

/**
 * Every line-item field as a chip (CRM-370): drag one onto the table, next to a heading to make it a column there or
 * onto a column to print it in that column's cells. A tap adds it to the selected column's cells, or as a last column.
 */
function LineItemFieldPalette({ block, focusKey, disabled }: { block: BlockOf<'lineItems'>; focusKey: string | null; disabled: boolean }) {
    const { registry } = useBuilderEnv();
    const dropOnTable = useLineItemsDrop();
    const [query, setQuery] = useState('');
    const columns = block.props.columns;
    const used = new Set(columns.flatMap((c) => (c.visible ? [c.key, ...(c.parts ?? []).map((part) => part.key)] : (c.parts ?? []).map((part) => part.key))));
    const lastShown = [...columns].reverse().find((c) => c.visible) ?? columns[columns.length - 1];
    const q = query.trim().toLowerCase();
    const groups = COLUMN_GROUP_ORDER.map((group) => ({ group, items: registry.lineItemColumns.filter((c) => c.group === group && (!q || c.label.toLowerCase().includes(q))) })).filter((g) => g.items.length);
    const add = (key: string) => {
        if (focusKey) dropOnTable(block.id, { kind: 'field', key }, { zone: 'cell', key: focusKey });
        else if (lastShown) dropOnTable(block.id, { kind: 'field', key }, { zone: 'column', key: lastShown.key, side: 'after' });
    };
    const focusedLabel = columns.find((c) => c.key === focusKey)?.label;
    return (
        <Field
            label="Fields"
            hint={
                focusedLabel
                    ? `Drag a field onto the table: next to a heading for a new column, onto a column to print it in its cells. Tap to add it to the ${focusedLabel} cells.`
                    : 'Drag a field onto the table: next to a heading for a new column, onto a column to print it in its cells. Tap to add it as the last column.'
            }
        >
            <Box sx={{ position: 'relative' }}>
                <SearchRoundedIcon sx={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 16, color: 'var(--mui-palette-text-muted)', pointerEvents: 'none', zIndex: 1 }} />
                <Box sx={{ '& input': { pl: '28px !important' } }}>
                    <TextInput value={query} onChange={setQuery} placeholder="Search line item, product and GST fields…" ariaLabel="Search line-item fields" />
                </Box>
            </Box>
            <Box sx={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1, pr: 0.5 }}>
                {groups.map(({ group, items }) => (
                    <Box key={group} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                        <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: 'var(--mui-palette-text-secondary)' }}>{group}</Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                            {items.map((c) => (
                                <FieldChip key={c.key} column={c} used={used.has(c.key)} disabled={disabled} onActivate={() => add(c.key)} />
                            ))}
                        </Box>
                    </Box>
                ))}
                {groups.length === 0 && <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>No field matches “{query}”.</Typography>}
            </Box>
        </Field>
    );
}

function LineItemsSettings({ block, set, disabled, accent }: Props<'lineItems'>) {
    const { registry } = useBuilderEnv();
    const { focusedItem, focusItem } = useBuilder();
    const dropOnTable = useLineItemsDrop();
    const p = block.props;
    const addable = columnOptions(registry.lineItemColumns, p.columns);
    const known = new Set(registry.lineItemColumns.map((c) => c.key));
    const focusKey = focusedItem?.blockId === block.id ? focusedItem.key : null;
    const listRef = useRef<HTMLDivElement>(null);
    // The column selected on the page comes into view here.
    useEffect(() => {
        if (!focusKey) return;
        listRef.current?.querySelector(`[data-column-row="${CSS.escape(focusKey)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [focusKey]);
    return (
        <>
            <LineItemFieldPalette block={block} focusKey={focusKey} disabled={disabled} />
            <Field label="Columns" hint="Tick to show. Widths are % of the table; leave empty to share the remaining space. Hide when empty drops a column no line item has a value in. On the page: click a column to select it, drag a heading to move it, double-click a heading to rename it.">
                <Box ref={listRef} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    <DragList
                        items={p.columns}
                        idOf={keyOf}
                        disabled={disabled}
                        gap={0.75}
                        onReorder={(ids) => set((pp) => reorderInPlace(pp.columns, keyOf, ids))}
                        rowSxOf={(col) => ({
                            ...rowSx,
                            flexDirection: 'column',
                            alignItems: 'stretch',
                            gap: 0.5,
                            opacity: col.visible ? 1 : 0.7,
                            ...(col.key === focusKey ? { borderColor: 'var(--crm-blue-300)', boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.18)' } : {}),
                        })}
                    >
                        {(col, i, handle) => (
                            <>
                                <Box data-column-row={col.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    {handle}
                                    <Checkbox size="small" checked={col.visible} disabled={disabled} onChange={(e) => set((pp) => void (pp.columns[i].visible = e.target.checked))} sx={{ p: 0.25 }} slotProps={{ input: { 'aria-label': `Show ${col.label}` } }} />
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <TextInput value={col.label} onChange={(v) => set((pp) => void (pp.columns[i].label = v), `col-${col.key}`)} disabled={disabled} ariaLabel={`${col.key} column label`} maxLength={60} />
                                    </Box>
                                    <IconButton size="small" aria-label={`Remove the ${col.label} column`} title="Remove column" disabled={disabled} onClick={() => set((pp) => void pp.columns.splice(i, 1))} sx={removeButtonSx}>
                                        <CloseRoundedIcon sx={{ fontSize: 15 }} />
                                    </IconButton>
                                </Box>
                                {!known.has(col.key) && (
                                    <Typography sx={{ pl: 3.5, fontSize: '0.7rem', color: 'var(--mui-palette-error-main)' }}>This field no longer exists. Remove the column to save the template.</Typography>
                                )}
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 3.5 }}>
                                    <Typography component="span" sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        Width
                                    </Typography>
                                    <NumberInput value={col.widthPct} onChange={(v) => set((pp) => void (pp.columns[i].widthPct = v), `colw-${col.key}`)} min={2} max={90} unit="%" optional disabled={disabled} ariaLabel={`${col.label} width`} width={96} />
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Segmented
                                            value={col.align}
                                            onChange={(v) => set((pp) => void (pp.columns[i].align = v))}
                                            options={[
                                                { value: 'left', label: 'L', title: 'Align left' },
                                                { value: 'center', label: 'C', title: 'Align center' },
                                                { value: 'right', label: 'R', title: 'Align right' },
                                            ]}
                                            disabled={disabled}
                                            ariaLabel={`${col.label} alignment`}
                                        />
                                    </Box>
                                </Box>
                                <Tooltip title="Leave this column out when no line item has a value in it or in its other fields (blank, - or 0)" arrow>
                                    <Box component="label" sx={{ display: 'flex', alignItems: 'center', alignSelf: 'flex-start', gap: 0.5, pl: 3.25, minHeight: 32, fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', cursor: disabled ? 'default' : 'pointer' }}>
                                        <Checkbox size="small" checked={columnHidesWhenEmpty(col)} disabled={disabled} onChange={(e) => set((pp) => void (pp.columns[i].hideIfEmpty = e.target.checked))} sx={{ p: 0.25 }} />
                                        Hide when empty
                                    </Box>
                                </Tooltip>
                                <CellPartsEditor
                                    column={col}
                                    registry={registry.lineItemColumns}
                                    disabled={disabled}
                                    accent={accent}
                                    open={col.key === focusKey}
                                    onToggle={() => focusItem(block.id, col.key === focusKey ? null : col.key)}
                                    otherColumns={p.columns.filter((c) => c.visible && c.key !== col.key).map((c) => ({ key: c.key, label: c.label || c.key }))}
                                    onMovePart={(partId, drop) =>
                                        dropOnTable(block.id, { kind: 'part', columnKey: col.key, partId }, drop === 'ownColumn' ? { zone: 'column', key: col.key, side: 'after' } : drop)
                                    }
                                    update={(recipe, coalesceKey) =>
                                        set((pp) => {
                                            const target = pp.columns[i];
                                            const list = target.parts ?? [];
                                            recipe(list);
                                            if (list.length) target.parts = list;
                                            else delete target.parts;
                                        }, coalesceKey)
                                    }
                                />
                            </>
                        )}
                    </DragList>
                    {addable.length > 0 && (
                        <PickerButton
                            options={addable}
                            label="Add column"
                            icon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                            placeholder="Search line item, product and GST fields…"
                            disabled={disabled}
                            onPick={(o) => set((pp) => void pp.columns.push({ ...lineItemColumnFrom(o.column), visible: true }))}
                            sx={{ alignSelf: 'flex-start' }}
                        />
                    )}
                </Box>
            </Field>
            <Field label="Borders">
                <Segmented
                    value={p.borders}
                    onChange={(v) => set((pp) => void (pp.borders = v))}
                    options={[
                        { value: 'grid', label: 'Grid' },
                        { value: 'rows', label: 'Rows' },
                        { value: 'none', label: 'None' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Table borders"
                />
            </Field>
            <SwitchRow label="Striped rows" checked={p.zebra} onChange={(v) => set((pp) => void (pp.zebra = v))} disabled={disabled} />
            <Field label="Header background">
                <ColorInput value={p.headerBackground} onChange={(v) => set((pp) => void (pp.headerBackground = v ?? 'transparent'))} accent={accent} disabled={disabled} ariaLabel="Header background" />
            </Field>
            <Field label="Header text">
                <ColorInput value={p.headerColor} onChange={(v) => set((pp) => void (pp.headerColor = v ?? '#0f172a'))} accent={accent} allowNone={false} disabled={disabled} ariaLabel="Header text colour" />
            </Field>
            <Field label="Border colour">
                <ColorInput value={p.borderColor} onChange={(v) => set((pp) => void (pp.borderColor = v ?? '#cbd5e1'))} accent={accent} allowNone={false} disabled={disabled} ariaLabel="Border colour" />
            </Field>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                <Field label="Font size" hint="0 = inherit">
                    <NumberInput value={p.fontSize} onChange={(v) => set((pp) => void (pp.fontSize = v ?? 0), 'li-fs')} min={0} max={20} step={0.5} unit="pt" disabled={disabled} ariaLabel="Table font size" />
                </Field>
                <Field label="When empty">
                    <TextInput value={p.emptyText} onChange={(v) => set((pp) => void (pp.emptyText = v), 'li-empty')} disabled={disabled} ariaLabel="Empty table text" maxLength={80} />
                </Field>
            </Box>
        </>
    );
}

function TotalsSettings({ block, set, disabled, accent }: Props<'totals'>) {
    const p = block.props;
    return (
        <>
            <Field label="Rows">
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <DragList items={p.rows} idOf={keyOf} disabled={disabled} gap={0.5} onReorder={(ids) => set((pp) => reorderInPlace(pp.rows, keyOf, ids))} rowSxOf={() => rowSx}>
                        {(row, i, handle) => (
                            <>
                                {handle}
                                <Checkbox size="small" checked={row.visible} disabled={disabled} onChange={(e) => set((pp) => void (pp.rows[i].visible = e.target.checked))} sx={{ p: 0.25 }} slotProps={{ input: { 'aria-label': `Show ${row.label}` } }} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <TextInput value={row.label} onChange={(v) => set((pp) => void (pp.rows[i].label = v), `tot-${row.key}`)} disabled={disabled} ariaLabel={`${row.key} label`} maxLength={60} />
                                </Box>
                                <Tooltip title="Hide when zero" arrow>
                                    <Checkbox size="small" checked={row.hideIfZero} disabled={disabled} onChange={(e) => set((pp) => void (pp.rows[i].hideIfZero = e.target.checked))} sx={{ p: 0.25 }} slotProps={{ input: { 'aria-label': `Hide ${row.label} when zero` } }} />
                                </Tooltip>
                            </>
                        )}
                    </DragList>
                    <Typography sx={{ fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)' }}>Second tick box: hide the row when its amount is zero.</Typography>
                    {p.rows.some((row) => row.key === 'taxes') && (
                        <Typography sx={{ fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)' }}>
                            The GST rows print one Add: IGST line, or Add: CGST and Add: SGST, each combined over every GST rate.
                        </Typography>
                    )}
                </Box>
            </Field>
            <SwitchRow label="Highlight grand total" checked={p.highlightGrandTotal} onChange={(v) => set((pp) => void (pp.highlightGrandTotal = v))} disabled={disabled} />
            {p.highlightGrandTotal && (
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                    <Field label="Grand total background">
                        <ColorInput
                            value={p.grandTotalBackground ?? 'accent'}
                            onChange={(v) => set((pp) => void (v && v !== 'accent' ? (pp.grandTotalBackground = v) : delete pp.grandTotalBackground))}
                            accent={accent}
                            allowNone={false}
                            disabled={disabled}
                            ariaLabel="Grand total background"
                        />
                    </Field>
                    <Field label="Grand total text">
                        <ColorInput
                            value={p.grandTotalColor ?? '#ffffff'}
                            onChange={(v) => set((pp) => void (v && v.toLowerCase() !== '#ffffff' ? (pp.grandTotalColor = v) : delete pp.grandTotalColor))}
                            accent={accent}
                            allowNone={false}
                            disabled={disabled}
                            ariaLabel="Grand total text colour"
                        />
                    </Field>
                </Box>
            )}
            <SwitchRow label="Borders" checked={p.bordered} onChange={(v) => set((pp) => void (pp.bordered = v))} disabled={disabled} />
            <Field label="Label column width">
                <NumberInput value={p.labelWidthPct} onChange={(v) => set((pp) => void (pp.labelWidthPct = v ?? 55), 'tot-w')} min={20} max={80} unit="%" disabled={disabled} ariaLabel="Label column width" />
            </Field>
        </>
    );
}

const TERMS_SECTION_LABELS: Record<TermsSectionKey, string> = { paymentTerms: 'Payment Terms', termsAndConditions: 'Terms & Conditions', remarks: 'Remarks' };
const TERMS_NAME_OPTIONS: { value: TermsNameDisplay; label: string }[] = [
    { value: 'subheading', label: 'Line under the title' },
    { value: 'inTitle', label: 'In the title' },
    { value: 'hidden', label: 'Hidden' },
];

function TermsSettings({ block, set, disabled, accent }: Props<'terms'>) {
    const p = block.props;
    return (
        <>
            <Field label="Sections">
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <DragList items={p.sections} idOf={keyOf} disabled={disabled} gap={0.5} onReorder={(ids) => set((pp) => reorderInPlace(pp.sections, keyOf, ids))} rowSxOf={() => rowSx}>
                        {(s, i, handle) => (
                            <>
                                {handle}
                                <Checkbox size="small" checked={s.visible} disabled={disabled} onChange={(e) => set((pp) => void (pp.sections[i].visible = e.target.checked))} sx={{ p: 0.25 }} slotProps={{ input: { 'aria-label': `Show ${s.title}` } }} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <TextInput value={s.title} onChange={(v) => set((pp) => void (pp.sections[i].title = v), `terms-${s.key}`)} disabled={disabled} ariaLabel={`${s.key} title`} maxLength={80} />
                                </Box>
                            </>
                        )}
                    </DragList>
                </Box>
            </Field>
            {p.sections.some((s) => s.key !== 'remarks') && (
                <Field label="Set name" hint="Name of the Payment Terms / Terms & Conditions picked on the quotation">
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        {p.sections.map((s, i) =>
                            s.key === 'remarks' ? null : (
                                <Box key={s.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', flex: '0 0 42%', minWidth: 0, overflowWrap: 'anywhere' }}>{s.title || TERMS_SECTION_LABELS[s.key]}</Typography>
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <SelectInput
                                            value={s.nameDisplay ?? 'subheading'}
                                            onChange={(v) => set((pp) => void (v === 'subheading' ? delete pp.sections[i].nameDisplay : (pp.sections[i].nameDisplay = v)))}
                                            options={TERMS_NAME_OPTIONS}
                                            disabled={disabled}
                                            ariaLabel={`${TERMS_SECTION_LABELS[s.key]} set name`}
                                        />
                                    </Box>
                                </Box>
                            ),
                        )}
                    </Box>
                </Field>
            )}
            <SwitchRow label="Show section titles" checked={p.showTitles} onChange={(v) => set((pp) => void (pp.showTitles = v))} disabled={disabled} />
            <SectionTitleColorFields value={p} onChange={(fn) => set((pp) => fn(pp))} accent={accent} disabled={disabled} />
        </>
    );
}

type SectionTitleColors = { titleColor?: string; titleBackground?: string };

/** "Title colour" + "Title background" of a titled block (Terms, Bank details, Custom fields): accent text, no background by default. */
function SectionTitleColorFields({ value, onChange, accent, disabled }: { value: SectionTitleColors; onChange: (fn: (pp: SectionTitleColors) => void) => void; accent: string; disabled?: boolean }) {
    return (
        <>
            <Field label="Title colour">
                <ColorInput value={value.titleColor ?? 'accent'} onChange={(v) => onChange((pp) => void (pp.titleColor = v ?? 'accent'))} accent={accent} allowNone={false} disabled={disabled} ariaLabel="Title colour" />
            </Field>
            <Field label="Title background" hint="Leave empty for none">
                <ColorInput value={value.titleBackground} onChange={(v) => onChange((pp) => void (v && v !== 'transparent' ? (pp.titleBackground = v) : delete pp.titleBackground))} accent={accent} disabled={disabled} ariaLabel="Title background" />
            </Field>
        </>
    );
}

function BankDetailsSettings({ block, set, disabled, accent }: Props<'bankDetails'>) {
    const { module, context } = useBuilderEnv();
    const p = block.props;
    const company = context.company && typeof context.company === 'object' ? (context.company as Record<string, unknown>) : {};
    const count = Array.isArray(company.bankAccounts) ? company.bankAccounts.length : 0;
    return (
        <>
            <Field label="Heading" hint="Leave empty for none">
                <TextInput value={p.title} onChange={(v) => set((pp) => void (pp.title = v), 'bank-title')} disabled={disabled} ariaLabel="Heading" maxLength={80} />
            </Field>
            {p.title && <SectionTitleColorFields value={p} onChange={(fn) => set((pp) => fn(pp))} accent={accent} disabled={disabled} />}
            <Field label="Accounts">
                <Segmented
                    value={p.accounts}
                    onChange={(v) => set((pp) => void (pp.accounts = v))}
                    options={[
                        { value: 'default', label: 'Default account' },
                        { value: 'all', label: 'All active accounts' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Accounts to print"
                />
            </Field>
            <Field label="Rows" hint="Drag to reorder; a row with no value is left out">
                <DragList items={p.rows} idOf={keyOf} disabled={disabled} gap={0.5} onReorder={(ids) => set((pp) => reorderInPlace(pp.rows, keyOf, ids))} rowSxOf={() => rowSx}>
                    {(r, i, handle) => (
                        <>
                            {handle}
                            <Checkbox size="small" checked={r.visible} disabled={disabled} onChange={(e) => set((pp) => void (pp.rows[i].visible = e.target.checked))} sx={{ p: 0.25 }} slotProps={{ input: { 'aria-label': `Show ${r.label || r.key}` } }} />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <TextInput value={r.label} onChange={(v) => set((pp) => void (pp.rows[i].label = v), `bank-${r.key}`)} disabled={disabled} ariaLabel={`${r.key} label`} maxLength={80} />
                            </Box>
                        </>
                    )}
                </DragList>
            </Field>
            <Field label="Label column width">
                <NumberInput value={p.labelWidthPct} onChange={(v) => set((pp) => void (pp.labelWidthPct = v ?? 35), 'bank-w')} min={10} max={80} unit="%" disabled={disabled} ariaLabel="Label column width" />
            </Field>
            <SwitchRow label="Bold values" checked={p.valueBold} onChange={(v) => set((pp) => void (pp.valueBold = v))} disabled={disabled} />
            <SwitchRow label="Borders" checked={p.bordered} onChange={(v) => set((pp) => void (pp.bordered = v))} disabled={disabled} />
            <Field label="Label colour">
                <ColorInput value={p.labelColor} onChange={(v) => set((pp) => void (pp.labelColor = v))} accent={accent} disabled={disabled} ariaLabel="Label colour" />
            </Field>
            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>
                Prints the bank accounts of {ISSUER_TEXT[module]}, kept in Admin › Company Details › Edit company ({count} active in this preview).
            </Typography>
        </>
    );
}

const CODE_DEFAULT_SIZE: Record<(typeof CODE_KINDS)[number], number> = { qr: 24, code128: 50 };
const CODE_KIND_OPTIONS = CODE_KINDS.map((kind) => ({ value: kind, label: kind === 'qr' ? 'QR code' : 'Barcode', title: CODE_KIND_LABELS[kind] }));

function CodeSettings({ block, set, disabled, fields, accent }: Props<'code'>) {
    const { context, factory } = useBuilderEnv();
    const p = block.props;
    const qr = p.kind === 'qr';
    const preview = codeText(p.value, context);
    return (
        <>
            <Field label="Type">
                <Segmented
                    value={p.kind}
                    onChange={(v) =>
                        set((pp) => {
                            // A size left on the other type's default takes this type's default.
                            if (pp.sizeMm === CODE_DEFAULT_SIZE[pp.kind]) pp.sizeMm = CODE_DEFAULT_SIZE[v];
                            pp.kind = v;
                        })
                    }
                    options={CODE_KIND_OPTIONS}
                    disabled={disabled}
                    ariaLabel="Code type"
                />
            </Field>
            <Field
                label="Holds"
                hint={`Text with fields in braces, such as {${factory.recordFields?.number.path ?? 'quotation.code'}}. Fields go in as data: numbers without commas or currency, dates as YYYY-MM-DD. In a link (https://…, upi://…), spaces and symbols in them are encoded (a space becomes %20).${qr ? '' : ' A barcode takes plain letters, digits and symbols only.'}`}
            >
                <TextInput value={p.value} onChange={(v) => set((pp) => void (pp.value = v), 'code-value')} disabled={disabled} ariaLabel="What the code holds" maxLength={500} multiline />
                <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <FieldPickerButton fields={fields.filter((f) => f.type !== 'image')} variant="compact" disabled={disabled} onPick={(f) => set((pp) => void (pp.value = `${pp.value}{${f.path}}`))} />
                </Box>
            </Field>
            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                {preview ? `In this preview it holds: ${preview}` : 'Holds nothing in this preview: it prints nothing.'}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: qr ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
                <Field label={qr ? 'Size' : 'Width'}>
                    <NumberInput value={p.sizeMm} onChange={(v) => set((pp) => void (pp.sizeMm = v ?? CODE_DEFAULT_SIZE[pp.kind]), 'code-size')} min={8} max={150} unit="mm" disabled={disabled} ariaLabel={qr ? 'QR code size' : 'Barcode width'} />
                </Field>
                {!qr && (
                    <Field label="Height">
                        <NumberInput value={p.heightMm} onChange={(v) => set((pp) => void (pp.heightMm = v ?? 12), 'code-height')} min={5} max={60} unit="mm" disabled={disabled} ariaLabel="Barcode height" />
                    </Field>
                )}
            </Box>
            <Field label="Colour" hint="Keep it dark: scanners need contrast with the white around the code">
                <ColorInput value={p.color} onChange={(v) => v && set((pp) => void (pp.color = v))} accent={accent} allowNone={false} disabled={disabled} ariaLabel="Code colour" />
            </Field>
            <SwitchRow label="Print the text under it" checked={p.showText} onChange={(v) => set((pp) => void (pp.showText = v))} disabled={disabled} />
            <Field label="Alignment">
                <Segmented
                    value={p.align}
                    onChange={(v) => set((pp) => void (pp.align = v))}
                    options={[
                        { value: 'left', label: 'Left' },
                        { value: 'center', label: 'Center' },
                        { value: 'right', label: 'Right' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Code alignment"
                />
            </Field>
        </>
    );
}

function SignatureSettings({ block, set, disabled }: Props<'signature'>) {
    const { module, registry, notify } = useBuilderEnv();
    const p = block.props;
    const owner = registry.ownerLabel; // "Sales person" / "Contract manager"
    const record = recordNoun(module);
    return (
        <>
            <Field label="Signature">
                <Segmented
                    value={p.source ?? 'upload'}
                    onChange={(v) =>
                        set((pp) => {
                            if (v === 'salesPerson') {
                                pp.source = v;
                                delete pp.assetKey;
                            } else delete pp.source;
                        })
                    }
                    options={[
                        { value: 'upload', label: 'An image', title: 'An image uploaded here' },
                        { value: 'salesPerson', label: `${owner}’s`, title: `The ${owner.toLowerCase()}’s signature from their My Profile` },
                    ]}
                    disabled={disabled}
                    ariaLabel="Signature source"
                />
            </Field>
            {p.source === 'salesPerson' ? (
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>
                    Each {record} prints the signature its {owner.toLowerCase()} uploaded under My Profile › Signature for PDFs, or blank space when they have none.
                </Typography>
            ) : (
                <Field label="Signature / stamp image">
                    <ImageUploadField value={p.assetKey} onChange={(key) => set((pp) => void (pp.assetKey = key))} onError={(m) => notify(m, 'error')} disabled={disabled} emptyLabel="Blank space" />
                </Field>
            )}
            <Field label="Height">
                <NumberInput value={p.heightMm} onChange={(v) => set((pp) => void (pp.heightMm = v ?? 18), 'sig-h')} min={5} max={80} unit="mm" disabled={disabled} ariaLabel="Signature height" />
            </Field>
            <Field label="Caption">
                <TextInput value={p.caption} onChange={(v) => set((pp) => void (pp.caption = v), 'sig-cap')} disabled={disabled} ariaLabel="Signature caption" maxLength={120} />
            </Field>
            <SwitchRow label="Line above caption" checked={p.lineAbove} onChange={(v) => set((pp) => void (pp.lineAbove = v))} disabled={disabled} />
            <Field label="Alignment">
                <Segmented
                    value={p.align}
                    onChange={(v) => set((pp) => void (pp.align = v))}
                    options={[
                        { value: 'left', label: 'Left' },
                        { value: 'center', label: 'Center' },
                        { value: 'right', label: 'Right' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Signature alignment"
                />
            </Field>
        </>
    );
}

/** Blocks whose content can be empty for a record (offer "hide when empty"). */
const CAN_BE_EMPTY: BlockType[] = ['title', 'text', 'image', 'field', 'detailsList', 'address', 'amountInWords', 'terms', 'customFields', 'bankDetails', 'lineItems', 'totals', 'table', 'columns'];

export function BlockSettings({ block }: { block: Block }) {
    const { edit } = useBuilder();
    const { module, registry, readOnly, context, notify } = useBuilderEnv();
    const { doc } = useBuilder();
    const disabled = readOnly;
    const accent = doc.theme.accentColor;
    const id = block.id;

    const set = (recipe: (props: never) => void, coalesceKey?: string) =>
        edit(
            (d) => {
                const at = findBlock(d, id);
                if (at) (recipe as (props: unknown) => void)(at.block.props);
            },
            coalesceKey ? { coalesceKey: `${id}:${coalesceKey}` } : undefined,
        );
    const common = { set: set as never, disabled, fields: registry.fields, accent };

    let content: React.ReactNode = null;
    switch (block.type) {
        case 'title':
            content = (
                <>
                    <Field label="Size">
                        <SelectInput
                            value={block.props.level}
                            onChange={(v) => set(((pp: BlockOf<'title'>['props']) => void (pp.level = v)) as never)}
                            options={[
                                { value: 1, label: 'Large (20 pt)' },
                                { value: 2, label: 'Medium (15 pt)' },
                                { value: 3, label: 'Small (12 pt)' },
                            ]}
                            disabled={disabled}
                            ariaLabel="Title size"
                        />
                    </Field>
                    <SwitchRow
                        label="PDF bookmark"
                        hint="Listed in the bookmarks sidebar of PDF viewers, nested by size (Large above Medium above Small). Only titles in the body."
                        checked={block.props.bookmark === true}
                        onChange={(on) => set(((pp: BlockOf<'title'>['props']) => void (on ? (pp.bookmark = true) : delete pp.bookmark)) as never)}
                        disabled={disabled}
                    />
                    <TextLike block={block} />
                </>
            );
            break;
        case 'text':
            content = <TextLike block={block} />;
            break;
        case 'image':
            content = <ImageSettings block={block} {...common} />;
            break;
        case 'divider':
            content = <DividerSettings block={block} {...common} />;
            break;
        case 'spacer':
            content = (
                <Field label="Height">
                    <NumberInput value={block.props.heightMm} onChange={(v) => set(((pp: BlockOf<'spacer'>['props']) => void (pp.heightMm = v ?? 6)) as never, 'spacer')} min={1} max={200} unit="mm" disabled={disabled} ariaLabel="Spacer height" />
                </Field>
            );
            break;
        case 'pageBreak':
            content = <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>Everything after this block starts on a new page.</Typography>;
            break;
        case 'field':
            content = <FieldSettings block={block} {...common} />;
            break;
        case 'detailsList':
            content = <DetailsListSettings block={block} {...common} />;
            break;
        case 'address':
            content = <AddressSettings block={block} {...common} />;
            break;
        case 'lineItems':
            content = <LineItemsSettings block={block} {...common} />;
            break;
        case 'totals':
            content = <TotalsSettings block={block} {...common} />;
            break;
        case 'amountInWords':
            content = (
                <>
                    <Field label="Label">
                        <TextInput value={block.props.label} onChange={(v) => set(((pp: BlockOf<'amountInWords'>['props']) => void (pp.label = v)) as never, 'aiw')} disabled={disabled} ariaLabel="Label" maxLength={80} />
                    </Field>
                    <SwitchRow label="Show label" checked={block.props.showLabel} onChange={(v) => set(((pp: BlockOf<'amountInWords'>['props']) => void (pp.showLabel = v)) as never)} disabled={disabled} />
                </>
            );
            break;
        case 'terms':
            content = <TermsSettings block={block} {...common} />;
            break;
        case 'customFields':
            content = (
                <>
                    <Field label="Heading" hint="Leave empty for none">
                        <TextInput value={block.props.title} onChange={(v) => set(((pp: BlockOf<'customFields'>['props']) => void (pp.title = v)) as never, 'cf')} disabled={disabled} ariaLabel="Heading" maxLength={80} />
                    </Field>
                    {block.props.title && (
                        <SectionTitleColorFields value={block.props} onChange={(fn) => set(((pp: BlockOf<'customFields'>['props']) => fn(pp)) as never)} accent={accent} disabled={disabled} />
                    )}
                    <Field label="Label column width">
                        <NumberInput value={block.props.labelWidthPct} onChange={(v) => set(((pp: BlockOf<'customFields'>['props']) => void (pp.labelWidthPct = v ?? 35)) as never, 'cf-w')} min={10} max={80} unit="%" disabled={disabled} ariaLabel="Label column width" />
                    </Field>
                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>Lists every custom {recordNoun(module)} field that has a value ({Array.isArray(context.customList) ? context.customList.length : 0} in this preview).</Typography>
                </>
            );
            break;
        case 'bankDetails':
            content = <BankDetailsSettings block={block} {...common} />;
            break;
        case 'pageNumber':
            content = (
                <Field label="Format" hint="{page} = this page, {total} = page count">
                    <TextInput value={block.props.format} onChange={(v) => set(((pp: BlockOf<'pageNumber'>['props']) => void (pp.format = v)) as never, 'pn')} disabled={disabled} ariaLabel="Page number format" maxLength={60} />
                </Field>
            );
            break;
        case 'signature':
            content = <SignatureSettings block={block} {...common} />;
            break;
        case 'code':
            content = <CodeSettings block={block} {...common} />;
            break;
        case 'table':
            content = <TableSettings block={block} set={set as never} disabled={disabled} accent={accent} />;
            break;
        case 'columns':
            content = (
                <>
                    <ColumnsLayoutFields ownerId={id} columns={block.props.columns} />
                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Drag blocks into its columns, another Columns block included ({COLUMNS_LIMITS.depth} levels deep at most). Click a column to give it its own background, border and spacing.
                    </Typography>
                </>
            );
            break;
    }

    return (
        <PanelSection title={`${BLOCK_LABELS[block.type]} settings`} defaultExpanded>
            {content}
            {CAN_BE_EMPTY.includes(block.type) && (
                <SwitchRow
                    label="Hide when empty"
                    hint={block.type === 'columns' ? 'Leave it out of the PDF when no block inside it prints for the record' : 'Leave it out of the PDF when the record has no value'}
                    checked={Boolean(block.hideIfEmpty)}
                    onChange={(v) =>
                        edit((d) => {
                            const at = findBlock(d, id);
                            if (at) at.block.hideIfEmpty = v || undefined;
                        })
                    }
                    disabled={disabled}
                />
            )}
            {canTurnIntoTable(block) && !disabled && (
                <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}>
                    <Button
                        size="small"
                        startIcon={<TableChartOutlinedIcon />}
                        onClick={() => {
                            const label = BLOCK_LABELS[block.type];
                            // Same id: the new table stays selected and its settings open here; undo brings the block back.
                            const table = blockToTable(block);
                            edit((d) => {
                                const at = findBlock(d, id);
                                if (at?.block.type === block.type) at.column.blocks[at.blockIndex] = table;
                            });
                            notify(`${label} turned into a table. Undo brings the ${label} back.`, 'success');
                        }}
                        sx={{ ...secondaryButtonSx, minHeight: 32, fontSize: '0.78rem' }}
                    >
                        Turn into table
                    </Button>
                    <Typography sx={{ fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)' }}>
                        Prints the same as a Table, so you can change every row, column and colour.
                    </Typography>
                </Box>
            )}
        </PanelSection>
    );
}
