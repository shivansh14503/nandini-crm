'use client';

import { useEffect, useState, type ReactNode } from 'react';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import { Box, InputAdornment, TextField, useMediaQuery } from '@mui/material';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { useWidgetLibrary } from '@/hooks/queries/useDashboards';
import { MAX_WIDGETS, sourceKey, type BuiltInWidgetKey, type LibraryWidget, type PeriodPreset, type WidgetDto } from '@/types/dashboard.types';
import { presetLabel } from '../../filters/dashboardFilters';
import { pillFieldSx } from '../../filters/pill';
import { dash, ellipsis, HOVER, plainButton, srOnly, stillSx, tint, tnum, type } from '../../kit/dash';
import { EmptyNote, FailNote, Ghost } from '../../kit/States';
import { useOwnModules } from '../edit/newDashlet';
import { SidePanel } from '../edit/SidePanel';
import { defaultView, newWidget, REPORT_GROUPS, reportKindText, reportOf, useReportOptions, type ReportOption } from './reportOptions';
import { panelColor, panelShape, WidgetShape, type Shape } from './WidgetShape';

/** Something that can be put on a dashboard, any number of times: each can have its own time, people and name. */
interface Entry {
    key: string;
    name: string;
    /** What it shows, in a sentence. */
    line: string;
    shape: Shape;
    color: string;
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
        make: () => newWidget({ source, view: 'list', size: panel.defaultSize, report: null, builtin: panel }),
    };
};

const reportEntry = (option: ReportOption): Entry => ({
    key: option.key,
    name: option.name,
    line: reportKindText(option),
    shape: option.shape ?? (option.kind === 'table' ? 'table' : 'number'),
    color: dash.accent,
    make: () => newWidget({ source: option.source, view: defaultView(option), report: reportOf(option), builtin: null }),
});

/** The dashlet that shows other days than today, too; and the days it is offered with, ready to add. */
const PLANNER: BuiltInWidgetKey = 'today-queue';
const PLANNED: readonly { preset: PeriodPreset; line: string }[] = [
    { preset: 'tomorrow', line: 'Tomorrow’s calls, meetings and follow-ups of yours, and what is due then.' },
    { preset: 'next_7_days', line: 'The next 7 days, day by day: your calls, meetings and follow-ups.' },
];
const plannedEntries = (panel: LibraryWidget): Entry[] =>
    PLANNED.map(({ preset, line }) => {
        const entry = panelEntry(panel);
        return { ...entry, key: `${entry.key}:${preset}`, name: presetLabel(preset), line, make: () => ({ ...entry.make(), period: { preset } }) };
    });

/** The panels under the headings the server gives them, in its order. */
function panelGroups(panels: readonly LibraryWidget[]) {
    const groups = new Map<string, Entry[]>();
    for (const panel of panels) groups.set(panel.category, [...(groups.get(panel.category) ?? []), panelEntry(panel), ...(panel.key === PLANNER ? plannedEntries(panel) : [])]);
    return [...groups].map(([name, entries]) => ({ name, entries }));
}

const NEW = { name: 'New dashlet', line: 'Your own columns, conditions and time' } as const;

export interface WidgetLibraryProps {
    /** What is on the dashboard already. */
    widgets: readonly WidgetDto[];
    /** It stands beside the board instead of over it. */
    docked: boolean;
    onAdd: (widget: WidgetDto) => void;
    /** Starts a dashlet of the viewer's own. */
    onNew: () => void;
    onClose: () => void;
}

/**
 * Everything that can go on a dashboard, in one list with a search: a dashlet of one's own to set up, the panels of the
 * built-in tabs, then the standard and the saved reports. A press adds one at the end of the board. On a wide screen the
 * list is docked beside the board, where each one can be seen landing; on a narrower one it slides over it, on a phone
 * from the bottom.
 */
