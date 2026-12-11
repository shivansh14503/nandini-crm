'use client';

import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { TABLE_ZONES, type TableCellPlace, type TableRow, type TableRowHide, type TableRowRepeat, type TableZone } from '@/lib/pdf-document';
import { tableCellActions, TABLE_ZONE_LABELS } from '../canvas/tableActions';
import type { TableProps } from '../canvas/tableDom';
import { useBuilderEnv } from '../state/builderState';
import { useTableEdit } from '../state/useTableEdit';
import { Field, NumberInput, Segmented, SelectInput, SwitchRow, TextInput } from './controls';
import { ShowRuleField } from './ShowRuleField';
import { applyTableStyle, headingSx, hintSx, smallButtonSx, TableActionButtons, TableStyleFields, twoColumnsSx, type SetTableProps } from './tablePanelParts';

/**
 * The selected cell's row and column (CRM-373). A row: its part of the table (heading, body, footer), whether it repeats
 * for each entry of a list (which list, only entries with a value, sort, most rows, text when empty) and its look.
 * A column: its width and look.
 */

interface ScopeProps {
    blockId: string;
    props: TableProps;
    cellId: string;
    place: TableCellPlace;
    set: SetTableProps;
    disabled: boolean;
    accent: string;
}

const findRow = (props: TableProps, rowId: string): TableRow | undefined => TABLE_ZONES.flatMap((zone) => props[zone]).find((row) => row.id === rowId);
const captionOf = (zone: TableZone, index: number) => `${TABLE_ZONE_LABELS[zone]} row ${index + 1}`;
const ZONE_TITLES: Record<TableZone, string> = { head: 'Move to the heading', body: 'Move to the body', foot: 'Move to the footer' };

