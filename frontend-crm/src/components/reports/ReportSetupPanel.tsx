'use client';

import React, { useMemo, useState } from 'react';
import { Autocomplete, Box, Button, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { DragHandle, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import {
    DATE_BUCKETS,
    MAX_REPORT_COLUMNS,
    MAX_REPORT_GROUPS,
    MAX_REPORT_MEASURES,
    MEASURE_FNS,
    REPORT_CHARTS,
    type DateBucket,
    type MeasureFn,
    type ReportCatalog,
    type ReportChart,
    type ReportDefinition,
    type ReportFieldOption,
    type SummaryDefinition,
    type TableDefinition,
} from '@/types/report.types';
import { chartProblem, chartShape, chartSummary } from './reportChartRules';
import { DATE_TYPES, fieldLabelSx, hintSx } from './reportUi';

/** The setup of a table or summary report (RPT-02): columns and sort, or groups and totals; and its chart (RPT-07). */

const removeButtonSx = {
    color: 'var(--mui-palette-text-muted)',
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
} as const;

const rowSx = {
    display: 'flex',
    alignItems: 'center',
    gap: 0.75,
    minWidth: 0,
    minHeight: 40,
    px: 0.75,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
} as const;

/** A field picker: the options grouped by form tab, filtered as the user types. One that holds no value adds a field with every pick, and is empty again for the next. */
export function FieldPicker({
    options,
    value,
    onChange,
    placeholder,
    label,
    disabled,
}: {
    options: ReportFieldOption[];
    value: string | null;
    onChange: (key: string | null) => void;
    placeholder?: string;
    label: string;
    disabled?: boolean;
}) {
    const picked = options.find((o) => o.key === value) ?? null;
    const [text, setText] = useState(picked?.label ?? '');
    return (
        <Autocomplete
            size="small"
            fullWidth
            disabled={disabled}
            options={options}
            groupBy={(o) => o.group}
            value={picked}
            getOptionLabel={(o) => o.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            inputValue={text}
            onInputChange={(_e, next) => setText(next)}
            onChange={(_e, option) => {
                if (!picked) setText('');
                onChange(option?.key ?? null);
            }}
            renderInput={(params) => <TextField {...params} placeholder={placeholder} sx={inputSx} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': label } }} />}
            sx={{ minWidth: 0 }}
        />
    );
}

/** The table's columns, in order: dragged by their grip, added from the picker, removed with ×. */
function ColumnsField({ catalog, columns, hints, onChange }: { catalog: ReportCatalog; columns: string[]; hints: boolean; onChange: (columns: string[]) => void }) {
    const byKey = useMemo(() => new Map(catalog.columns.map((c) => [c.key, c])), [catalog.columns]);
    const items = useMemo(() => columns.map((key) => ({ id: key })), [columns]);
    const { orderedItems, getRowDragProps } = useDragReorder({ items, canDrag: items.length > 1, onReorder: (ids) => onChange(ids) });
    const available = catalog.columns.filter((c) => !columns.includes(c.key));
    const full = columns.length >= MAX_REPORT_COLUMNS;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
            {orderedItems.map((item) => {
                const option = byKey.get(item.id);
                const drag = getRowDragProps(item);
                return (
                    <Box key={item.id} ref={drag.ref} sx={rowSx}>
                        <Box onPointerDown={items.length > 1 ? drag.onPointerDown : undefined} sx={{ display: 'flex', minWidth: 28, justifyContent: 'center', alignItems: 'center', '@media (pointer: coarse)': { minWidth: 40, minHeight: 40 } }}>
                            <DragHandle disabled={items.length < 2} title={items.length > 1 ? 'Drag to reorder' : undefined} />
                        </Box>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.8rem', color: option ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-muted)', overflowWrap: 'anywhere' }}>
                                {option?.label ?? 'Field no longer on the form'}
                            </Typography>
                            {option && <Typography sx={{ ...hintSx, fontSize: '0.7rem' }}>{option.group}</Typography>}
                        </Box>
                        <Tooltip title="Remove column">
                            <span>
                                <IconButton
                                    size="small"
                                    aria-label={`Remove ${option?.label ?? 'column'}`}
                                    disabled={columns.length < 2}
                                    onClick={() => onChange(columns.filter((k) => k !== item.id))}
                                    sx={removeButtonSx}
                                >
                                    <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                </IconButton>
                            </span>
                        </Tooltip>
                    </Box>
                );
            })}
            {!full && (
                <FieldPicker
                    options={available}
                    value={null}
                    label="Add a column"
                    placeholder="Add a column…"
                    onChange={(key) => {
                        if (key) onChange([...columns, key]);
                    }}
                />
            )}
            {(full || hints) && <Typography sx={hintSx}>{full ? `A report can show at most ${MAX_REPORT_COLUMNS} columns.` : 'Drag the columns into the order the report shows them.'}</Typography>}
        </Box>
    );
}

interface SetupProps<D extends ReportDefinition> {
    catalog: ReportCatalog;
    definition: D;
    /** False: without the lines that explain a report. The editor of a dashlet shows what a change does on the card beside it. */
    hints?: boolean;
    onChange: (definition: D) => void;
}

export function TableSetup({ catalog, definition, hints = true, onChange }: SetupProps<TableDefinition>) {
    const sortOptions = catalog.columns.filter((c) => definition.columns.includes(c.key));
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography sx={fieldLabelSx}>Columns</Typography>
                <ColumnsField
                    catalog={catalog}
                    columns={definition.columns}
                    hints={hints}
                    onChange={(columns) => onChange({ ...definition, columns, sortBy: definition.sortBy && columns.includes(definition.sortBy) ? definition.sortBy : null })}
                />
            </Box>
            <Box>
                <Typography sx={fieldLabelSx}>Sort By</Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 132px', gap: 1 }}>
                    <TextField
                        select
                        size="small"
                        value={definition.sortBy ?? ''}
                        onChange={(e) => onChange({ ...definition, sortBy: e.target.value || null })}
                        sx={inputSx}
                        slotProps={{ select: { displayEmpty: true }, htmlInput: { 'aria-label': 'Sort by' } }}
                    >
                        <MenuItem value="">Newest first</MenuItem>
                        {sortOptions.map((c) => (
                            <MenuItem key={c.key} value={c.key}>
                                {c.label}
                            </MenuItem>
                        ))}
                    </TextField>
                    <TextField
                        select
                        size="small"
                        disabled={!definition.sortBy}
                        value={definition.sortOrder}
                        onChange={(e) => onChange({ ...definition, sortOrder: e.target.value === 'asc' ? 'asc' : 'desc' })}
                        sx={inputSx}
                        slotProps={{ htmlInput: { 'aria-label': 'Sort order' } }}
                    >
                        <MenuItem value="asc">Ascending</MenuItem>
                        <MenuItem value="desc">Descending</MenuItem>
                    </TextField>
                </Box>
            </Box>
        </Box>
    );
}

