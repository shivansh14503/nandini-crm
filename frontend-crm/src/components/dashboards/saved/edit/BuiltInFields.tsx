'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { Box, Checkbox, IconButton, MenuItem, TextField } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useReportCatalog } from '@/hooks/queries/useReports';
import { usePermissions } from '@/hooks/usePermissions';
import { MAX_ROW_COLUMNS, type BuiltInWidgetKey, type WidgetDto } from '@/types/dashboard.types';
import type { ReportModule } from '@/types/report.types';
import { dash, ellipsis, type } from '../../kit/dash';
import { measureOf, partsOf } from '../dashlet/settings';
import { DASHLET_SPECS, type DashletSpec } from '../dashlet/specs';
import { AddField } from './AddField';
import { withModule, withOptions } from './changes';
import { ConditionsField } from './ConditionsField';
import { moduleName } from './definitions';
import { Field, Section } from './fields';
import { OrderedList } from './OrderedList';
import { RowsField } from './RowsField';

export interface BuiltInFieldsProps {
    widget: WidgetDto;
    widgetKey: BuiltInWidgetKey;
    /** Something is typed that isn't handed on yet. */
    onTyping: (on: boolean) => void;
    onChange: (part: Partial<WidgetDto>) => void;
    /** Its time and its people; null where it has neither. */
    children: ReactNode;
}

/** Whether a module's records are behind the pieces that show, or the figure it goes by: a field or a condition of any other would do nothing. */
function isBehind({ parts, measures }: DashletSpec, widget: WidgetDto): (module: ReportModule) => boolean {
    const choices = (parts ?? measures)?.choices ?? [];
    const keys = choices.map(({ key }) => key);
    const measure = parts ? null : measureOf(widget, keys);
    const shown = parts ? partsOf(widget, keys) : measure ? [measure] : keys;
    const told = choices.filter(({ key }) => shown.includes(key));
    return (module) => !told.length || told.some(({ of }) => !of || of.includes(module));
}

/** What can be set on a built-in dashlet: its pieces, the figure it goes by, more fields on its rows, how many of them, and which records count. */
export function BuiltInFields({ widget, widgetKey, onTyping, onChange, children }: BuiltInFieldsProps) {
    const { canList } = usePermissions();
    const spec = DASHLET_SPECS[widgetKey];
    const { parts, measures, modules, lists, rows } = spec;
    const { options } = widget;
    const behind = isBehind(spec, widget);
    // What was set for records that don't show any more stays in sight, to be taken off.
    const listed = lists.filter((module) => canList(module) && (behind(module) || options?.columns[module]));
    const counted = modules.filter((module) => canList(module) && (behind(module) || options?.conditions[module]));
    const set = (part: Parameters<typeof withOptions>[1]) => onChange(withOptions(widget, part));
    return (
        <>
            {(parts || measures || listed.length > 0 || rows !== null) && (
                <Section title="Content">
                    {parts && <PartsField parts={parts} widget={widget} onChange={(picked) => set({ parts: picked })} />}
                    {measures && <MeasureField measures={measures} value={options?.measure ?? null} onChange={(measure) => set({ measure })} />}
                    {listed.length > 0 && (
                        <Field label="More Columns" tip={`Besides what a row always shows\n${MAX_ROW_COLUMNS} at most`}>
                            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '10px' }}>
                                {listed.map((module) => (
                                    <ModuleColumns
                                        key={module}
                                        module={module}
                                        named={lists.length > 1}
                                        value={options?.columns[module] ?? []}
                                        onChange={(columns) => set({ columns: withModule(options?.columns, module, columns.length ? columns : undefined) })}
                                    />
                                ))}
                            </Box>
                        </Field>
                    )}
                    {rows !== null && <RowsField value={widget.rows} onTyping={onTyping} onChange={(next) => onChange({ rows: next })} />}
                </Section>
            )}
            {(counted.length > 0 || children) && (
                <Section title="Records">
                    {counted.length > 0 && (
                        <Field label="Conditions" tip={'Only records that meet them count\nIn every figure and list of this dashlet'}>
                            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' }}>
                                {counted.map((module) => (
                                    <ConditionsField
                                        key={module}
                                        module={module}
                                        named={counted.length > 1}
                                        conditions={options?.conditions[module] ?? null}
                                        onChange={(conditions) => set({ conditions: withModule(options?.conditions, module, conditions ?? undefined) })}
                                    />
                                ))}
                            </Box>
                        </Field>
                    )}
                    {children}
                </Section>
            )}
        </>
    );
}

interface PartsFieldProps {
    parts: NonNullable<DashletSpec['parts']>;
    widget: WidgetDto;
    /** Null = the ones it comes with. */
    onChange: (parts: string[] | null) => void;
}