export function TableRowSettings({ blockId, props: p, cellId, place, set, disabled, accent }: ScopeProps) {
    const { registry } = useBuilderEnv();
    const tableEdit = useTableEdit();
    const row = p[place.zone][place.row];
    if (!row) return null;
    const repeat = row.repeat;
    const otherIndex = p.body.findIndex((r) => r.repeat && r.id !== row.id);
    const list = repeat ? registry.lists.find((l) => l.key === repeat.list) : undefined;
    const fields = (list?.fields ?? []).filter((f) => f.key !== 'rowNo');
    const fieldOptions = (value: string | undefined) => [
        ...(value && !fields.some((f) => f.key === value) ? [{ value, label: `Unknown field (${value})` }] : []),
        ...fields.map((f) => ({ value: f.key, label: f.label })),
    ];

    const setRepeat = (next: TableRowRepeat | null, coalesceKey?: string) =>
        tableEdit(blockId, { kind: 'repeat', zone: place.zone, row: place.row, repeat: next }, coalesceKey ? { coalesceKey: `${blockId}:${row.id}:${coalesceKey}` } : undefined);
    const moveTo = (toZone: TableZone) => {
        if (toZone === place.zone) return;
        // Into the heading: under its rows; into the footer: above its rows; into the body: next to the part it comes from.
        const to = toZone === 'head' ? p.head.length : toZone === 'foot' ? 0 : place.zone === 'head' ? 0 : p.body.length;
        tableEdit(blockId, { kind: 'moveRow', zone: place.zone, row: place.row, toZone, to });
    };
    const repeatHint =
        place.zone !== 'body'
            ? 'Only a body row can repeat.'
            : otherIndex >= 0
              ? `${captionOf('body', otherIndex)} repeats already: a table repeats one row.`
              : 'Prints this row once for every line item, GST rate, bank account or custom field.';

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{captionOf(place.zone, place.row)}</Typography>
            {!disabled && <TableActionButtons actions={tableCellActions(p, cellId)} group="row" label="Row" onRun={(a) => tableEdit(blockId, a.edit)} />}
            <Field label="Part of the table" hint="Heading rows print bold and can repeat on every page; footer rows print once, at the end.">
                <Segmented<TableZone>
                    value={place.zone}
                    onChange={moveTo}
                    options={TABLE_ZONES.map((zone) => ({ value: zone, label: TABLE_ZONE_LABELS[zone], title: ZONE_TITLES[zone] }))}
                    disabled={disabled}
                    ariaLabel="Part of the table this row is in"
                />
            </Field>

            <Typography sx={headingSx}>Repeat</Typography>
            <SwitchRow
                label="Repeat for each entry of a list"
                hint={repeatHint}
                checked={Boolean(repeat)}
                onChange={(on) => setRepeat(on ? { list: registry.lists[0]?.key ?? 'lineItems' } : null)}
                disabled={disabled || (!repeat && (place.zone !== 'body' || otherIndex >= 0))}
            />
            {repeat && (
                <>
                    <Field label="List">
                        <SelectInput
                            value={repeat.list}
                            options={[
                                ...(list ? [] : [{ value: repeat.list, label: `Unknown list (${repeat.list})` }]),
                                ...registry.lists.map((l) => ({ value: l.key, label: l.label })),
                            ]}
                            // Another list has other fields: its sort and pick fields start again.
                            onChange={(v) => v !== repeat.list && setRepeat({ list: v, limit: repeat.limit, emptyText: repeat.emptyText })}
                            disabled={disabled}
                            ariaLabel="List this row repeats over"
                        />
                    </Field>
                    <Field label="Only entries with" hint="Leaves out the entries where this field is blank or zero">
                        <SelectInput
                            value={repeat.onlyWith ?? ''}
                            options={[{ value: '', label: 'Every entry' }, ...fieldOptions(repeat.onlyWith)]}
                            onChange={(v) => setRepeat({ ...repeat, onlyWith: v || undefined })}
                            disabled={disabled}
                            ariaLabel="Print only the entries with a value in"
                        />
                    </Field>
                    <Box sx={twoColumnsSx}>
                        <Field label="Sort by">
                            <SelectInput
                                value={repeat.sortBy ?? ''}
                                options={[{ value: '', label: 'As listed' }, ...fieldOptions(repeat.sortBy)]}
                                onChange={(v) => setRepeat({ ...repeat, sortBy: v || undefined, sortDir: v ? repeat.sortDir : undefined })}
                                disabled={disabled}
                                ariaLabel="Sort the entries by"
                            />
                        </Field>
                        {repeat.sortBy && (
                            <Field label="Order">
                                <Segmented<'asc' | 'desc'>
                                    value={repeat.sortDir ?? 'asc'}
                                    onChange={(v) => setRepeat({ ...repeat, sortDir: v === 'asc' ? undefined : v })}
                                    options={[
                                        { value: 'asc', label: 'A → Z', title: 'Lowest or A first' },
                                        { value: 'desc', label: 'Z → A', title: 'Highest or Z first' },
                                    ]}
                                    disabled={disabled}
                                    ariaLabel="Sort order"
                                />
                            </Field>
                        )}
                        <Field label="Most rows" hint="Empty = every entry">
                            <NumberInput
                                value={repeat.limit}
                                onChange={(v) => setRepeat({ ...repeat, limit: v }, 'limit')}
                                min={1}
                                max={500}
                                optional
                                disabled={disabled}
                                ariaLabel="Most rows printed"
                            />
                        </Field>
                    </Box>
                    <Field label="When the list is empty, print" hint="Empty = no row">
                        <TextInput
                            value={repeat.emptyText ?? ''}
                            onChange={(v) => setRepeat({ ...repeat, emptyText: v || undefined }, 'empty')}
                            disabled={disabled}
                            placeholder="e.g. No items"
                            ariaLabel="Text printed when the list is empty"
                            maxLength={120}
                        />
                    </Field>
                </>
            )}

            {!repeat && (
                <Field label="Hide this row" hint="In the PDF, when every record field and sum in it prints nothing (texts don't count)">
                    <SelectInput<TableRowHide | 'never'>
                        value={row.hideWhen ?? 'never'}
                        options={[
                            { value: 'never', label: 'Never' },
                            { value: 'empty', label: 'When its fields are empty' },
                            { value: 'zero', label: 'When its fields are empty or zero' },
                        ]}
                        onChange={(v) =>
                            set((pp) => {
                                const target = findRow(pp, row.id);
                                if (!target) return;
                                if (v === 'never') delete target.hideWhen;
                                else target.hideWhen = v;
                            })
                        }
                        disabled={disabled}
                        ariaLabel="When to leave this row out"
                    />
                </Field>
            )}

            <Field label="Show / hide rule">
                <ShowRuleField
                    what="row"
                    rule={row.showWhen}
                    disabled={disabled}
                    onChange={(next) =>
                        set((pp) => {
                            const target = findRow(pp, row.id);
                            if (!target) return;
                            if (next) target.showWhen = next;
                            else delete target.showWhen;
                        })
                    }
                />
            </Field>

            <Typography sx={headingSx}>Row look</Typography>
            <TableStyleFields
                style={row.style ?? {}}
                onChange={(recipe, key) =>
                    set(
                        (pp) => {
                            const target = findRow(pp, row.id);
                            if (target) applyTableStyle(target, recipe);
                        },
                        key ? `row-${row.id}-${key}` : undefined
                    )
                }
                inherit="As its columns"
                name="Row"
                accent={accent}
                disabled={disabled}
            />
        </Box>
    );
}

