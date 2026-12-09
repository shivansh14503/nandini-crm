'use client';

import React from 'react';
import { Box, Button, ButtonBase, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { applyTableStylePreset, TABLE_STYLE_PRESETS, tableStylePresetOf, TABLE_ZONES, type TableLook, type TableZone } from '@/lib/pdf-document';
import { TABLE_ZONE_LABELS } from '../canvas/tableActions';
import type { TableProps } from '../canvas/tableDom';
import { useTableEdit } from '../state/useTableEdit';
import { ColorInput, Field, NumberInput, Segmented, SwitchRow } from './controls';
import { headingSx, smallButtonSx, twoColumnsSx, type SetTableProps } from './tablePanelParts';

/**
 * The whole table's look and shape (CRM-373): a ready-made style, its lines and colours, text size, padding, the heading
 * repeated on every page, and rows / columns to add.
 */

type Borders = TableProps['borders'];

/** A tiny drawing of a table in a style: a heading row, three rows and a footer, as the PDF draws them. */
function LookPreview({ look, accent }: { look: TableLook; accent: string }) {
    const paint = (value: string | undefined) => (value === 'accent' ? accent : value && value !== 'transparent' ? value : undefined);
    const line = `1px solid ${paint(look.borderColor) ?? 'var(--crm-slate-300)'}`;
    const lines = (zone: TableZone, last: boolean): React.CSSProperties =>
        look.borders === 'grid'
            ? { border: line }
            : look.borders === 'rows'
              ? { borderBottom: line }
              : look.borders === 'outer' && zone === 'head' && last
                ? { borderBottom: line }
                : {};
    const rows: { zone: TableZone; zebra: boolean }[] = [
        { zone: 'head', zebra: false },
        { zone: 'body', zebra: false },
        { zone: 'body', zebra: look.zebra },
        { zone: 'body', zebra: false },
        { zone: 'foot', zebra: false },
    ];
    return (
        // `light`: a printed page keeps its light colours in dark mode, as on the canvas.
        <Box className="light" sx={{ p: 0.75, borderRadius: '4px', backgroundColor: 'var(--mui-palette-background-paper)' }}>
            <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', ...(look.borders === 'outer' ? { border: line } : {}) }}>
                <tbody>
                    {rows.map((row, r) => {
                        const background =
                            row.zone === 'head' ? paint(look.headBackground) : row.zone === 'foot' ? paint(look.footBackground) : row.zebra ? 'var(--crm-slate-100)' : undefined;
                        const text = row.zone === 'head' ? (paint(look.headColor) ?? 'var(--crm-slate-700)') : 'var(--crm-slate-400)';
                        return (
                            <tr key={r}>
                                {[0, 1, 2].map((c) => (
                                    <td key={c} style={{ padding: '2px', height: 9, background, ...lines(row.zone, r === 0) }}>
                                        <Box
                                            sx={{
                                                height: 3,
                                                width: c === 0 ? '80%' : '55%',
                                                ml: c === 0 ? 0 : 'auto',
                                                borderRadius: 1,
                                                backgroundColor: text,
                                                opacity: row.zone === 'head' || row.zone === 'foot' ? 1 : 0.7,
                                            }}
                                        />
                                    </td>
                                ))}
                            </tr>
                        );
                    })}
                </tbody>
            </Box>
        </Box>
    );
}

export function TableLookSettings({ blockId, props: p, set, disabled, accent }: { blockId: string; props: TableProps; set: SetTableProps; disabled: boolean; accent: string }) {
    const tableEdit = useTableEdit();
    const current = tableStylePresetOf(p);
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Typography sx={headingSx}>Style</Typography>
            <Box role="radiogroup" aria-label="Table style" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 0.75 }}>
                {TABLE_STYLE_PRESETS.map((preset) => {
                    const selected = current?.key === preset.key;
                    return (
                        <ButtonBase
                            key={preset.key}
                            role="radio"
                            aria-checked={selected}
                            disabled={disabled}
                            onClick={() => set((pp) => applyTableStylePreset(pp, preset))}
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'stretch',
                                gap: 0.5,
                                p: 0.75,
                                borderRadius: '8px',
                                border: '1px solid',
                                borderColor: selected ? 'var(--mui-palette-primary-main)' : 'var(--mui-palette-border-main)',
                                backgroundColor: selected ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-subtle)',
                                boxShadow: selected ? '0 0 0 2px rgb(var(--crm-accent-rgb) / 0.18)' : 'none',
                                transition: 'all 0.15s ease',
                                '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                                '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                            }}
                        >
                            <LookPreview look={preset.look} accent={accent} />
                            <Typography
                                sx={{
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    textAlign: 'center',
                                    color: selected ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-secondary)',
                                }}
                            >
                                {preset.label}
                            </Typography>
                        </ButtonBase>
                    );
                })}
            </Box>
            {!current && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>Your own style: pick one above to start again from it.</Typography>}

            <Field label="Borders">
                <Segmented<Borders>
                    value={p.borders}
                    onChange={(v) => set((pp) => void (pp.borders = v))}
                    options={[
                        { value: 'grid', label: 'Grid', title: 'Lines around every cell' },
                        { value: 'rows', label: 'Rows', title: 'A line under every row' },
                        { value: 'outer', label: 'Outline', title: 'A line around the table and under the heading' },
                        { value: 'none', label: 'None', title: 'No lines' },
                    ]}
                    disabled={disabled}
                    ariaLabel="Table borders"
                />
            </Field>
            <Box sx={twoColumnsSx}>
                <Field label="Border colour">
                    <ColorInput
                        value={p.borderColor}
                        onChange={(v) => set((pp) => void (pp.borderColor = v ?? '#cbd5e1'))}
                        accent={accent}
                        allowNone={false}
                        disabled={disabled}
                        ariaLabel="Border colour"
                    />
                </Field>
                <Field label="Heading background">
                    <ColorInput
                        value={p.headBackground}
                        onChange={(v) => set((pp) => void (pp.headBackground = v))}
                        accent={accent}
                        disabled={disabled}
                        ariaLabel="Heading background"
                    />
                </Field>
                <Field label="Heading text">
                    <ColorInput value={p.headColor} onChange={(v) => set((pp) => void (pp.headColor = v))} accent={accent} disabled={disabled} ariaLabel="Heading text colour" />
                </Field>
                <Field label="Footer background">
                    <ColorInput
                        value={p.footBackground}
                        onChange={(v) => set((pp) => void (pp.footBackground = v))}
                        accent={accent}
                        disabled={disabled}
                        ariaLabel="Footer background"
                    />
                </Field>
                <Field label="Font size" hint="0 = as the page">
                    <NumberInput
                        value={p.fontSize}
                        onChange={(v) => set((pp) => void (pp.fontSize = v ?? 0), 'table-font')}
                        min={0}
                        max={20}
                        step={0.5}
                        unit="pt"
                        disabled={disabled}
                        ariaLabel="Table font size"
                    />
                </Field>
                <Field label="Cell padding">
                    <NumberInput
                        value={p.cellPadding}
                        onChange={(v) => set((pp) => void (pp.cellPadding = v ?? 0), 'table-padding')}
                        min={0}
                        max={5}
                        step={0.5}
                        unit="mm"
                        disabled={disabled}
                        ariaLabel="Cell padding"
                    />
                </Field>
            </Box>
            <SwitchRow label="Striped rows" hint="Tints every other row of a list" checked={p.zebra} onChange={(v) => set((pp) => void (pp.zebra = v))} disabled={disabled} />
            <SwitchRow
                label="Repeat heading on every page"
                hint="When the table runs onto another page"
                checked={p.repeatHead}
                onChange={(v) => set((pp) => void (pp.repeatHead = v))}
                disabled={disabled}
            />

            {!disabled && (
                <>
                    <Typography sx={headingSx}>Add</Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                        {TABLE_ZONES.map((zone) => (
                            <Button
                                key={zone}
                                size="small"
                                startIcon={<AddRoundedIcon />}
                                onClick={() => tableEdit(blockId, { kind: 'insertRow', zone, at: p[zone].length })}
                                sx={smallButtonSx}
                            >
                                {TABLE_ZONE_LABELS[zone]} row
                            </Button>
                        ))}
                        <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => tableEdit(blockId, { kind: 'insertColumn', at: p.columns.length })} sx={smallButtonSx}>
                            Column
                        </Button>
                    </Box>
                </>
            )}
        </Box>
    );
}