/** Under a picker whose field the catalog doesn't offer (any more). */
const NoGrouping = () => <Typography sx={{ ...hintSx, mt: 0.5 }}>This field can&apos;t be grouped by any more. Pick another or remove it.</Typography>;

export function SummarySetup({ catalog, definition, hints = true, onChange }: SetupProps<SummaryDefinition>) {
    const groupType = (key: string) => catalog.groupBy.find((g) => g.key === key)?.type ?? '';
    const setGroup = (index: number, fieldKey: string | null) => {
        const groups = [...definition.groups];
        if (!fieldKey) groups.splice(index, 1);
        else groups[index] = { fieldKey, ...(DATE_TYPES.has(groupType(fieldKey)) ? { bucket: groups[index]?.bucket ?? 'month' } : {}) };
        onChange({ ...definition, groups });
    };
    const setMeasure = (index: number, change: Partial<{ fn: MeasureFn; fieldKey: string }>) => {
        const measures = [...definition.measures];
        measures[index] = { ...measures[index], ...change };
        onChange({ ...definition, measures });
    };
    const firstMeasure = catalog.measures[0];

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography sx={fieldLabelSx}>Group By</Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {definition.groups.map((g, i) => {
                        const isDate = DATE_TYPES.has(groupType(g.fieldKey));
                        const taken = new Set(definition.groups.filter((_, j) => j !== i).map((x) => x.fieldKey));
                        return (
                            <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'center', minWidth: 0, flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
                                <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
                                    <FieldPicker
                                        label={i === 0 ? 'Group by' : 'Then by'}
                                        options={catalog.groupBy.filter((o) => !taken.has(o.key))}
                                        value={g.fieldKey}
                                        onChange={(key) => key && setGroup(i, key)}
                                    />
                                    {!catalog.groupBy.some((o) => o.key === g.fieldKey) && <NoGrouping />}
                                </Box>
                                {isDate && (
                                    <BucketSelect
                                        label="Group dates by"
                                        value={g.bucket ?? 'month'}
                                        onChange={(bucket) => {
                                            const groups = [...definition.groups];
                                            groups[i] = { ...g, bucket };
                                            onChange({ ...definition, groups });
                                        }}
                                    />
                                )}
                                <Tooltip title="Remove grouping">
                                    <IconButton size="small" aria-label="Remove grouping" onClick={() => setGroup(i, null)} sx={removeButtonSx}>
                                        <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                </Tooltip>
                            </Box>
                        );
                    })}
                    {definition.groups.length < MAX_REPORT_GROUPS && (
                        <FieldPicker
                            label={definition.groups.length ? 'Then group by' : 'Group by'}
                            placeholder={definition.groups.length ? 'Then group by…' : 'Group by…'}
                            options={catalog.groupBy.filter((o) => !definition.groups.some((g) => g.fieldKey === o.key))}
                            value={null}
                            onChange={(key) => key && setGroup(definition.groups.length, key)}
                        />
                    )}
                    {hints && (
                        <Typography sx={hintSx}>
                            {definition.groups.length ? 'Dates group by month unless you pick another period.' : 'Without a grouping the report shows one line: the totals of every matching record.'}
                        </Typography>
                    )}
                </Box>
            </Box>

            <Box>
                <Typography sx={fieldLabelSx}>Totals</Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <Box sx={{ ...rowSx, px: 1.25 }}>
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)' }}>Number of records</Typography>
                        <Typography sx={{ ...hintSx, ml: 'auto' }}>always</Typography>
                    </Box>
                    {definition.measures.map((m, i) => (
                        <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'center', minWidth: 0, flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
                            <TextField
                                select
                                size="small"
                                value={m.fn}
                                onChange={(e) => setMeasure(i, { fn: e.target.value as MeasureFn })}
                                sx={{ ...inputSx, flex: '0 0 116px' }}
                                slotProps={{ htmlInput: { 'aria-label': 'Total type' } }}
                            >
                                {MEASURE_FNS.map((f) => (
                                    <MenuItem key={f.value} value={f.value}>
                                        {f.label} of
                                    </MenuItem>
                                ))}
                            </TextField>
                            <Box sx={{ flex: '1 1 160px', minWidth: 0 }}>
                                <FieldPicker label="Total of" options={catalog.measures} value={m.fieldKey} onChange={(key) => key && setMeasure(i, { fieldKey: key })} />
                            </Box>
                            <Tooltip title="Remove total">
                                <IconButton
                                    size="small"
                                    aria-label="Remove total"
                                    onClick={() => onChange({ ...definition, measures: definition.measures.filter((_, j) => j !== i) })}
                                    sx={removeButtonSx}
                                >
                                    <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                </IconButton>
                            </Tooltip>
                        </Box>
                    ))}
                    {firstMeasure && definition.measures.length < MAX_REPORT_MEASURES && (
                        <Box>
                            <Button
                                size="small"
                                variant="outlined"
                                startIcon={<AddRoundedIcon />}
                                onClick={() => onChange({ ...definition, measures: [...definition.measures, { fn: 'sum', fieldKey: firstMeasure.key }] })}
                                sx={{ ...secondaryButtonSx, minHeight: 36 }}
                            >
                                Add a total
                            </Button>
                        </Box>
                    )}
                    {!firstMeasure && <Typography sx={hintSx}>This module has no number fields to total.</Typography>}
                </Box>
            </Box>

        </Box>
    );
}

