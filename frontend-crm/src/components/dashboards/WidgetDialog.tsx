'use client';

import React, { useMemo, useState } from 'react';
import { Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material';
import { inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { chartSummary } from '@/components/reports/reportChart';
import { fieldLabelSx, hintSx } from '@/components/reports/reportUi';
import { useReports, useStandardReports } from '@/hooks/queries/useReports';
import { moduleNavLabel } from '@/types/formConfig.types';
import { WIDGET_SIZES, WIDGET_VIEWS, type Widget, type WidgetDto, type WidgetSize, type WidgetView } from '@/types/dashboard.types';
import type { ReportChart, ReportKind, ReportModule } from '@/types/report.types';

/**
 * Adds a widget to a dashboard or changes one (RPT-01): the report it shows (a standard report or a saved report the
 * user can open), how (number, chart, list), its width, an optional title and its place on the dashboard.
 */

interface ReportOption {
    key: string;
    source: Widget['source'];
    name: string;
    module: ReportModule;
    kind: ReportKind;
    chart: ReportChart | null;
    /** The report has something to chart: a summary, or a table report with "Chart by". */
    chartable: boolean;
    group: string;
}

export interface WidgetDialogResult {
    widget: WidgetDto;
    /** 0-based place on the dashboard. */
    position: number;
}

const newWidgetId = () => `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function WidgetDialog({
    widget,
    position,
    count,
    onSave,
    onClose,
}: {
    /** The widget to change; undefined adds one. */
    widget?: WidgetDto;
    /** Its place (a new widget: the end). */
    position: number;
    /** Widgets on the dashboard once this one is on it. */
    count: number;
    onSave: (result: WidgetDialogResult) => void;
    onClose: () => void;
}) {
    const saved = useReports();
    const standard = useStandardReports();
    const options = useMemo<ReportOption[]>(
        () => [
            ...(standard.data ?? []).map((r) => ({
                key: `standard:${r.id}`,
                source: { kind: 'standard' as const, reportId: r.id },
                name: r.name,
                module: r.module,
                kind: r.definition.kind,
                chart: chartSummary(r.definition)?.chart ?? null,
                chartable: chartSummary(r.definition) !== null,
                group: 'Standard reports',
            })),
            ...(saved.data ?? []).flatMap((r) =>
                r.definition
                    ? [
                          {
                              key: `saved:${r.id}`,
                              source: { kind: 'saved' as const, reportId: r.id },
                              name: r.name,
                              module: r.module,
                              kind: r.definition.kind,
                              chart: chartSummary(r.definition)?.chart ?? null,
                              chartable: chartSummary(r.definition) !== null,
                              group: 'Saved reports',
                          },
                      ]
                    : []
            ),
        ],
        [saved.data, standard.data]
    );

    const [key, setKey] = useState(widget ? `${widget.source.kind}:${widget.source.reportId}` : '');
    const [view, setView] = useState<WidgetView>(widget?.view ?? 'chart');
    const [size, setSize] = useState<WidgetSize>(widget?.size ?? 'medium');
    const [title, setTitle] = useState(widget?.title ?? '');
    const [place, setPlace] = useState(position);
    const picked = options.find((o) => o.key === key) ?? null;
    // A report no longer listed (deleted or unshared) can stay while the widget is only being moved or resized.
    const keepsMissing = Boolean(widget && !picked && key === `${widget.source.kind}:${widget.source.reportId}`);

    const pick = (option: ReportOption | null) => {
        setKey(option?.key ?? '');
        if (option) setView(option.chartable ? 'chart' : option.kind === 'table' ? 'list' : 'number');
    };

    const save = () => {
        if (!picked && !keepsMissing) return;
        const source = picked?.source ?? widget!.source;
        onSave({
            widget: {
                id: widget?.id ?? newWidgetId(),
                source,
                view,
                size,
                title: title.trim() || null,
                report: picked ? { name: picked.name, module: picked.module, kind: picked.kind, chart: picked.chart } : (widget?.report ?? null),
            },
            position: place,
        });
    };

    return (
        <Dialog open onClose={onClose} maxWidth="sm" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{widget ? 'Change widget' : 'Add widget'}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>
                <Box>
                    <Typography component="label" htmlFor="widget-report" sx={fieldLabelSx}>
                        Report
                    </Typography>
                    <Autocomplete
                        id="widget-report"
                        size="small"
                        options={options}
                        value={picked}
                        loading={saved.isLoading || standard.isLoading}
                        groupBy={(o) => o.group}
                        getOptionLabel={(o) => o.name}
                        isOptionEqualToValue={(a, b) => a.key === b.key}
                        onChange={(_e, value) => pick(value)}
                        renderOption={(props, option) => {
                            const { key: optionKey, ...rest } = props as typeof props & { key: React.Key };
                            return (
                                <li key={optionKey} {...rest}>
                                    <Box sx={{ minWidth: 0 }}>
                                        <Box sx={{ fontSize: '0.84rem', overflowWrap: 'anywhere' }}>{option.name}</Box>
                                        <Box sx={{ ...hintSx, fontSize: '0.72rem' }}>
                                            {moduleNavLabel(option.module)} · {option.kind === 'summary' ? 'Summary' : 'Table'}
                                        </Box>
                                    </Box>
                                </li>
                            );
                        }}
                        renderInput={(params) => <TextField {...params} placeholder={keepsMissing ? 'Report not available' : 'Pick a report'} sx={inputSx} />}
                    />
                    <Typography sx={{ ...hintSx, mt: 0.5 }}>Standard reports and the saved reports you can open. Everyone sees only the records their own role lets them view.</Typography>
                </Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                    <Box>
                        <Typography component="label" htmlFor="widget-view" sx={fieldLabelSx}>
                            Show As
                        </Typography>
                        <TextField id="widget-view" select fullWidth size="small" value={view} onChange={(e) => setView(e.target.value as WidgetView)} sx={inputSx}>
                            {WIDGET_VIEWS.map((v) => (
                                <MenuItem key={v.value} value={v.value} disabled={v.value === 'chart' && Boolean(picked) && !picked?.chartable}>
                                    {v.label}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    <Box>
                        <Typography component="label" htmlFor="widget-size" sx={fieldLabelSx}>
                            Width
                        </Typography>
                        <TextField id="widget-size" select fullWidth size="small" value={size} onChange={(e) => setSize(e.target.value as WidgetSize)} sx={inputSx}>
                            {WIDGET_SIZES.map((s) => (
                                <MenuItem key={s.value} value={s.value}>
                                    {s.label}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    <Box>
                        <Typography component="label" htmlFor="widget-title" sx={fieldLabelSx}>
                            Title
                        </Typography>
                        <TextField
                            id="widget-title"
                            fullWidth
                            size="small"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={picked?.name ?? widget?.report?.name ?? 'The report’s name'}
                            slotProps={{ htmlInput: { maxLength: 120 } }}
                            sx={inputSx}
                        />
                    </Box>
                    <Box>
                        <Typography component="label" htmlFor="widget-position" sx={fieldLabelSx}>
                            Position
                        </Typography>
                        <TextField id="widget-position" select fullWidth size="small" value={place} onChange={(e) => setPlace(Number(e.target.value))} sx={inputSx}>
                            {Array.from({ length: count }, (_, i) => (
                                <MenuItem key={i} value={i}>
                                    {i === 0 ? 'First' : i === count - 1 ? `Last (${i + 1})` : String(i + 1)}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                </Box>
                {picked?.kind === 'table' && view === 'number' && <Typography sx={hintSx}>The number is how many records the report finds.</Typography>}
                {picked?.kind === 'summary' && view === 'number' && <Typography sx={hintSx}>The number is the report&apos;s first total, or its record count when it has no totals.</Typography>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={save} disabled={!picked && !keepsMissing} variant="contained" sx={primaryButtonSx}>
                    {widget ? 'Apply' : 'Add'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
