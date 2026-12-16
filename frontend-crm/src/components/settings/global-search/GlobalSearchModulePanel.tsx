'use client';

import React, { useState } from 'react';
import { Alert, Autocomplete, Box, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { ModuleIconTile, SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { Badge, DragHandle, inputSx, LabeledSwitch, panelHeaderSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import {
    isCustomSearchField,
    type GlobalSearchCatalog,
    type GlobalSearchCatalogCustomField,
    type GlobalSearchCatalogModule,
    type GlobalSearchModuleSettings,
} from '@/types/globalSearch.types';
import { FIELD_KINDS, type ModuleIssues } from './globalSearchDraft';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const hintSx = { fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;
const errorSx = { fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' } as const;

const rowSx = (index: number, on: boolean, invalid: boolean) => ({
    display: 'flex',
    alignItems: 'center',
    gap: 1.25,
    px: { xs: 1.25, sm: 2 },
    py: 0.75,
    minHeight: 48,
    minWidth: 0,
    borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
    backgroundColor: invalid
        ? 'var(--mui-palette-error-soft)'
        : on
          ? 'var(--mui-palette-background-paper)'
          : 'var(--mui-palette-background-subtle)',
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
    label: string;
    tags: React.ReactNode;
    custom: boolean;
    /** A custom field the form no longer has (deleted, or changed to a type search can't match). */
    missing: boolean;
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
 * One module of Admin › Global Search: its fields (built-in and custom) in the order a result names its match, which
 * are searched, and what its results show (suggestions, title, subtitle).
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

    const rows: FieldRow[] = entry.fields.map((field) => {
        const known = builtIn.get(field.key);
        if (known) {
            const kind = FIELD_KINDS[known.kind];
            return {
                id: field.key,
                enabled: field.enabled,
                label: known.label,
                custom: false,
                missing: false,
                tags: (
                    <>
                        <Badge tone="system" title={kind.hint}>
                            {kind.tag}
                        </Badge>
                        {known.kind === 'recordNumber' && !catalog.numbersShown && (
                            <Badge tone="locked" title="Document Series doesn't show this module's record numbers, so they aren't searched.">
                                Numbers hidden
                            </Badge>
                        )}
                    </>
                ),
            };
        }
        const custom = customByKey.get(field.key);
        return {
            id: field.key,
            enabled: field.enabled,
            label: custom?.label ?? 'Removed custom field',
            custom: true,
            missing: !custom,
            tags: custom ? (
                <>
                    <Badge tone="custom" title={`A custom ${custom.fieldType} field of the ${meta.singular} form`}>
                        Custom
                    </Badge>
                    {!custom.isActive && (
                        <Badge tone="neutral" title="Hidden in the Form Builder: values records already hold are still searched.">
                            Inactive
                        </Badge>
                    )}
                </>
            ) : (
                <Badge tone="unsaved" title="This custom field was deleted, or changed to a type search can't match. Remove it to save.">
                    Not found
                </Badge>
            ),
        };
    });

    const { orderedItems, getRowDragProps } = useDragReorder({
        items: rows,
        canDrag: !disabled,
        onReorder: (orderedIds) => {
            const byKey = new Map(entry.fields.map((f) => [f.key, f]));
            set({ fields: orderedIds.map((key) => byKey.get(key)).filter((f): f is GlobalSearchModuleSettings['fields'][number] => Boolean(f)) });
        },
    });

    const toggle = (key: string, enabled: boolean) => set({ fields: entry.fields.map((f) => (f.key === key ? { ...f, enabled } : f)) });
    const remove = (key: string) => set({ fields: entry.fields.filter((f) => f.key !== key) });
    const added = new Set(entry.fields.map((f) => f.key));
    const customCount = entry.fields.filter((f) => isCustomSearchField(f.key)).length;
    const atCap = customCount >= limits.maxCustomFields;
    const addable = catalog.customFields.filter((f) => !added.has(f.key));
    const onCount = entry.fields.filter((f) => f.enabled).length;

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
                        {entry.enabled ? `Searched: ${onCount} of ${entry.fields.length} fields.` : 'Switched off: the search box doesn’t search this module.'}
                    </Typography>
                </Box>
                <LabeledSwitch label={`Search ${meta.label}`} checked={entry.enabled} disabled={disabled} onChange={(enabled) => set({ enabled })} />
            </Box>

            <Card
                id={`global-search-${module}-fields`}
                title="Fields searched"
                subtitle={
                    <>
                        A record is found when the search text is in any field switched on. When a field other than the title or subtitle matched, the result
                        names the first one in this list.{!disabled && entry.fields.length > 1 && ' Drag a row by its grip to move it.'}
                    </>
                }
            >
                <Box component="ul" aria-label={`${meta.label} fields searched`} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {orderedItems.map((row, index) => (
                        <Box component="li" key={row.id} {...(!disabled ? getRowDragProps(row) : {})} sx={rowSx(index, row.enabled, row.missing)}>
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
                            <LabeledSwitch label={`Search ${row.label}`} checked={row.enabled} disabled={disabled || row.missing} onChange={(on) => toggle(row.id, on)} />
                            {row.custom && (
                                <Tooltip title="Remove from search" arrow>
                                    <span>
                                        <IconButton
                                            size="small"
                                            aria-label={`Remove ${row.label} from search`}
                                            disabled={disabled}
                                            onClick={() => remove(row.id)}
                                            sx={{ ...deleteIconButtonSx, width: 32, height: 32 }}
                                        >
                                            <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                                        </IconButton>
                                    </span>
                                </Tooltip>
                            )}
                        </Box>
                    ))}
                </Box>
                <Box sx={{ px: { xs: 1.25, sm: 2 }, py: 1.5, borderTop: '1px solid var(--mui-palette-border-light)', display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {issues.fields && <Typography sx={errorSx}>{issues.fields}</Typography>}
                    {issues.unknownCustom.length > 0 && (
                        <Typography sx={errorSx}>Remove the custom fields marked Not found: the {meta.singular.toLowerCase()} form no longer has them as searchable fields.</Typography>
                    )}
                    <Autocomplete<GlobalSearchCatalogCustomField>
                        size="small"
                        options={addable}
                        value={null}
                        disabled={disabled || atCap}
                        onChange={(_e, picked) => {
                            if (picked) set({ fields: [...entry.fields, { key: picked.key, enabled: true }] });
                        }}
                        getOptionLabel={(option) => option.label}
                        isOptionEqualToValue={(a, b) => a.key === b.key}
                        noOptionsText={
                            catalog.customFields.length === 0
                                ? `The ${meta.singular.toLowerCase()} form has no custom field search can match`
                                : 'Every searchable custom field is already added'
                        }
                        renderOption={({ key, ...props }, option) => (
                            <li key={key} {...props}>
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600 }}>{option.label}</Typography>
                                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        {option.fieldType}
                                        {option.isActive ? '' : ' · inactive'}
                                    </Typography>
                                </Box>
                            </li>
                        )}
                        renderInput={(params) => <TextField {...params} label="Add a custom field" placeholder="Pick a custom field of the form" />}
                        sx={{ ...inputSx, maxWidth: { sm: 420 } }}
                    />
                    <Typography sx={hintSx}>
                        {atCap
                            ? `A module can search at most ${limits.maxCustomFields} custom fields. Remove one to add another.`
                            : `Custom text, number, phone, email, PIN code and dropdown fields of the Form Builder (up to ${limits.maxCustomFields}). Their first 400 characters are searched, and a custom field adds at most its 500 most recently updated matches.`}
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