/** How a date grouping's period reads in its picker. */
function BucketSelect({ value, onChange, label }: { value: DateBucket; onChange: (bucket: DateBucket) => void; label: string }) {
    return (
        <TextField
            select
            size="small"
            value={value}
            onChange={(e) => onChange(e.target.value as DateBucket)}
            sx={{ ...inputSx, flex: '0 0 132px', minWidth: 0 }}
            slotProps={{ htmlInput: { 'aria-label': label }, select: { renderValue: (v) => (v === 'due' ? 'Due' : `By ${String(v)}`) } }}
        >
            {DATE_BUCKETS.map((b) => (
                <MenuItem key={b.value} value={b.value}>
                    {b.value === 'due' ? b.label : `By ${b.label.toLowerCase()}`}
                </MenuItem>
            ))}
        </TextField>
    );
}

export interface ChartSetupProps extends Omit<SetupProps<ReportDefinition>, 'hints'> {
    /** The only types there are where the chart is drawn, by their names there, and the one that holds. Left out: all of them. */
    forms?: { value: ReportChart; options: readonly { value: ReportChart; label: string }[] };
}

/**
 * A report's chart (RPT-07): its type, with the types the data doesn't fit greyed out and the reason under each; and
 * for a table report what the chart counts its records by ("Chart By") and what it totals.
 */