export function TableColumnSettings({ blockId, props: p, cellId, place, set, disabled, accent }: ScopeProps) {
    const tableEdit = useTableEdit();
    const column = p.columns[place.col];
    if (!column) return null;
    const setColumn = (recipe: (c: TableProps['columns'][number]) => void, coalesceKey?: string) =>
        set(
            (pp) => {
                const target = pp.columns.find((c) => c.id === column.id);
                if (target) recipe(target);
            },
            coalesceKey ? `column-${column.id}-${coalesceKey}` : undefined
        );
    const anyWidth = p.columns.some((c) => c.widthPct !== undefined);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                Column {place.col + 1} of {p.columns.length}
            </Typography>
            {!disabled && <TableActionButtons actions={tableCellActions(p, cellId)} group="column" label="Column" onRun={(a) => tableEdit(blockId, a.edit)} />}
            <Field label="Width" hint="Percent of the table. Empty = shares the width the other columns leave.">
                <NumberInput
                    value={column.widthPct}
                    onChange={(v) =>
                        setColumn((c) => {
                            if (v === undefined) delete c.widthPct;
                            else c.widthPct = v;
                        }, 'width')
                    }
                    min={2}
                    max={95}
                    step={0.5}
                    unit="%"
                    optional
                    disabled={disabled}
                    ariaLabel="Column width"
                />
            </Field>
            {anyWidth && !disabled && (
                <Button size="small" onClick={() => set((pp) => pp.columns.forEach((c) => delete c.widthPct))} sx={{ ...smallButtonSx, alignSelf: 'flex-start' }}>
                    Share widths evenly
                </Button>
            )}
            <Typography sx={hintSx}>Drag the lines between columns on the page to resize them, or the grip above a column to move it.</Typography>

            <Field label="Show / hide rule" hint="A cell merged across columns shrinks to the columns that print.">
                <ShowRuleField
                    what="column"
                    rule={column.showWhen}
                    disabled={disabled}
                    onChange={(next) =>
                        setColumn((c) => {
                            if (next) c.showWhen = next;
                            else delete c.showWhen;
                        })
                    }
                />
            </Field>

            <Typography sx={headingSx}>Column look</Typography>
            <TableStyleFields
                style={column.style ?? {}}
                onChange={(recipe, key) => setColumn((c) => applyTableStyle(c, recipe), key)}
                inherit="As the table"
                name="Column"
                accent={accent}
                disabled={disabled}
            />
        </Box>
    );
}
