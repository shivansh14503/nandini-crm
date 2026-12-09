'use client';

import React from 'react';
import { Box, IconButton, Tooltip } from '@mui/material';
import FormatBoldRoundedIcon from '@mui/icons-material/FormatBoldRounded';
import FormatItalicRoundedIcon from '@mui/icons-material/FormatItalicRounded';
import { DragHandle } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { ColorInput, NumberInput, SelectInput } from './controls';

/** Pieces shared by the panel's lists of cell parts: line-item cells (CRM-369) and Table cells (CRM-372). */

/** Puts `list` in the order of `ids` (in place, as the builder's edit recipes expect). */
export function reorderInPlace<T>(list: T[], idOf: (item: T) => string, ids: string[]): void {
    const byId = new Map(list.map((item) => [idOf(item), item]));
    const next = ids.map((id) => byId.get(id)).filter((item): item is T => item !== undefined);
    if (next.length === list.length) list.splice(0, list.length, ...next);
}

/**
 * Rows reordered by drag and drop (grip at the start of each row; Alt+↑ / Alt+↓ from a control in the row).
 * `children` renders a row's content, given its index in `items` and the grip to place.
 */
export function DragList<T>({
    items,
    idOf,
    disabled,
    onReorder,
    gap,
    rowSxOf,
    children,
}: {
    items: T[];
    idOf: (item: T) => string;
    disabled: boolean;
    onReorder: (ids: string[]) => void;
    gap: number;
    rowSxOf: (item: T) => object;
    children: (item: T, index: number, handle: React.ReactNode) => React.ReactNode;
}) {
    const rows = React.useMemo(() => items.map((item, index) => ({ id: idOf(item), item, index })), [items, idOf]);
    const canDrag = !disabled && rows.length > 1;
    const { orderedItems, getRowDragProps } = useDragReorder({ items: rows, canDrag, onReorder });
    const handle = <DragHandle disabled={!canDrag} title="Drag to reorder" />;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap }}>
            {orderedItems.map((row) => (
                <Box key={row.id} {...getRowDragProps(row)} sx={rowSxOf(row.item)}>
                    {children(row.item, row.index, handle)}
                </Box>
            ))}
        </Box>
    );
}

export const rowIdOf = (row: { id: string }) => row.id;

export const removeButtonSx = { width: 24, height: 24, flexShrink: 0, color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--mui-palette-error-main)' } } as const;

export const rowSx = { display: 'flex', alignItems: 'center', gap: 0.75, p: 0.75, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' } as const;

export const toggleSx = (on: boolean) => ({
    width: 30,
    height: 30,
    borderRadius: '7px',
    border: '1px solid',
    borderColor: on ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
    backgroundColor: on ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
    color: on ? 'var(--crm-text-blue-700)' : 'var(--mui-palette-text-secondary)',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
});

/** What can go between an inline part and what comes before it; a template may hold another text (kept and shown as is). */
const SEPARATORS: { id: string; value: string | undefined; label: string }[] = [
    { id: 'space', value: undefined, label: 'A space' },
    { id: 'comma', value: ', ', label: 'Comma ( , )' },
    { id: 'dot', value: ' · ', label: 'Dot ( · )' },
    { id: 'bar', value: ' | ', label: 'Bar ( | )' },
    { id: 'dash', value: ' – ', label: 'Dash ( – )' },
    { id: 'slash', value: ' / ', label: 'Slash ( / )' },
    { id: 'none', value: '', label: 'Nothing' },
];

/** The separator before an inline part (undefined = a space); picking the shown custom text changes nothing. */
export function SeparatorSelect({ value, onChange, disabled, ariaLabel }: { value: string | undefined; onChange: (v: string | undefined) => void; disabled: boolean; ariaLabel: string }) {
    const known = SEPARATORS.some((s) => s.value === value);
    const options = [...SEPARATORS.map((s) => ({ value: s.id, label: s.label })), ...(known ? [] : [{ value: 'custom', label: `“${value}”` }])];
    return (
        <SelectInput
            value={SEPARATORS.find((s) => s.value === value)?.id ?? 'custom'}
            options={options}
            onChange={(id) => {
                if (id !== 'custom') onChange(SEPARATORS.find((s) => s.id === id)?.value);
            }}
            disabled={disabled}
            ariaLabel={ariaLabel}
        />
    );
}

/** Colour, size, bold and italic of a part. */
export interface PartLook {
    color?: string;
    sizePct: number;
    bold: boolean;
    italic: boolean;
}

export function PartLookRow({ look, onChange, name, accent, disabled, coalesceKey }: { look: PartLook; onChange: (recipe: (look: PartLook) => void, coalesceKey?: string) => void; name: string; accent: string; disabled: boolean; coalesceKey: string }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <ColorInput value={look.color} onChange={(v) => onChange((l) => void (l.color = v))} accent={accent} disabled={disabled} ariaLabel={`${name} colour`} />
            <NumberInput value={look.sizePct} onChange={(v) => onChange((l) => void (l.sizePct = v ?? 100), coalesceKey)} min={50} max={200} step={5} unit="%" disabled={disabled} ariaLabel={`${name} size`} width={96} />
            <Tooltip title="Bold" arrow>
                <IconButton size="small" aria-label={`${name} bold`} aria-pressed={look.bold} disabled={disabled} onClick={() => onChange((l) => void (l.bold = !l.bold))} sx={toggleSx(look.bold)}>
                    <FormatBoldRoundedIcon sx={{ fontSize: 17 }} />
                </IconButton>
            </Tooltip>
            <Tooltip title="Italic" arrow>
                <IconButton size="small" aria-label={`${name} italic`} aria-pressed={look.italic} disabled={disabled} onClick={() => onChange((l) => void (l.italic = !l.italic))} sx={toggleSx(look.italic)}>
                    <FormatItalicRoundedIcon sx={{ fontSize: 17 }} />
                </IconButton>
            </Tooltip>
        </Box>
    );
}