export function ChartSetup({ catalog, definition, forms, onChange }: ChartSetupProps) {
    const table = definition.kind === 'table' ? definition : null;
    const shape = chartShape(table ? { groups: table.chartBy ? [table.chartBy] : [], measures: table.chartMeasure ? [table.chartMeasure] : [] } : chartSummary(definition));
    const problemOf = (chart: ReportChart): string | null => {
        const problem = chartProblem(chart, shape);
        if (!problem || !table) return problem;
        const label = REPORT_CHARTS.find((c) => c.value === chart)?.label ?? chart;
        if (chart === 'stacked') return `${label} needs a summary report with two groupings.`;
        return shape.groups < 1 ? `${label} needs a Chart By field.` : problem;
    };
    const { value: chart, options } = forms ?? { value: definition.chart, options: REPORT_CHARTS };
    const problem = problemOf(chart);
    const byType = table?.chartBy ? (catalog.groupBy.find((g) => g.key === table.chartBy?.fieldKey)?.type ?? '') : '';
    const firstMeasure = catalog.measures[0];

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography sx={fieldLabelSx}>Chart Type</Typography>
                <TextField
                    select
                    fullWidth
                    size="small"
                    value={chart}
                    onChange={(e) => onChange({ ...definition, chart: e.target.value as ReportChart })}
                    sx={inputSx}
                    slotProps={{ htmlInput: { 'aria-label': 'Chart type' }, select: { renderValue: (v) => options.find((c) => c.value === v)?.label ?? String(v) } }}
                >
                    {options.map((c) => {
                        const why = problemOf(c.value);
                        return (
                            <MenuItem
                                key={c.value}
                                value={c.value}
                                disabled={Boolean(why) && c.value !== chart}
                                // A type that doesn't fit stays readable: its name greys out and the reason sits under it.
                                sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', whiteSpace: 'normal', '&.Mui-disabled': { opacity: 1 } }}
                            >
                                <Box component="span" sx={why ? { color: 'var(--mui-palette-text-muted)' } : undefined}>
                                    {c.label}
                                </Box>
                                {why && (
                                    <Box component="span" sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        {why}
                                    </Box>
                                )}
                            </MenuItem>
                        );
                    })}
                </TextField>
                {problem && (
                    <Typography sx={{ ...hintSx, mt: 0.5 }}>
                        {problem} {shape.groups > 0 ? 'Until then the chart is drawn as bars.' : table ? 'Until then the report shows its table.' : 'Until then the report shows one figure.'}
                    </Typography>
                )}
            </Box>

            {table ? (
                <>
                    <Box>
                        <Typography sx={fieldLabelSx}>Chart By</Typography>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', minWidth: 0, flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
                            <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
                                <FieldPicker
                                    label="Chart by"
                                    placeholder="Pick a field…"
                                    options={catalog.groupBy}
                                    value={table.chartBy?.fieldKey ?? null}
                                    onChange={(key) => {
                                        const type = catalog.groupBy.find((g) => g.key === key)?.type ?? '';
                                        onChange({ ...table, chartBy: key ? { fieldKey: key, ...(DATE_TYPES.has(type) ? { bucket: table.chartBy?.bucket ?? 'month' } : {}) } : null });
                                    }}
                                />
                                {table.chartBy && !catalog.groupBy.some((o) => o.key === table.chartBy?.fieldKey) && <NoGrouping />}
                            </Box>
                            {table.chartBy && DATE_TYPES.has(byType) && (
                                <BucketSelect label="Chart dates by" value={table.chartBy.bucket ?? 'month'} onChange={(bucket) => onChange({ ...table, chartBy: { ...table.chartBy!, bucket } })} />
                            )}
                        </Box>
                        <Typography sx={{ ...hintSx, mt: 0.5 }}>The chart counts the report&apos;s records for each value of this field. The table stays one line per record.</Typography>
                    </Box>
                    <Box>
                        <Typography sx={fieldLabelSx}>Chart Total</Typography>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', minWidth: 0, flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
                            <TextField
                                select
                                size="small"
                                value={table.chartMeasure?.fn ?? ''}
                                onChange={(e) => {
                                    const fn = e.target.value as MeasureFn | '';
                                    onChange({ ...table, chartMeasure: fn && firstMeasure ? { fn, fieldKey: table.chartMeasure?.fieldKey ?? firstMeasure.key } : null });
                                }}
                                sx={{ ...inputSx, flex: table.chartMeasure ? '0 0 116px' : '1 1 180px', minWidth: 0 }}
                                slotProps={{ select: { displayEmpty: true }, htmlInput: { 'aria-label': 'Chart total' } }}
                            >
                                <MenuItem value="">Number of records</MenuItem>
                                {firstMeasure &&
                                    MEASURE_FNS.map((f) => (
                                        <MenuItem key={f.value} value={f.value}>
                                            {f.label} of
                                        </MenuItem>
                                    ))}
                            </TextField>
                            {table.chartMeasure && (
                                <Box sx={{ flex: '1 1 160px', minWidth: 0 }}>
                                    <FieldPicker
                                        label="Chart total of"
                                        options={catalog.measures}
                                        value={table.chartMeasure.fieldKey}
                                        onChange={(key) => key && onChange({ ...table, chartMeasure: { ...table.chartMeasure!, fieldKey: key } })}
                                    />
                                </Box>
                            )}
                        </Box>
                    </Box>
                </>
            ) : (
                !forms && <Typography sx={hintSx}>The chart plots the first grouping, by the first total (or the number of records when there is none). A stacked column splits each column by the second grouping.</Typography>
            )}
        </Box>
    );
}
