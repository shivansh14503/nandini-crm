'use client';

import { useState, type KeyboardEvent } from 'react';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import { Box, Drawer, IconButton, InputAdornment, TextField, useMediaQuery, useTheme } from '@mui/material';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { useRegisterRightPanel } from '@/components/layout/rightPanelStore';
import { useWidgetLibrary } from '@/hooks/queries/useDashboards';
import { FLOAT_INSET, GLASS_RADIUS, GLASS_SHADOW } from '@/theme/glass';
import { MAX_WIDGETS, sourceKey, type LibraryWidget, type WidgetDto } from '@/types/dashboard.types';
import { pillFieldSx } from '../../filters/pill';
import { dash, ellipsis, HOVER, plainButton, stillSx, tint, tnum, type } from '../../kit/dash';
import { EmptyNote, FailNote, Ghost } from '../../kit/States';
import { defaultView, newWidget, REPORT_GROUPS, reportKindText, reportOf, useReportOptions, type ReportOption } from './reportOptions';
import { panelColor, panelShape, WidgetShape, type Shape } from './WidgetShape';

/** How wide it is beside the board. */
const WIDTH = 384;
/** What the board gives up at its right for it: the page is centred, so on a very wide window there is room to spare. */
export const BESIDE_LIBRARY = `max(0px, min(50vw, 844px) - 50vw + ${WIDTH + 4}px)`;

/** Something that can be put on a dashboard. */
interface Entry {
    key: string;
    name: string;
    /** What it shows, in one line. */
    line: string;
    shape: Shape;
    color: string;
    /** A panel is on a dashboard once; a report can be shown in several ways. */
    once: boolean;
    make: () => WidgetDto;
}

const panelEntry = (panel: LibraryWidget): Entry => {
    const source = { kind: 'builtin', widgetKey: panel.key } as const;
    return {
        key: sourceKey(source),
        name: panel.name,
        line: panel.description,
        shape: panelShape(panel.key),
        color: panelColor(panel.key),
        once: true,
        make: () => newWidget({ source, view: 'list', size: panel.defaultSize, report: null, builtin: panel }),
    };
};

const reportEntry = (option: ReportOption): Entry => ({
    key: option.key,
    name: option.name,
    line: reportKindText(option),
    shape: option.shape ?? (option.kind === 'table' ? 'table' : 'number'),
    color: dash.accent,
    once: false,
    make: () => newWidget({ source: option.source, view: defaultView(option), size: 'medium', report: reportOf(option), builtin: null }),
});

/** The panels under the headings the server gives them, in its order. */
function panelGroups(panels: readonly LibraryWidget[]) {
    const groups = new Map<string, Entry[]>();
    for (const panel of panels) groups.set(panel.category, [...(groups.get(panel.category) ?? []), panelEntry(panel)]);
    return [...groups].map(([name, entries]) => ({ name, entries }));
}

export interface WidgetLibraryProps {
    /** What is on the dashboard already. */
    widgets: readonly WidgetDto[];
    /** It stands beside the board instead of over it. */
    docked: boolean;
    onAdd: (widget: WidgetDto) => void;
    onClose: () => void;
}

/**
 * Everything that can go on a dashboard, in one list with a search: the panels of the fixed screens, then the standard
 * and the saved reports. A press adds one at the end of the board. On a wide screen the list is docked beside the board,
 * where each one can be seen landing; on a narrower one it slides over it, on a phone from the bottom.
 */