export function WidgetLibrary({ widgets, docked, onAdd, onNew, onClose }: WidgetLibraryProps) {
    // With a keyboard one types at once; on a touch screen its own keyboard would cover half of the list.
    const keyboard = useMediaQuery('(pointer: fine)');
    const [query, setQuery] = useState('');
    const panels = useWidgetLibrary();
    const reports = useReportOptions();
    const ownModules = useOwnModules();

    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = (...texts: string[]) => words.every((word) => texts.join(' ').toLowerCase().includes(word));
    const groups = [...panelGroups(panels.data ?? []), ...REPORT_GROUPS.map((name) => ({ name, entries: reports.options.filter(({ group }) => group === name).map(reportEntry) }))]
        .map(({ name, entries }) => ({ name, entries: entries.filter((entry) => found(entry.name, entry.line, name)) }))
        .filter(({ entries }) => entries.length > 0);
    const makesOwn = ownModules.length > 0 && found(NEW.name, NEW.line);
    const reading = panels.isLoading || reports.loading;
    const failed = !reading && ((panels.isError && !panels.data) || reports.failed);
    const full = widgets.length >= MAX_WIDGETS;

    return (
        <SidePanel
            title="Add dashlets"
            aside={
                <Box aria-live="polite" sx={{ ...type.label, ...tnum, color: full ? dash.warnText : dash.muted, fontWeight: full ? 600 : 400 }}>
                    {widgets.length} of {MAX_WIDGETS}
                </Box>
            }
            top={
                <TextField
                    size="small"
                    fullWidth
                    autoFocus={keyboard}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search"
                    sx={{ ...pillFieldSx, '& input': { fontWeight: 500 } }}
                    slotProps={{
                        htmlInput: { 'aria-label': 'Search dashlets and reports' },
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchIcon sx={{ fontSize: 18 }} />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
            }
            docked={docked}
            onLeave={(byKey) => (byKey && query ? setQuery('') : onClose())}
            onClose={onClose}
        >
            <Box sx={{ px: { xs: '6px', md: '10px' }, pt: '4px', pb: '16px' }}>
                {makesOwn && (
                    <Box sx={{ pt: '8px' }}>
                        <EntryRow {...NEW} says={NEW.name} action="Start" full={full} onAdd={onNew} picture={<AddIcon sx={{ fontSize: 20, color: dash.accentText }} />} />
                    </Box>
                )}
                {groups.map(({ name, entries }) => (
                    <Box key={name} component="section" aria-label={name}>
                        <Box component="h3" sx={{ m: 0, px: '10px', pt: '16px', pb: '6px', ...type.small, fontWeight: 600, ...sectionTitleCaseSx }}>
                            {name}
                        </Box>
                        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                            {entries.map((entry) => (
                                <li key={entry.key}>
                                    <EntryRow
                                        name={entry.name}
                                        line={entry.line}
                                        says={`Add ${entry.name}`}
                                        action="Add"
                                        full={full}
                                        // Beside the board one sees it land; behind the list only this says that it did.
                                        done={docked ? undefined : 'Added'}
                                        onAdd={() => onAdd(entry.make())}
                                        picture={<WidgetShape shape={entry.shape} color={entry.color} sx={{ width: 28, height: 19 }} />}
                                    />
                                </li>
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
                {!reading && !failed && !makesOwn && groups.length === 0 && <EmptyNote Icon={SearchOffIcon} title={`No results for “${query.trim()}”`} />}
                {!reading && !failed && words.length === 0 && !reports.options.some(({ group }) => group === 'Saved reports') && <Box sx={{ ...type.small, px: '10px', pt: '18px' }}>Reports you save show here too</Box>}
            </Box>
        </SidePanel>
    );
}

interface EntryRowProps {
    name: string;
    line: string;
    /** What the row does, for screen readers. */
    says: string;
    action: string;
    picture: ReactNode;
    /** The dashboard holds as many as it can. */
    full: boolean;
    /** What the row says for a moment after a press. */
    done?: string;
    onAdd: () => void;
}

/** How long a row says that its dashlet was added. */
const SAID_MS = 1_600;

/** One thing to add; the whole row is the button. */
function EntryRow({ name, line, says, action, picture, full, done, onAdd }: EntryRowProps) {
    const [added, setAdded] = useState(0);
    useEffect(() => {
        if (!added) return;
        const timer = setTimeout(() => setAdded(0), SAID_MS);
        return () => clearTimeout(timer);
    }, [added]);
    const press = () => {
        if (done) setAdded(added + 1);
        onAdd();
    };
    return (
    <Box
        component="button"
        type="button"
        // Not `disabled`: it keeps its tooltip, and the focus after a press.
        aria-disabled={full || undefined}
        aria-label={says}
        data-tip={full ? `Full\nA dashboard holds ${MAX_WIDGETS} dashlets at most` : `${name}\n${line}`}
        onClick={full ? undefined : press}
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
            ...(full ? { cursor: 'default' } : { '&:hover': { backgroundColor: tint(dash.accent, 6) }, '&:hover .add': { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 14) } }),
            ...stillSx,
        }}
    >
        <Box component="span" sx={{ width: 44, height: 34, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: '9px', backgroundColor: dash.soft, opacity: full ? 0.55 : 1 }}>
            {picture}
        </Box>
        <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'grid' }}>
            <Box component="span" sx={{ ...type.body, ...ellipsis, fontWeight: 500, color: full ? dash.muted : dash.ink }}>
                {name}
            </Box>
            <Box component="span" sx={{ ...type.small, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>
                {line}
            </Box>
        </Box>
        <Box
            component="span"
            className="add"
            sx={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', height: 28, px: '10px', borderRadius: '8px', fontSize: '0.8125rem', fontWeight: 600, transition: `background-color ${HOVER}`, ...(full ? { color: dash.muted } : { color: dash.accentText, backgroundColor: tint(dash.accent, 9) }) }}
        >
            {added ? done : action}
        </Box>
        {done && (
            <Box component="span" role="status" sx={srOnly}>
                {added ? `${done}: ${name}` : ''}
            </Box>
        )}
    </Box>
    );
}