/** The pieces it is made of: ticked ones show, in the order they stand here. The last one stays. */
function PartsField({ parts: { label, choices, ordered = true }, widget, onChange }: PartsFieldProps) {
    const all = choices.map(({ key }) => key);
    const shown = partsOf(widget, all);
    // One that is taken off keeps its place in the list, for when it comes back.
    const [order, setOrder] = useState(() => [...shown, ...all.filter((key) => !shown.includes(key))]);
    const standard = partsOf({ ...widget, options: null }, all);
    const take = (next: string[]) => onChange(next.join() === standard.join() ? null : next);
    return (
        <Field label={label}>
            <OrderedList
                label={label}
                ids={order}
                onOrder={
                    ordered
                        ? (next) => {
                              setOrder(next);
                              take(next.filter((key) => shown.includes(key)));
                          }
                        : null
                }
            >
                {(key) => {
                    const on = shown.includes(key);
                    const last = on && shown.length === 1;
                    return (
                        <Box component="label" data-tip={last ? 'At least one stays' : undefined} sx={{ flex: 1, minWidth: 0, minHeight: 38, display: 'flex', alignItems: 'center', gap: '6px', cursor: last ? 'default' : 'pointer', ...type.label, color: on ? dash.ink : dash.muted }}>
                            <Checkbox size="small" checked={on} disabled={last} onChange={() => take(order.filter((other) => (other === key ? !on : shown.includes(other))))} sx={{ p: '5px' }} />
                            <Box component="span" sx={ellipsis}>
                                {choices.find((choice) => choice.key === key)?.label}
                            </Box>
                        </Box>
                    );
                }}
            </OrderedList>
        </Field>
    );
}

interface MeasureFieldProps {
    measures: NonNullable<DashletSpec['measures']>;
    /** Null = the one it comes with, or the one picked on the board. */
    value: string | null;
    onChange: (measure: string | null) => void;
}

/** The one figure it goes by. */
function MeasureField({ measures: { label, choices, standard }, value, onChange }: MeasureFieldProps) {
    const id = useId();
    return (
        <Field label={label} id={id}>
            <TextField
                id={id}
                select
                fullWidth
                size="small"
                value={value ?? standard ?? ''}
                onChange={(event) => onChange(event.target.value === (standard ?? '') ? null : event.target.value)}
                slotProps={{ select: { displayEmpty: true } }}
                sx={inputSx}
            >
                {!standard && <MenuItem value="">As picked on the dashboard</MenuItem>}
                {choices.map((choice) => (
                    <MenuItem key={choice.key} value={choice.key}>
                        {choice.label}
                    </MenuItem>
                ))}
            </TextField>
        </Field>
    );
}

interface ModuleColumnsProps {
    module: ReportModule;
    /** The dashlet lists records of several modules: it says which. */
    named: boolean;
    value: string[];
    onChange: (columns: string[]) => void;
}

/** Fields the rows of a module show besides the usual: any column of its reports. */
function ModuleColumns({ module, named, value, onChange }: ModuleColumnsProps) {
    const { data } = useReportCatalog(module);
    const place = useRef<HTMLDivElement>(null);
    const columns = data?.columns ?? [];
    const label = `Columns of ${moduleName(module)}`;
    const remove = (key: string, byKey: boolean) => {
        onChange(value.filter((other) => other !== key));
        // The button goes with its row: the keyboard goes on from the box beside it.
        if (byKey) requestAnimationFrame(() => place.current?.querySelector('input')?.focus());
    };
    return (
        <Box ref={place} sx={{ display: 'grid', gridTemplateColumns: named ? '104px minmax(0, 1fr)' : 'minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
            {named && (
                <Box component="span" sx={{ ...type.label, color: dash.ink }}>
                    {moduleName(module)}
                </Box>
            )}
            {value.length > 0 && (
                <Box sx={{ gridColumn: '1 / -1', order: named ? 1 : 0, minWidth: 0 }}>
                    <OrderedList label={label} ids={value} onOrder={onChange}>
                        {(key) => {
                            const column = columns.find((other) => other.key === key);
                            const name = column?.label ?? (data ? 'No longer on the form' : '…');
                            return (
                                <>
                                    <Box component="span" sx={{ flex: 1, ...type.label, ...ellipsis, color: column ? dash.ink : dash.muted }}>
                                        {name}
                                    </Box>
                                    <IconButton aria-label={`Remove ${name}`} onClick={(event) => remove(key, event.detail === 0)} sx={{ width: 34, height: 34, color: dash.muted, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}>
                                        <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                </>
                            );
                        }}
                    </OrderedList>
                </Box>
            )}
            {value.length < MAX_ROW_COLUMNS ? (
                <AddField label={`Add to the ${label.toLowerCase()}`} options={columns.filter(({ key }) => !value.includes(key))} onAdd={(key) => onChange([...value, key])} />
            ) : (
                named && <Box sx={{ ...type.small, textAlign: 'right' }}>{MAX_ROW_COLUMNS} at most</Box>
            )}
        </Box>
    );
}