export function WidgetLibrary({ widgets, docked, onAdd, onClose }: WidgetLibraryProps) {
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    // With a keyboard one types at once; on a touch screen its own keyboard would cover half of the list.
    const keyboard = useMediaQuery('(pointer: fine)');
    const [query, setQuery] = useState('');
    const panels = useWidgetLibrary();
    const reports = useReportOptions();
    useRegisterRightPanel(docked, WIDTH);

    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = ({ name, line }: Entry, group: string) => words.every((word) => `${name} ${line} ${group}`.toLowerCase().includes(word));
    const groups = [...panelGroups(panels.data ?? []), ...REPORT_GROUPS.map((name) => ({ name, entries: reports.options.filter(({ group }) => group === name).map(reportEntry) }))]
        .map(({ name, entries }) => ({ name, entries: entries.filter((entry) => found(entry, name)) }))
        .filter(({ entries }) => entries.length > 0);
    const reading = panels.isLoading || reports.loading;
    const failed = !reading && ((panels.isError && !panels.data) || reports.failed);
    const there = new Set(widgets.map(({ source }) => sourceKey(source)));
    const full = widgets.length >= MAX_WIDGETS;

    return (
        <Drawer
            open
            variant={docked ? 'persistent' : 'temporary'}
            anchor={phone ? 'bottom' : 'right'}
            onClose={onClose}
            slotProps={{
                paper: {
                    role: 'dialog',
                    'aria-label': 'Add widgets',
                    onKeyDown: (event: KeyboardEvent) => {
                        if (event.key !== 'Escape') return;
                        event.stopPropagation();
                        if (query) setQuery('');
                        else onClose();
                    },
                    sx: {
                        backgroundColor: dash.card,
                        backgroundImage: 'none',
                        display: 'flex',
                        flexDirection: 'column',
                        ...(docked
                            ? { width: WIDTH, top: FLOAT_INSET, right: FLOAT_INSET, height: `calc(100% - ${FLOAT_INSET * 2}px)`, borderRadius: GLASS_RADIUS, border: `1px solid ${dash.line}`, boxShadow: GLASS_SHADOW }
                            : phone
                              ? { height: '92dvh', borderRadius: '18px 18px 0 0' }
                              : { width: 'min(420px, calc(100vw - 48px))' }),
                    },
                },
            }}
        >
            <Box sx={{ px: { xs: '16px', md: '20px' }, pt: '16px', pb: '12px', display: 'grid', gap: '12px', borderBottom: `1px solid ${dash.line}` }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Box component="h2" sx={{ m: 0, ...type.title }}>
                        Add widgets
                    </Box>
                    <Box aria-live="polite" sx={{ ...type.label, ...tnum, color: full ? dash.warnText : dash.muted, fontWeight: full ? 600 : 400 }}>
                        {widgets.length} of {MAX_WIDGETS}
                    </Box>
                    <IconButton onClick={onClose} aria-label="Close" sx={{ width: 40, height: 40, my: '-6px', ml: 'auto', mr: '-8px', color: dash.muted, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}>
                        <CloseIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                </Box>
                <TextField
                    size="small"
                    fullWidth
                    autoFocus={keyboard}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search"
                    sx={{ ...pillFieldSx, '& input': { fontWeight: 500 } }}
                    slotProps={{
                        htmlInput: { 'aria-label': 'Search widgets and reports' },
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchIcon sx={{ fontSize: 18 }} />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
            </Box>
            <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', px: { xs: '6px', md: '10px' }, pt: '4px', pb: '16px' }}>
                {groups.map(({ name, entries }) => (
                    <Box key={name} component="section" aria-label={name}>
                        <Box component="h3" sx={{ m: 0, px: '10px', pt: '16px', pb: '6px', ...type.small, fontWeight: 600, ...sectionTitleCaseSx }}>
                            {name}
                        </Box>
                        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                            {entries.map((entry) => (
                                <EntryRow key={entry.key} entry={entry} added={there.has(entry.key)} full={full} onAdd={() => onAdd(entry.make())} />
                            ))}
                        </Box>
                    </Box>
                ))}
                {reading &&
                    Array.from({ length: groups.length ? 3 : 8 }, (_, i) => (
                        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '12px', height: 56, px: '10px' }}>
                            <Ghost sx={{ width: 44, height: 34 }} />
                            <Ghost sx={{ height: 12, width: `${52 - ((i * 13) % 24)}%` }} />
                        </Box>
                    ))}
                {failed && (
                    <Box sx={{ px: '10px', pt: '16px' }}>
                        <FailNote
                            onRetry={() => {
                                if (panels.isError) void panels.refetch();
                                reports.retry();
                            }}
                        >
                            Couldn’t read the whole list.
                        </FailNote>
                    </Box>
                )}
                {!reading && !failed && groups.length === 0 && <EmptyNote Icon={SearchOffIcon} title={`No results for “${query.trim()}”`} />}
                {!reading && !failed && words.length === 0 && !reports.options.some(({ group }) => group === 'Saved reports') && <Box sx={{ ...type.small, px: '10px', pt: '18px' }}>Reports you save show here too</Box>}
            </Box>
        </Drawer>
    );
}

interface EntryRowProps {
    entry: Entry;
    /** It is on the dashboard already. */
    added: boolean;
    full: boolean;
    onAdd: () => void;
}

/** One thing to add; the whole row is the button. */
function EntryRow({ entry: { name, line, shape, color, once }, added, full, onAdd }: EntryRowProps) {
    const there = added && once;
    const off = there || full;
    return (
        <Box component="li">
            <Box
                component="button"
                type="button"
                // Not `disabled`: it keeps its tooltip, and the focus after a press.
                aria-disabled={off || undefined}
                aria-label={there ? `${name} is on the dashboard` : added ? `Add ${name} again` : `Add ${name}`}
                data-tip={full && !there ? `Full\nA dashboard holds ${MAX_WIDGETS} widgets at most` : `${name}\n${line}`}
                onClick={off ? undefined : onAdd}
                sx={{
                    ...plainButton,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    width: '100%',
                    minHeight: 56,
                    px: '10px',
                    py: '6px',
                    borderRadius: '10px',
                    textAlign: 'left',
                    transition: `background-color ${HOVER}`,
                    ...(off ? { cursor: 'default' } : { '&:hover': { backgroundColor: tint(dash.accent, 6) }, '&:hover .add': { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 14) } }),
                    ...stillSx,
                }}
            >
                <Box component="span" sx={{ width: 44, height: 34, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: '9px', backgroundColor: dash.soft, opacity: off ? 0.55 : 1 }}>
                    <WidgetShape shape={shape} color={color} sx={{ width: 28, height: 19 }} />
                </Box>
                <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'grid' }}>
                    <Box component="span" sx={{ ...type.body, ...ellipsis, fontWeight: 500, color: off ? dash.muted : dash.ink }}>
                        {name}
                    </Box>
                    <Box component="span" sx={{ ...type.small, ...ellipsis }}>
                        {line}
                    </Box>
                </Box>
                <Box
                    component="span"
                    className="add"
                    sx={{
                        flexShrink: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        height: 28,
                        px: there ? '4px' : '10px',
                        borderRadius: '8px',
                        fontSize: '0.8125rem',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        transition: `background-color ${HOVER}`,
                        ...(off ? { color: dash.muted } : { color: dash.accentText, backgroundColor: tint(dash.accent, 9) }),
                    }}
                >
                    {there && <CheckIcon sx={{ fontSize: 15 }} />}
                    {there ? 'Added' : added ? 'Add again' : 'Add'}
                </Box>
            </Box>
        </Box>
    );
}
