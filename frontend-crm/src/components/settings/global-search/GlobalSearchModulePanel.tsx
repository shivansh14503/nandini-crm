'use client';

import React, { useState } from 'react';
import { Alert, Autocomplete, Box, MenuItem, TextField, Typography } from '@mui/material';
import { ModuleIconTile, SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { Badge, DragHandle, inputSx, LabeledSwitch, panelHeaderSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import type { GlobalSearchCatalog, GlobalSearchCatalogModule, GlobalSearchModuleSettings } from '@/types/globalSearch.types';
import { customFieldsOn, type ModuleIssues } from './globalSearchDraft';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const hintSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;
const errorSx = { fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' } as const;

const rowSx = (index: number, on: boolean) => ({
    display: 'flex',
    alignItems: 'center',
    gap: 1.25,
    px: { xs: 1.25, sm: 2 },
    py: 0.75,
    minHeight: 48,
    minWidth: 0,
    borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
    backgroundColor: on ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
});

function Card({ id, title, subtitle, action, children }: { id: string; title: string; subtitle: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
    return (
        <Box component="section" aria-labelledby={id} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography id={id} component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)' }}>
                        {title}
                    </Typography>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>{subtitle}</Typography>
                </Box>
                {action}
            </Box>
            {children}
        </Box>
    );
}

interface FieldRow {
    id: string;
    enabled: boolean;
    /** The field's label on the form (Form Builder). */
    label: string;
    tags: React.ReactNode;
    custom: boolean;
}

/** Suggestions per module, kept as typed so an out-of-range number shows its error instead of being dropped. */
function SuggestionsInput({ value, limits, error, disabled, onChange }: { value: number; limits: { min: number; max: number }; error?: string; disabled: boolean; onChange: (n: number) => void }) {
    const [text, setText] = useState(String(value));
    return (
        <TextField
            size="small"
            type="number"
            label="Suggestions"
            value={text}
            disabled={disabled}
            error={Boolean(error)}
            helperText={error ?? `Under the search box, ${limits.min} to ${limits.max}`}
            onChange={(e) => {
                setText(e.target.value);
                onChange(e.target.value.trim() === '' ? Number.NaN : Number(e.target.value));
            }}
            slotProps={{ htmlInput: { min: limits.min, max: limits.max, step: 1, inputMode: 'numeric' } }}
            sx={{ ...inputSx, width: { xs: '100%', sm: 240 } }}
        />
    );
}

/**
 * One module of Admin › Global Search: every field users can search it by (its form's fields under their form labels,
 * built-in and custom, each on or off, in the order a result names its match), and what its results show
 * (suggestions, title, subtitle).
 */
export function GlobalSearchModulePanel({
    catalog,
    entry,
    issues,
    limits,
    disabled,
    resetKey,
    onChange,
}: {
    catalog: GlobalSearchCatalogModule;
    entry: GlobalSearchModuleSettings;
    issues: ModuleIssues;
    limits: GlobalSearchCatalog['limits'];
    disabled: boolean;
    /** Changes when the draft is replaced (load, Cancel, Reset), so inputs holding typed text start again. */
    resetKey: number;
    onChange: (next: GlobalSearchModuleSettings) => void;
}) {
    const { module } = catalog;
    const meta = SEARCH_CATEGORY_META[module];
    const builtIn = new Map(catalog.fields.map((f) => [f.key, f]));
    const customByKey = new Map(catalog.customFields.map((f) => [f.key, f]));
    const set = (patch: Partial<GlobalSearchModuleSettings>) => onChange({ ...entry, ...patch });

    const singular = meta.singular.toLowerCase();
    const aSingular = `${/^[aeiou]/.test(singular) ? 'an' : 'a'} ${singular}`;
    const rows: FieldRow[] = entry.fields.flatMap((field): FieldRow[] => {
        const known = builtIn.get(field.key);
        if (known) {
            return [
                {
                    id: field.key,
                    enabled: field.enabled,
                    label: known.label,
                    custom: false,
                    tags: (
                        <>
                            {known.kind === 'recordNumber' &&
                                ((known.numbersShown ?? catalog.numbersShown) ? (
                                    <Badge tone="neutral" title={`The number in the ${singular}'s header (Document Series).`}>
                                        Record No.
                                    </Badge>
                                ) : (
                                    <Badge tone="locked" title={`Document Series doesn't show ${known.from ? 'these' : singular} numbers, so users can't search by them while they're hidden.`}>
                                        Numbers hidden
                                    </Badge>
                                ))}
                            {known.from && (
                                <Badge tone="neutral" title={`A field of the ${singular}'s ${known.from.toLowerCase()}.`}>
                                    {known.from}
                                </Badge>
                            )}
                        </>
                    ),
                },
            ];
        }
        const custom = customByKey.get(field.key);
        // A custom field the form no longer has: the page drops these when it loads (fitToCatalog).
        if (!custom) return [];
        return [
            {
                id: field.key,
                enabled: field.enabled,
                label: custom.label,
                custom: true,
                tags: (
                    <>
                        <Badge tone="custom" title={`A custom field added to the ${meta.singular} form in the Form Builder.`}>
                            Custom
                        </Badge>
                        {!custom.isActive && (
                            <Badge tone="neutral" title="Hidden in the Form Builder: values records already hold can still be found.">
                                Inactive
                            </Badge>
                        )}
                    </>
                ),
            },
        ];
    });

    const { orderedItems, getRowDragProps } = useDragReorder({
        items: rows,
        canDrag: !disabled,
        onReorder: (orderedIds) => {
            const byKey = new Map(entry.fields.map((f) => [f.key, f]));
            const ordered = orderedIds.map((key) => byKey.get(key)).filter((f): f is GlobalSearchModuleSettings['fields'][number] => Boolean(f));
            set({ fields: [...ordered, ...entry.fields.filter((f) => !orderedIds.includes(f.key))] });
        },
    });

    const toggle = (key: string, enabled: boolean) => set({ fields: entry.fields.map((f) => (f.key === key ? { ...f, enabled } : f)) });
    const atCap = customFieldsOn(entry) >= limits.maxCustomFields;
    const onCount = rows.filter((r) => r.enabled).length;

    const displayFields = catalog.fields.filter((f) => f.display);
    const labelOf = (key: string) => builtIn.get(key)?.label ?? key;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                <ModuleIconTile category={module} size={32} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h2" sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                        {meta.label}
                    </Typography>
                    <Typography sx={hintSx}>
                        {entry.enabled
                            ? `Users can search ${meta.label.toLowerCase()} by ${onCount} of ${rows.length} fields.`
                            : `Switched off: the search box doesn’t find ${meta.label.toLowerCase()}.`}
                    </Typography>
                </Box>
                <LabeledSwitch label={`Search ${meta.label}`} checked={entry.enabled} disabled={disabled} onChange={(enabled) => set({ enabled })} />
            </Box>

            <Card
                id={`global-search-${module}-fields`}
                title="Fields users can search by"
                subtitle={
                    <>
                        Every field of the {meta.singular} form the search can find {aSingular} by, named as on the form. Typing in the search box finds{' '}
                        {aSingular} when the text is in any field switched on. When the match isn’t in the result’s title or subtitle, the result names the first
                        matching field in this list.{!disabled && rows.length > 1 && ' Drag a row by its grip to move it.'}
                    </>
                }
            >
                <Box component="ul" aria-label={`Fields users can search ${meta.label.toLowerCase()} by`} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {orderedItems.map((row, index) => {
                        const capped = row.custom && !row.enabled && atCap;
                        return (
                            <Box component="li" key={row.id} {...(!disabled ? getRowDragProps(row) : {})} sx={rowSx(index, row.enabled)}>
                                <DragHandle disabled={disabled} title={disabled ? undefined : 'Drag to reorder (or Alt + ↑ / ↓)'} />
                                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.25 }}>
                                    <Typography
                                        sx={{
                                            fontSize: '0.84rem',
                                            fontWeight: 600,
                                            color: row.enabled ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)',
                                            overflowWrap: 'anywhere',
                                        }}
                                    >
                                        {row.label}
                                    </Typography>
                                    <Box sx={{ display: 'inline-flex', flexWrap: 'wrap', gap: 0.5 }}>{row.tags}</Box>
                                </Box>
                                <LabeledSwitch
                                    label={`Search by ${row.label}`}
                                    checked={row.enabled}
                                    disabled={disabled || capped}
                                    disabledReason={capped ? `At most ${limits.maxCustomFields} custom fields can be on. Switch one off first.` : undefined}
                                    onChange={(on) => toggle(row.id, on)}
                                />
                            </Box>
                        );
                    })}
                </Box>
                <Box sx={{ px: { xs: 1.25, sm: 2 }, py: 1.5, borderTop: '1px solid var(--mui-palette-border-light)', display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {issues.fields && <Typography sx={errorSx}>{issues.fields}</Typography>}
                    <Typography sx={hintSx}>
                        {catalog.customFields.length === 0
                            ? `Custom fields added to the ${meta.singular} form in the Form Builder show here too, switched off.`
                            : `Custom fields: at most ${limits.maxCustomFields} on at once, and their first 400 characters are searched.`}{' '}
                        Date, checkbox, amount, percentage and record link fields can’t be searched.
                    </Typography>
                </Box>
            </Card>

            <Card id={`global-search-${module}-results`} title="Results" subtitle="What a result of this module shows under the search box and on the results page.">
                <Box sx={{ p: { xs: 1.5, sm: 2 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <SuggestionsInput
                        key={`${module}:${resetKey}`}
                        value={entry.suggestions}
                        limits={limits.suggestions}
                        error={issues.suggestions}
                        disabled={disabled}
                        onChange={(suggestions) => set({ suggestions })}
                    />
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2 }}>
                        <TextField
                            select
                            size="small"
                            label="Title"
                            value={entry.title ?? ''}
                            disabled={disabled}
                            onChange={(e) => set({ title: e.target.value || null })}
                            helperText="A record with this field empty shows the built-in title."
                            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                            sx={inputSx}
                        >
                            <MenuItem value="">Built-in: {catalog.builtInLabels.title}</MenuItem>
                            {displayFields.map((f) => (
                                <MenuItem key={f.key} value={f.key}>
                                    {f.label}
                                </MenuItem>
                            ))}
                        </TextField>
                        <Autocomplete<string, true>
                            multiple
                            size="small"
                            options={displayFields.map((f) => f.key)}
                            value={entry.subtitle ?? []}
                            disabled={disabled}
                            filterSelectedOptions
                            getOptionLabel={labelOf}
                            getOptionDisabled={(key) => (entry.subtitle?.length ?? 0) >= limits.maxSubtitleFields && !entry.subtitle?.includes(key)}
                            onChange={(_e, keys) => set({ subtitle: keys.length ? keys.slice(0, limits.maxSubtitleFields) : null })}
                            renderInput={(params) => (
                                <TextField
                                    {...params}
                                    label="Subtitle"
                                    placeholder={entry.subtitle?.length ? undefined : `Built-in: ${catalog.builtInLabels.subtitle}`}
                                    helperText={`Up to ${limits.maxSubtitleFields} fields, joined by •. Empty: the built-in subtitle.`}
                                    slotProps={{ ...params.slotProps, inputLabel: { ...params.slotProps?.inputLabel, shrink: true } }}
                                />
                            )}
                            sx={inputSx}
                        />
                    </Box>
                    {!entry.enabled && (
                        <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                            These settings are kept and apply again when {meta.label} is switched back on.
                        </Alert>
                    )}
                </Box>
            </Card>
        </Box>
    );
}
