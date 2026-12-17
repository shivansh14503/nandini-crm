'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, CircularProgress, Drawer, IconButton, InputAdornment, TextField, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import { useWidgetLibrary } from '@/hooks/queries/useDashboards';
import { getModuleColor, moduleKeyFrom } from '@/theme/moduleColors';
import { MAX_WIDGETS, sourceKey, type LibraryWidget, type WidgetDto } from '@/types/dashboard.types';
import { reportModuleColorKey, reportModuleLabel } from '@/types/report.types';
import { defaultView, newWidgetId, reportOf, useReportOptions, type ReportOption } from './reportOptions';

/**
 * The widget library (CRM-594): everything that can go on a dashboard, in one searchable panel (a bottom sheet on a
 * phone). Built-in widgets come first, under the headings the server lists them by, then the standard reports and
 * the saved reports the user can open. Add puts the widget at the end of the dashboard; it is moved, resized and
 * changed there.
 */

interface Entry {
    key: string;
    name: string;
    description: string;
    dot: string;
    /** A built-in widget shows once; a report can be shown several ways. */
    once: boolean;
    make: () => WidgetDto;
}

const ACCENT_DOT = 'var(--mui-palette-primary-main)';

const builtInEntry = (widget: LibraryWidget): Entry => {
    const source = { kind: 'builtin', widgetKey: widget.key } as const;
    const moduleKey = moduleKeyFrom(widget.module ?? undefined);
    return {
        key: sourceKey(source),
        name: widget.name,
        description: widget.description,
        dot: moduleKey ? getModuleColor(moduleKey).main : ACCENT_DOT,
        once: true,
        make: () => ({ id: newWidgetId(), source, view: 'list', title: null, size: widget.defaultSize, followsPeriod: true, periodField: null, locked: false, report: null, builtin: widget }),
    };
};

const reportEntry = (option: ReportOption): Entry => ({
    key: option.key,
    name: option.name,
    description: `${reportModuleLabel(option.module)} · ${option.kind === 'summary' ? 'Summary' : 'Table'} report`,
    dot: getModuleColor(reportModuleColorKey(option.module)).main,
    once: false,
    make: () => ({ id: newWidgetId(), source: option.source, view: defaultView(option), title: null, size: 'medium', followsPeriod: true, periodField: null, locked: false, report: reportOf(option), builtin: null }),
});

function EntryRow({ entry, onDashboard, full, onAdd }: { entry: Entry; onDashboard: boolean; full: boolean; onAdd: () => void }) {
    const added = entry.once && onDashboard;
    return (
        <Box role="listitem" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.25, py: 1, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: entry.dot }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{entry.name}</Typography>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', overflowWrap: 'anywhere' }}>{entry.description}</Typography>
            </Box>
            <Tooltip title={added ? '' : full ? `A dashboard can hold at most ${MAX_WIDGETS} widgets.` : ''}>
                <span>
                    <Button
                        variant="outlined"
                        size="small"
                        disabled={added || full}
                        startIcon={added ? <CheckRoundedIcon sx={{ fontSize: 16 }} /> : <AddRoundedIcon sx={{ fontSize: 16 }} />}
                        onClick={onAdd}
                        aria-label={added ? `${entry.name} is on the dashboard` : `Add ${entry.name}`}
                        sx={{ ...secondaryButtonSx, minHeight: 36, whiteSpace: 'nowrap' }}
                    >
                        {added ? 'Added' : onDashboard ? 'Add again' : 'Add'}
                    </Button>
                </span>
            </Tooltip>
        </Box>
    );
}

export function WidgetLibraryDrawer({ open, widgets, onAdd, onClose }: { open: boolean; widgets: WidgetDto[]; onAdd: (widget: WidgetDto) => void; onClose: () => void }) {
    const theme = useTheme();
    const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
    const library = useWidgetLibrary(open);
    const reports = useReportOptions();
    const [query, setQuery] = useState('');

    const groups = useMemo(() => {
        const list: { label: string; entries: Entry[] }[] = [];
        for (const widget of library.data ?? []) {
            const group = list.find((g) => g.label === widget.category) ?? list[list.push({ label: widget.category, entries: [] }) - 1];
            group.entries.push(builtInEntry(widget));
        }
        for (const label of ['Standard reports', 'Saved reports'] as const) {
            list.push({ label, entries: reports.options.filter((o) => o.group === label).map(reportEntry) });
        }
        const text = query.trim().toLowerCase();
        return list
            .map((group) => ({ ...group, entries: text ? group.entries.filter((e) => `${e.name} ${e.description}`.toLowerCase().includes(text)) : group.entries }))
            .filter((group) => group.entries.length > 0);
    }, [library.data, reports.options, query]);

    const onDashboard = useMemo(() => new Set(widgets.map((w) => sourceKey(w.source))), [widgets]);
    const full = widgets.length >= MAX_WIDGETS;
    const loading = library.isLoading || reports.loading;

    return (
        <Drawer
            anchor={isPhone ? 'bottom' : 'right'}
            open={open}
            onClose={onClose}
            slotProps={{
                paper: {
                    sx: {
                        width: isPhone ? '100%' : 'min(460px, calc(100vw - 32px))',
                        height: isPhone ? '88dvh' : '100%',
                        borderRadius: isPhone ? '16px 16px 0 0' : 0,
                        backgroundColor: 'var(--mui-palette-background-subtle)',
                        backgroundImage: 'none',
                        display: 'flex',
                        flexDirection: 'column',
                    },
                },
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.5, borderBottom: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                        Widget library
                    </Typography>
                    <Typography sx={hintSx}>
                        {widgets.length} of {MAX_WIDGETS} widgets on this dashboard
                    </Typography>
                </Box>
                <IconButton
                    onClick={onClose}
                    aria-label="Close the widget library"
                    sx={{ width: 40, height: 40, borderRadius: '8px', color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}
                >
                    <CloseRoundedIcon />
                </IconButton>
            </Box>
            <Box sx={{ px: 2, pt: 1.5 }}>
                <TextField
                    fullWidth
                    size="small"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search widgets and reports"
                    sx={inputSx}
                    slotProps={{
                        htmlInput: { 'aria-label': 'Search widgets and reports' },
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
            </Box>
            <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, py: 1.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {loading && groups.length === 0 && (
                    <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                        <CircularProgress size={22} aria-label="Loading" />
                    </Box>
                )}
                {!loading && groups.length === 0 && <Typography sx={{ ...hintSx, py: 3, textAlign: 'center' }}>{query.trim() ? `No results for "${query.trim()}"` : 'Nothing to add yet.'}</Typography>}
                {groups.map((group) => (
                    <Box key={group.label} component="section" aria-label={group.label} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                        <Typography component="h3" sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', ...sectionTitleCaseSx }}>
                            {group.label}
                        </Typography>
                        <Box role="list" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                            {group.entries.map((entry) => (
                                <EntryRow key={entry.key} entry={entry} onDashboard={onDashboard.has(entry.key)} full={full} onAdd={() => onAdd(entry.make())} />
                            ))}
                        </Box>
                    </Box>
                ))}
                {!loading && !query.trim() && !reports.options.some((o) => o.group === 'Saved reports') && (
                    <Typography sx={hintSx}>Reports you save on the Reports page show here too, ready to add.</Typography>
                )}
            </Box>
        </Drawer>
    );
}
