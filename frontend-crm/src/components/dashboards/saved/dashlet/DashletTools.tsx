'use client';

import { useCallback, useMemo, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { hashKey, notifyManager, useIsFetching, useQueryClient, type QueryKey } from '@tanstack/react-query';
import Link from 'next/link';
import type { SvgIconComponent } from '@mui/icons-material';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import OpenWithIcon from '@mui/icons-material/OpenWith';
import RefreshIcon from '@mui/icons-material/Refresh';
import ScheduleIcon from '@mui/icons-material/Schedule';
import { Box, Menu, MenuItem } from '@mui/material';
import { REPORT_EXPORT_FORMATS, reportExportMessage } from '@/components/reports/ReportExportMenu';
import { ROUTES } from '@/config/constants';
import { askFresh } from '@/hooks/queries/dashboardKeys';
import { useDashboards } from '@/hooks/queries/useDashboards';
import { usePermissions } from '@/hooks/usePermissions';
import { dashboardService } from '@/services/dashboard.service';
import type { ReportExportFormat } from '@/services/report.service';
import { isReportSource, runsDefinition, WIDGET_SIZES, type DashboardFilters, type WidgetDto, type WidgetSize } from '@/types/dashboard.types';
import { saveBlob } from '@/utils/csvExport';
import { useBusinessToday } from '@/utils/userAvailability';
import { dash, HOVER, plainButton, pressedSx, stillSx, tint, type, type Sx } from '../../kit/dash';
import { failureText } from '../../kit/failureText';
import { useDesk } from '../../records/desk';
import { clockText } from '../../shell/PagePills';
import { WidthPicture } from '../board/WidthPicture';
import { widgetName } from '../widgetFace';
import { readsOf, runOf } from './asks';
import { DashletTimeMenu } from './DashletTimeMenu';
import { timeOf } from './time';

/** What can be done with a dashlet where it stands. */
export interface DashletActions {
    onEdit: () => void;
    /** Changes something about it at once. */
    onSet: (part: Partial<WidgetDto>) => void;
    onResize: (size: WidgetSize) => void;
    onDuplicate: () => void;
    /** Starts arranging the board. */
    onMove: () => void;
    /** `byKey`: from the keyboard, whose focus goes with the card. */
    onRemove: (byKey: boolean) => void;
}

/** Under this width of its card a dashlet's tools are in its menu. */
const NARROW = 420;

const toolSx: Sx = {
    ...plainButton,
    display: 'inline-grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 30,
    height: 32,
    borderRadius: '8px',
    color: dash.muted,
    transition: `background-color ${HOVER}, color ${HOVER}`,
    '&:hover, &[aria-expanded="true"]': { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 10) },
    '@media (pointer: coarse)': { width: 38, height: 38 },
    ...stillSx,
};

export interface DashletToolsProps {
    widget: WidgetDto;
    page: DashboardFilters | null;
    /** Null: the viewer can only refresh it. */
    actions: DashletActions | null;
    /** It was set by an admin for everyone in the role. */
    kept?: boolean;
}

/**
 * Refresh, Edit and More at the right end of a dashlet's heading: quiet until the card is looked at, always there on a touch
 * screen, all in one menu on a narrow card. A wall has none of them.
 */
export function DashletTools({ widget, page, actions, kept = false }: DashletToolsProps) {
    const today = useBusinessToday();
    const name = widgetName(widget);
    const [menu, setMenu] = useState<HTMLElement | null>(null);
    const [timeAt, setTimeAt] = useState<HTMLElement | null>(null);
    const { refresh, reading, readAt } = useDashletRefresh(widget, page);
    const time = actions && timeOf(widget, page, today);
    const updated = readAt ? `Updated ${clockText(readAt)}` : '';
    return (
        <Box
            data-press
            sx={{
                display: 'flex',
                alignItems: 'center',
                flexShrink: 0,
                height: 32,
                mr: '-8px',
                opacity: 0.5,
                transition: `opacity ${HOVER}`,
                '[data-cell]:hover &, [data-cell]:focus-within &, &:has([aria-expanded="true"])': { opacity: 1 },
                '@media (hover: none)': { opacity: 1 },
                ...stillSx,
            }}
        >
            <Box sx={{ display: 'contents', [`@container dashlet (max-width: ${NARROW - 1}px)`]: { display: 'none' } }}>
                <Box component="button" type="button" aria-label={`Refresh ${name}`} aria-busy={reading} data-tip={['Refresh', updated].filter(Boolean).join('\n')} onClick={refresh} sx={toolSx}>
                    <Turning on={reading} />
                </Box>
                {actions && (
                    <Box component="button" type="button" aria-label={`Edit ${name}`} data-tip="Edit" onClick={actions.onEdit} sx={toolSx}>
                        <EditOutlinedIcon sx={{ fontSize: 17 }} />
                    </Box>
                )}
            </Box>
            {kept && (
                <Box role="img" tabIndex={0} aria-label={`${name} is set by your role`} data-tip={'Set by your role\nYou can move and resize it'} sx={{ ...toolSx, cursor: 'default', '&:hover': {} }}>
                    <LockOutlinedIcon sx={{ fontSize: 16 }} />
                </Box>
            )}
            <Box component="button" type="button" aria-haspopup="menu" aria-expanded={Boolean(menu)} aria-label={`More for ${name}`} data-tip="More" onClick={(event) => setMenu(event.currentTarget)} sx={toolSx}>
                <MoreHorizIcon sx={{ fontSize: 19 }} />
            </Box>
            <Menu
                anchorEl={menu}
                open={Boolean(menu)}
                onClose={() => setMenu(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: '4px', minWidth: 214, borderRadius: '12px', boxShadow: dash.shadowPop } } }}
            >
                {menu && moreRows({ widget, page, name, updated, actions, hasTime: Boolean(time), onRefresh: refresh, onTime: () => setTimeAt(menu), onClose: () => setMenu(null) })}
            </Menu>
            {actions && <DashletTimeMenu widget={widget} page={page} anchor={timeAt} onSet={actions.onSet} onClose={() => setTimeAt(null)} />}
        </Box>
    );
}

