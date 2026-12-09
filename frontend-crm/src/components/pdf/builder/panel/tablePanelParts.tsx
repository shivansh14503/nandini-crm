'use client';

import React from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import FormatItalicRoundedIcon from '@mui/icons-material/FormatItalicRounded';
import type { TableCellStyle } from '@/lib/pdf-document';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { TableActionGroup, TableCellAction } from '../canvas/tableActions';
import type { TableProps } from '../canvas/tableDom';
import { ColorInput, Field, NumberInput, SelectInput } from './controls';
import { toggleSx } from './partControls';

/** Pieces shared by the Table settings' cell, row, column and table views (CRM-372, CRM-373). */

/** Changes the table's props in place; edits with the same `coalesceKey` in a row make one undo step. */
export type SetTableProps = (recipe: (props: TableProps) => void, coalesceKey?: string) => void;

export const hintSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' } as const;
export const headingSx = { fontSize: '0.72rem', fontWeight: 700, letterSpacing: 0.3, textTransform: 'uppercase', color: 'var(--mui-palette-text-secondary)' } as const;
export const smallButtonSx = { ...secondaryButtonSx, minHeight: 32, px: 1, fontSize: '0.74rem' } as const;
export const twoColumnsSx = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 0.75 } as const;
const dangerHoverSx = {
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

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

/** The toolbar's actions of one group (row, column or merge) as buttons: the twins of the page toolbar for touch and keyboard. */
export function TableActionButtons({
    actions,
    group,
    label,
    onRun,
}: {
    actions: TableCellAction[];
    group: TableActionGroup;
    label: string;
    onRun: (action: TableCellAction) => void;
}) {
    const shown = actions.filter((a) => a.group === group);
    if (!shown.length) return null;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
            <Typography sx={{ ...hintSx, width: 52, flexShrink: 0 }}>{label}</Typography>
            {shown.map((a) => (
                <Button key={a.id} size="small" title={a.label} onClick={() => onRun(a)} sx={{ ...smallButtonSx, ...(a.danger ? dangerHoverSx : {}) }}>
                    {ACTION_LABELS[a.id] ?? a.label}
                </Button>
            ))}
        </Box>
    );
}

/** Applies a look change to a cell, row or column, leaving out what is back to its default (and the style when empty). */
export function applyTableStyle(target: { style?: TableCellStyle }, recipe: (style: TableCellStyle) => void): void {
    const style = { ...target.style };
    recipe(style);
    const kept = Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined)) as TableCellStyle;
    if (Object.keys(kept).length) target.style = kept;
    else delete target.style;
}

/**
 * Look of a cell, a row or a column: alignment, background, text colour, weight, size and italic. A cell's own look
 * wins over its row's, which wins over its column's; `inherit` names where an unset value comes from.
 */
export function TableStyleFields({
    style,
    onChange,
    inherit,
    name,
    accent,
    disabled,
}: {
    style: TableCellStyle;
    onChange: (recipe: (style: TableCellStyle) => void, coalesceKey?: string) => void;
    inherit: string;
    /** "Cell", "Row" or "Column", for screen readers. */
    name: string;
    accent: string;
    disabled: boolean;
}) {
    return (
        <Box sx={twoColumnsSx}>
            <Field label="Align">
                <SelectInput
                    value={style.align ?? 'default'}
                    onChange={(v) => onChange((s) => void (s.align = v === 'default' ? undefined : v))}
                    options={[
                        { value: 'default', label: inherit },
                        { value: 'left', label: 'Left' },
                        { value: 'center', label: 'Centre' },
                        { value: 'right', label: 'Right' },
                    ]}
                    disabled={disabled}
                    ariaLabel={`${name} alignment`}
                />
            </Field>
            <Field label="Vertical">
                <SelectInput
                    value={style.valign ?? 'default'}
                    onChange={(v) => onChange((s) => void (s.valign = v === 'default' ? undefined : v))}
                    options={[
                        { value: 'default', label: inherit },
                        { value: 'top', label: 'Top' },
                        { value: 'middle', label: 'Middle' },
                        { value: 'bottom', label: 'Bottom' },
                    ]}
                    disabled={disabled}
                    ariaLabel={`${name} vertical alignment`}
                />
            </Field>
            <Field label="Background">
                <ColorInput
                    value={style.background}
                    onChange={(v) => onChange((s) => void (s.background = v))}
                    accent={accent}
                    disabled={disabled}
                    ariaLabel={`${name} background`}
                />
            </Field>
            <Field label="Text colour">
                <ColorInput value={style.color} onChange={(v) => onChange((s) => void (s.color = v))} accent={accent} disabled={disabled} ariaLabel={`${name} text colour`} />
            </Field>
            <Field label="Weight">
                <SelectInput
                    value={style.bold === undefined ? 'default' : style.bold ? 'bold' : 'regular'}
                    onChange={(v) => onChange((s) => void (s.bold = v === 'default' ? undefined : v === 'bold'))}
                    options={[
                        { value: 'default', label: inherit },
                        { value: 'bold', label: 'Bold' },
                        { value: 'regular', label: 'Regular' },
                    ]}
                    disabled={disabled}
                    ariaLabel={`${name} text weight`}
                />
            </Field>
            <Field label="Size">
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <NumberInput
                        value={style.sizePct}
                        onChange={(v) => onChange((s) => void (s.sizePct = v), 'size')}
                        min={50}
                        max={200}
                        step={5}
                        unit="%"
                        optional
                        disabled={disabled}
                        ariaLabel={`${name} text size`}
                        width={96}
                    />
                    <Tooltip title="Italic" arrow>
                        <IconButton
                            size="small"
                            aria-label={`${name} italic`}
                            aria-pressed={Boolean(style.italic)}
                            disabled={disabled}
                            onClick={() => onChange((s) => void (s.italic = s.italic ? undefined : true))}
                            sx={toggleSx(Boolean(style.italic))}
                        >
                            <FormatItalicRoundedIcon sx={{ fontSize: 17 }} />
                        </IconButton>
                    </Tooltip>
                </Box>
            </Field>
        </Box>
    );
}
