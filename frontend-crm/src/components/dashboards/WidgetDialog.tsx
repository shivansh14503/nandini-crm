'use client';

import React, { useState } from 'react';
import { Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material';
import { inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { fieldLabelSx, hintSx } from '@/components/reports/reportUi';
import { sourceKey, WIDGET_SIZES, WIDGET_VIEWS, type WidgetDto, type WidgetSize, type WidgetView } from '@/types/dashboard.types';
import { reportModuleLabel } from '@/types/report.types';
import { defaultView, reportOf, useReportOptions, type ReportOption } from './reportOptions';

/**
 * Changes a report widget (RPT-01): the report it shows (a standard report or a saved report the user can open), how
 * (number, chart, list), its width and an optional title. Widgets are added from the widget library and moved on the
 * dashboard itself.
 */
export function WidgetDialog({ widget, onSave, onClose }: { widget: WidgetDto; onSave: (widget: WidgetDto) => void; onClose: () => void }) {
    const { options, loading } = useReportOptions();
    const [key, setKey] = useState(sourceKey(widget.source));
    const [view, setView] = useState<WidgetView>(widget.view);
    const [size, setSize] = useState<WidgetSize>(widget.size);
    const [title, setTitle] = useState(widget.title ?? '');
    const picked = options.find((o) => o.key === key) ?? null;
    // A report no longer listed (deleted or unshared) can stay while the widget is only being renamed or resized.
    const keepsMissing = !picked && key === sourceKey(widget.source);

    const pick = (option: ReportOption | null) => {
        setKey(option?.key ?? '');
        if (option) setView(defaultView(option));
    };

    const save = () => {
        if (!picked && !keepsMissing) return;
        onSave({ ...widget, source: picked?.source ?? widget.source, view, size, title: title.trim() || null, report: picked ? reportOf(picked) : widget.report });
    };

    return (
        <Dialog open onClose={onClose} maxWidth="sm" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Change widget</DialogTitle>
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
                        loading={loading}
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
                                            {reportModuleLabel(option.module)} · {option.kind === 'summary' ? 'Summary' : 'Table'}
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
                    <Box sx={{ gridColumn: '1 / -1' }}>
                        <Typography component="label" htmlFor="widget-title" sx={fieldLabelSx}>
                            Title
                        </Typography>
                        <TextField
                            id="widget-title"
                            fullWidth
                            size="small"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={picked?.name ?? widget.report?.name ?? 'The report’s name'}
                            slotProps={{ htmlInput: { maxLength: 120 } }}
                            sx={inputSx}
                        />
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
                    Apply
                </Button>
            </DialogActions>
        </Dialog>
    );
}