/** The refresh icon; it turns while what somebody asked for is being read. */
const Turning = ({ on }: { on: boolean }) => (
    <RefreshIcon sx={{ fontSize: 18, ...(on ? { animation: 'dashlet-turn 800ms linear infinite', '@keyframes dashlet-turn': { to: { transform: 'rotate(360deg)' } }, '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.4 } } : {}) }} />
);

/** Reads one dashlet again, past the server's cache. */
function useDashletRefresh(widget: WidgetDto, page: DashboardFilters | null) {
    const queryClient = useQueryClient();
    const team = Boolean(useDashboards().data?.screens.some(({ key }) => key === 'team'));
    const keys = readsOf(widget, page, team);
    const hashes = JSON.stringify(keys.map((key) => hashKey(key)));
    const mine = useMemo(() => new Set(JSON.parse(hashes) as string[]), [hashes]);
    const [asked, setAsked] = useState(false);
    // The page reads itself again now and then: only what was asked for here turns the icon.
    const reading = useIsFetching({ predicate: ({ queryHash }) => mine.has(queryHash) }) > 0 && asked;
    const refresh = () => {
        setAsked(true);
        void Promise.all(
            keys.map((key: QueryKey) => {
                askFresh(key);
                return queryClient.refetchQueries({ queryKey: key, exact: true });
            }),
        ).finally(() => setAsked(false));
    };
    return { refresh, reading, readAt: useReadAt(mine) };
}

/** When the dashlet's numbers were read (ms); 0 before. */
function useReadAt(hashes: ReadonlySet<string>): number {
    const cache = useQueryClient().getQueryCache();
    return useSyncExternalStore(
        useCallback((changed: () => void) => cache.subscribe(notifyManager.batchCalls(changed)), [cache]),
        () => {
            const read = [...hashes].flatMap((hash) => cache.get(hash)?.state.dataUpdatedAt || []);
            return read.length ? Math.min(...read) : 0;
        },
        () => 0,
    );
}

interface MoreRowsProps {
    widget: WidgetDto;
    page: DashboardFilters | null;
    name: string;
    updated: string;
    actions: DashletActions | null;
    hasTime: boolean;
    onRefresh: () => void;
    onTime: () => void;
    onClose: () => void;
}

/** What the menu holds. A list, not a component: a menu hands its rows their focus itself. */
function moreRows({ widget, page, name, updated, actions, hasTime, onRefresh, onTime, onClose }: MoreRowsProps): ReactNode[] {
    const { source, report } = widget;
    const then = (run: (event: MouseEvent) => void) => (event: MouseEvent) => {
        onClose();
        run(event);
    };
    return [
        <Row key="refresh" Icon={RefreshIcon} label="Refresh" note={updated.replace('Updated ', '')} onClick={then(onRefresh)} />,
        ...(actions ? [<Row key="edit" Icon={EditOutlinedIcon} label="Edit" onClick={then(actions.onEdit)} />] : []),
        ...(actions && hasTime ? [<Row key="time" Icon={ScheduleIcon} label="Time…" onClick={then(onTime)} />] : []),
        ...(actions && !widget.under ? [<Widths key="widths" value={widget.size} onPick={(size) => (onClose(), actions.onResize(size))} />] : []),
        ...(isReportSource(source) && report ? [<Row key="report" Icon={OpenInNewIcon} label="Open the report" href={source.kind === 'standard' ? ROUTES.REPORT_STANDARD(source.reportId) : ROUTES.REPORT_DETAIL(source.reportId)} apart />] : []),
        ...(runsDefinition(source) && report ? [<ExportRows key="export" widget={widget} page={page} name={name} apart={!isReportSource(source)} onClose={onClose} />] : []),
        ...(actions
            ? [
                  <Row key="copy" Icon={ContentCopyOutlinedIcon} label="Duplicate" onClick={then(actions.onDuplicate)} apart />,
                  <Row key="move" Icon={OpenWithIcon} label="Move" onClick={then(actions.onMove)} />,
                  // A press of Enter or Space is a click without a pointer behind it.
                  <Row key="remove" Icon={CloseIcon} label="Remove" danger onClick={then((event) => actions.onRemove(event.detail === 0))} />,
              ]
            : []),
    ];
}

/** What it shows as a file: every record of it, for the same people and days. */
function ExportRows({ widget, page, name, apart, onClose, ...rest }: { widget: WidgetDto; page: DashboardFilters | null; name: string; apart: boolean; onClose: () => void }) {
    const desk = useDesk();
    const { can } = usePermissions();
    const { report } = widget;
    const ask = runOf(widget, page);
    if (!report || !ask || !can(report.module, 'export')) return null;
    const exportAs = async (format: ReportExportFormat) => {
        onClose();
        const { source, view, people, period, ownPeriod, followsPeriod, periodField } = ask;
        try {
            desk.say(`Exporting ${name}…`);
            const file = await dashboardService.exportWidget({ source, view, people, period, ownPeriod, followsPeriod, periodField, format, name });
            if (file.rows === 0) return desk.say('No records here, so there is nothing to export.');
            saveBlob(file.blob, file.fileName);
            const { message } = reportExportMessage(report.kind === 'table' && view !== 'chart' ? 'table' : 'summary', format, file);
            desk.say(message);
        } catch (error) {
            desk.say(failureText(error, 'Couldn’t export it. Try again.'), true);
        }
    };
    return (
        <Box component="li" role="none" {...rest} sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 38, px: '16px', ...(apart ? apartSx : {}) }}>
            <Box component="span" sx={{ width: 24, mr: '8px', display: 'inline-grid', placeItems: 'center', color: dash.muted }}>
                <FileDownloadOutlinedIcon sx={{ fontSize: 18 }} />
            </Box>
            {REPORT_EXPORT_FORMATS.map(({ format }) => (
                <Box key={format} component="button" type="button" role="menuitem" tabIndex={0} aria-label={`Export ${name} as ${FORMATS[format]}`} onClick={() => void exportAs(format)} sx={{ ...plainButton, px: '8px', height: 30, borderRadius: '8px', ...type.label, fontWeight: 500, color: dash.ink, '&:hover': { backgroundColor: tint(dash.accent, 9), color: 'var(--crm-text-blue-700)' }, '@media (pointer: coarse)': { height: 38 } }}>
                    {FORMATS[format]}
                </Box>
            ))}
        </Box>
    );
}
const FORMATS: Readonly<Record<ReportExportFormat, string>> = { xlsx: 'Excel', csv: 'CSV', pdf: 'PDF' };

const apartSx: Sx = { borderTop: `1px solid ${dash.line}`, mt: '5px', pt: '5px' };

interface RowProps {
    Icon: SvgIconComponent;
    label: string;
    note?: string;
    href?: string;
    danger?: boolean;
    /** A hairline before it: another kind of action. */
    apart?: boolean;
    onClick?: (event: MouseEvent) => void;
}

/** A row of the menu. The menu hands its items their focus through props it adds, so these are passed on. */
function Row({ Icon, label, note, href, danger = false, apart = false, ...rest }: RowProps) {
    return (
        <MenuItem {...rest} {...(href ? { component: Link, href } : {})} sx={{ minHeight: 38, gap: '12px', fontSize: '0.8125rem', ...(danger ? { color: 'var(--mui-palette-error-main)' } : {}), ...(apart ? apartSx : {}) }}>
            <Box component="span" sx={{ width: 24, display: 'inline-grid', placeItems: 'center', color: danger ? 'inherit' : dash.muted }}>
                <Icon sx={{ fontSize: 18 }} />
            </Box>
            <Box component="span" sx={{ flex: 1 }}>
                {label}
            </Box>
            {note && <Box component="span" sx={type.small}>{note}</Box>}
        </MenuItem>
    );
}

/** The four widths side by side, as pictures. */
function Widths({ value, onPick, ...rest }: { value: WidgetSize; onPick: (size: WidgetSize) => void }) {
    return (
        <Box component="li" role="none" {...rest} sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 40, px: '16px' }}>
            <Box component="span" sx={{ ...type.label, flex: 1, pl: '36px', color: dash.ink }}>
                Width
            </Box>
            {WIDGET_SIZES.map((size) => {
                const on = size.value === value;
                return (
                    <Box
                        key={size.value}
                        component="button"
                        type="button"
                        role="menuitemradio"
                        aria-checked={on}
                        tabIndex={0}
                        aria-label={size.label}
                        data-tip={size.label}
                        onClick={() => onPick(size.value)}
                        sx={{ ...plainButton, width: 30, height: 30, display: 'inline-grid', placeItems: 'center', borderRadius: '8px', color: on ? dash.accentText : dash.muted, ...(on ? pressedSx() : { '&:hover': { backgroundColor: tint(dash.accent, 9), color: 'var(--crm-text-blue-700)' } }), '@media (pointer: coarse)': { width: 38, height: 38 } }}
                    >
                        <WidthPicture size={size.value} height={14} />
                    </Box>
                );
            })}
        </Box>
    );
}
