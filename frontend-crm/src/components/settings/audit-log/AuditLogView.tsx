'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge as MuiBadge, Box, Button, ButtonBase, InputAdornment, MenuItem, Skeleton, TextField, Tooltip, Typography } from '@mui/material';
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import FilterListRoundedIcon from '@mui/icons-material/FilterListRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import LockPersonOutlinedIcon from '@mui/icons-material/LockPersonOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import GppMaybeOutlinedIcon from '@mui/icons-material/GppMaybeOutlined';
import { AppToast } from '@/components/common/AppToast';
import { ROUTES } from '@/config/constants';
import { useSecurityAlertSummary } from '@/hooks/queries/useSecurityAlerts';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { ActiveFilterChips, TableFilterModal, followsToday, useFilterController, type FilterCondition, type FilterCriteria } from '@/components/common/TableFilter';
import { TableSkeleton } from '@/components/common/skeletons';
import { EmptyState, errorMessage, inputSx, panelHeaderSx, PillTabs, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { auditAdminService } from '@/services/auditAdmin.service';
import { AuditEntriesTable } from './AuditEntriesTable';
import { AuditEventsChart, shortDate } from './AuditEventsChart';
import { AuditEntryDrawer } from './AuditEntryDrawer';
import { useAuditExport } from './AuditExportButton';
import { AuditIntegrityPanel } from './AuditIntegrityPanel';
import { AuditUserHeader } from './AuditUserHeader';
import { useAuditUsersList } from './AuditUsersList';
import { SecurityAlertDrawer } from './SecurityAlertDrawer';
import { useSecurityAlertsPanel } from './SecurityAlertsPanel';
import { AUDIT_FILTER_SCOPE, AUDIT_TABS, aggregateRange, criteriaToQuery, useAuditFilterFields, type AuditTab, type CategoryTab } from './auditLogFilter';
import { AUDIT_LOG_KEY } from './auditLogUi';
import { businessToday } from '@/utils/businessClock';
import { businessWallClock, fmtCount, useDisplayFormats } from '@/utils/formats';
import { useBusinessToday, useNewBusinessDay } from '@/utils/userAvailability';
import { addDays } from '@/utils/zonedTime';

const PAGE_SIZE = 50;

/** Quick date choices on the filter bar; each is the `time` condition of the applied filter. */
const DATE_CHOICES: { value: string; label: string }[] = [
    { value: 'all', label: 'All time' },
    { value: 'today', label: 'Today' },
    { value: 'yesterday', label: 'Yesterday' },
    { value: 'last_7_days', label: 'Last 7 days' },
    { value: 'last_30_days', label: 'Last 30 days' },
    { value: 'this_month', label: 'This month' },
    { value: 'between', label: 'Custom range…' },
];

/** The business-calendar day of an instant, as the API's `from` / `to` days. */
const dayOf = (iso: string) => (businessWallClock(iso) ?? iso).slice(0, 10);
/** A count in the company number grouping (Indian until it is changed). */
const count = (value: number) => fmtCount(value);

/** The summary's period (instants from the API) as calendar days: `21 Nov`, or `1 Nov – 21 Nov`. */
function periodLabel(fromIso: string, toIso: string): string {
    const [from, to] = [dayOf(fromIso), dayOf(toIso)];
    const multiYear = from.slice(0, 4) !== to.slice(0, 4);
    return from === to ? shortDate(from, multiYear) : `${shortDate(from, multiYear)} – ${shortDate(to, multiYear)}`;
}

function StatTile({
    label,
    value,
    hint,
    icon,
    alert,
    onClick,
    tooltip = 'Show these entries',
}: {
    label: string;
    /** undefined: loading; null: couldn't be loaded. */
    value: number | null | undefined;
    hint: string;
    icon: React.ReactNode;
    alert?: boolean;
    onClick?: () => void;
    tooltip?: string;
}) {
    const tile = (
        <ButtonBase
            onClick={onClick}
            disabled={!onClick}
            sx={{
                ...surfaceSx,
                p: 1.75,
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'flex-start',
                gap: 1.25,
                textAlign: 'left',
                width: '100%',
                transition: 'border-color 0.15s ease, background-color 0.15s ease',
                '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                '&.Mui-disabled': { opacity: 1 },
            }}
        >
            <Box
                sx={{
                    width: 34,
                    height: 34,
                    borderRadius: '9px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    '& svg': { fontSize: 19 },
                    ...(alert
                        ? { color: 'var(--crm-amber-700)', backgroundColor: 'var(--mui-palette-warning-soft)', border: '1px solid var(--mui-palette-warning-softBorder)' }
                        : { color: 'var(--crm-text-blue-600)', backgroundColor: 'var(--mui-palette-primary-soft)', border: '1px solid var(--mui-palette-primary-softBorder)' }),
                }}
            >
                {icon}
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
                {value === undefined ? (
                    <Skeleton width={48} height={30} />
                ) : (
                    <Typography sx={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--crm-slate-900)', lineHeight: 1.3 }}>{value === null ? '—' : count(value)}</Typography>
                )}
                <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-muted)' }}>{hint}</Typography>
            </Box>
        </ButtonBase>
    );
    return onClick ? <Tooltip title={tooltip}>{tile}</Tooltip> : tile;
}

/**
 * Admin › Audit Log: every change in the CRM, sign-ins and refused access, with who / when / where and before / after;
 * the Alerts tab lists security alerts (SEC-12).
 */
export function AuditLogView() {
    // Re-renders the page's counts (and its panels' counts) when the company number grouping changes.
    useDisplayFormats();
    const router = useRouter();
    const queryClient = useQueryClient();
    const { users } = useMasterData();
    const [tab, setTab] = useState<AuditTab>('all');
    /** Users tab: the user whose activity log is open (null: the list of users). */
    const [activeUser, setActiveUser] = useState<string | null>(null);
    /** Category of the open user's entries. */
    const [userCategory, setUserCategory] = useState<CategoryTab>('all');
    const [searchInput, setSearchInput] = useState('');
    const [q, setQ] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    /** Alerts tab: the security alert whose drawer is open. */
    const [alertId, setAlertId] = useState<number | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = useCallback((message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity }), []);

    // `?tab=alerts&alert=<id>` (the bell's security alert notifications): opens the Alerts tab and that alert, then the
    // link is taken off the address so the same notification opens it again later.
    const params = useSearchParams();
    const linkTab = params.get('tab');
    const linkAlert = params.get('alert');
    const link = linkTab === 'alerts' || linkAlert ? params.toString() : null;
    const [usedLink, setUsedLink] = useState<string | null>(null);
    if (link !== usedLink) {
        setUsedLink(link);
        if (link) {
            setTab('alerts');
            setActiveUser(null);
            setSelectedId(null);
            const id = Number(linkAlert);
            setAlertId(Number.isInteger(id) && id > 0 ? id : null);
        }
    }
    useEffect(() => {
        if (link) router.replace(ROUTES.AUDIT_LOG, { scroll: false });
    }, [link, router]);

    // `?requestId=<id>` (Admin › Data › Import history's "Audit log": an import's id is the request id of every entry it
    // wrote): the All tab filtered to that request; the filter is applied once the controller exists (below), then the
    // link is taken off the address.
    const linkRequestId = params.get('requestId');
    const [usedRequestLink, setUsedRequestLink] = useState<string | null>(null);
    if (linkRequestId !== usedRequestLink) {
        setUsedRequestLink(linkRequestId);
        if (linkRequestId) {
            setTab('all');
            setActiveUser(null);
            setSelectedId(null);
            setAlertId(null);
            setSearchInput('');
            setQ('');
        }
    }

    // `?user=<username>` (Admin › Users › Details' "Full log"): the Users tab with that user's activity log open, then
    // the link is taken off the address.
    const linkUser = params.get('user');
    const [usedUserLink, setUsedUserLink] = useState<string | null>(null);
    if (linkUser !== usedUserLink) {
        setUsedUserLink(linkUser);
        if (linkUser) {
            setTab('users');
            setActiveUser(linkUser);
            setUserCategory('all');
            setSelectedId(null);
            setAlertId(null);
            setSearchInput('');
            setQ('');
        }
    }
    useEffect(() => {
        if (linkUser) router.replace(ROUTES.AUDIT_LOG, { scroll: false });
    }, [linkUser, router]);

    // Search applies after a short pause in typing.
    useEffect(() => {
        const timer = setTimeout(() => setQ(searchInput.trim()), 400);
        return () => clearTimeout(timer);
    }, [searchInput]);

    // Filter options: whatever occurred in the last year (one cached request).
    const facets = useQuery({
        queryKey: [...AUDIT_LOG_KEY, 'facets'],
        queryFn: () => {
            const to = businessToday();
            return auditAdminService.facets({ from: addDays(to, -365), to });
        },
        staleTime: 5 * 60 * 1000,
    });
    const usersTab = tab === 'users';
    const alertsTab = tab === 'alerts';
    /** One user's activity log (Users tab): their entries, with the user already chosen. */
    const userLog = usersTab && activeUser !== null;
    /** The list of users (Users tab): no entries list. */
    const usersList = usersTab && activeUser === null;

    const fields = useAuditFilterFields(facets.data, { withoutUser: userLog });
    const controller = useFilterController({ module: AUDIT_FILTER_SCOPE, title: 'Audit Log', fields });
    const { criteria } = controller;
    const appliedRequestLink = useRef<string | null>(null);
    useEffect(() => {
        if (!linkRequestId) {
            appliedRequestLink.current = null;
            return;
        }
        if (appliedRequestLink.current === linkRequestId) return;
        appliedRequestLink.current = linkRequestId;
        controller.apply({ conditions: { requestId: { op: 'contains', value: linkRequestId } } });
        router.replace(ROUTES.AUDIT_LOG, { scroll: false });
    }, [linkRequestId, controller, router]);

    const category: CategoryTab = tab === 'users' ? userCategory : tab === 'alerts' ? 'all' : tab;
    const today = useBusinessToday();
    const query = useMemo(() => {
        const base = criteriaToQuery(criteria, fields.byKey, category, q, today);
        return userLog && activeUser ? { ...base, user: [activeUser] } : base;
    }, [criteria, fields.byKey, category, q, today, userLog, activeUser]);
    const range = useMemo(() => aggregateRange(query, today), [query, today]);

    const stats = useQuery({ queryKey: [...AUDIT_LOG_KEY, 'stats', range], queryFn: () => auditAdminService.stats(range) });
    const list = useInfiniteQuery({
        queryKey: [...AUDIT_LOG_KEY, 'list', query],
        queryFn: ({ pageParam }) => auditAdminService.list(query, pageParam, PAGE_SIZE),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        enabled: !usersList && !alertsTab,
    });
    const alertSummary = useSecurityAlertSummary();
    // Users tab: everyone with their activity in the period (the same period as the summary).
    const usersActivity = useQuery({ queryKey: [...AUDIT_LOG_KEY, 'users', range], queryFn: () => auditAdminService.users(range), enabled: usersTab });
    const rows = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);

    const userNames = useMemo(() => {
        const names = new Map<string, string>();
        for (const u of users) names.set(u.username, u.name || u.username);
        for (const u of facets.data?.users ?? []) if (!names.has(u.value)) names.set(u.value, u.label);
        return names;
    }, [users, facets.data]);

    /** Replaces the applied filter (keeps nothing else) and shows the list from the top. */
    const showOnly = (conditions: Record<string, FilterCondition>) => {
        setTab('all');
        setActiveUser(null);
        setSearchInput('');
        setQ('');
        setSelectedId(null);
        setAlertId(null);
        controller.apply({ conditions });
    };
    const setTime = (time: FilterCondition | null) => {
        const conditions = { ...(criteria?.conditions ?? {}) };
        if (time) conditions.time = time;
        else delete conditions.time;
        if (Object.keys(conditions).length) controller.apply({ ...(criteria ?? {}), conditions } as FilterCriteria);
        else controller.clear();
    };

    const time = criteria?.conditions.time;
    const dateChoice = !time ? 'all' : DATE_CHOICES.some((c) => c.value === time.op) ? time.op : 'between';
    const summaryLabel = !query.from && !query.to ? 'Last 30 days' : stats.data ? periodLabel(stats.data.from, stats.data.to) : '';

    const refresh = () => queryClient.invalidateQueries({ queryKey: AUDIT_LOG_KEY });
    // Counted by the day on the server: the tiles (Today…) and, without dates, the summary's and users' last 30 days. Asked
    // again on a new day; a filter such as Today asks by itself, as its dates change.
    useNewBusinessDay(() => {
        if (followsToday(criteria)) return;
        void queryClient.invalidateQueries({ queryKey: [...AUDIT_LOG_KEY, 'stats'] });
        if (!query.from && !query.to) void queryClient.invalidateQueries({ queryKey: [...AUDIT_LOG_KEY, 'users'] });
    });

    /** A tab click always lands on the tab's start: the Users tab on its list of users. */
    const changeTab = (next: AuditTab) => {
        if (next === tab && !userLog) return;
        setTab(next);
        if (activeUser !== null) {
            setActiveUser(null);
            setSearchInput('');
            setQ('');
        }
        setSelectedId(null);
    };
    /** Opens one user's activity log; a User condition in the applied filter would fight it, so it is dropped. */
    const openUser = (username: string) => {
        setActiveUser(username);
        setUserCategory('all');
        setSelectedId(null);
        setSearchInput('');
        setQ('');
        if (criteria?.conditions.user) controller.removeCondition('user');
    };
    const closeUser = () => {
        setActiveUser(null);
        setSelectedId(null);
        setSearchInput('');
        setQ('');
    };

    const openUserInfo = activeUser ? usersActivity.data?.users.find((u) => u.username.toLowerCase() === activeUser.toLowerCase()) : undefined;
    const openUserName = openUserInfo?.name ?? (activeUser ? (userNames.get(activeUser) ?? activeUser) : '');
    const exporter = useAuditExport(query, userLog ? { hint: `Download ${openUserName}’s activity that matches the current filter, newest first` } : {});
    const usersPeriod = !query.from && !query.to ? 'Last 30 days' : usersActivity.data ? periodLabel(usersActivity.data.from, usersActivity.data.to) : summaryLabel;
    const usersPanel = useAuditUsersList({
        data: usersActivity.data,
        isLoading: usersActivity.isLoading,
        error: usersActivity.isError ? usersActivity.error : null,
        periodLabel: usersPeriod,
        onOpen: openUser,
    });
    const alertsPanel = useSecurityAlertsPanel({ enabled: alertsTab, selectedId: alertId, onOpen: setAlertId, notify });

    const dateControl = (
        <>
            <TextField
                select
                size="small"
                value={dateChoice}
                onChange={(e) => {
                    const value = e.target.value;
                    if (value === 'all') setTime(null);
                    else if (value === 'between') setTime({ op: 'between', value: addDays(today, -6), value2: today });
                    else setTime({ op: value as FilterCondition['op'] });
                }}
                sx={{ ...inputSx, width: { xs: '100%', sm: 170 } }}
                slotProps={{ select: { clearTo: 'all' }, htmlInput: { 'aria-label': 'Date' } }}
            >
                {DATE_CHOICES.map((c) => (
                    <MenuItem key={c.value} value={c.value} sx={{ fontSize: '0.85rem' }}>
                        {c.label}
                    </MenuItem>
                ))}
            </TextField>
            {dateChoice === 'between' && time && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <TextField
                        type="date"
                        size="small"
                        value={time.value ?? ''}
                        onChange={(e) => setTime({ op: 'between', value: e.target.value, value2: time.op === 'between' ? time.value2 : time.value })}
                        sx={{ ...inputSx, width: 160 }}
                        slotProps={{ htmlInput: { 'aria-label': 'From date' } }}
                    />
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>to</Typography>
                    <TextField
                        type="date"
                        size="small"
                        value={time.op === 'between' ? (time.value2 ?? '') : (time.value ?? '')}
                        onChange={(e) => setTime({ op: 'between', value: time.value, value2: e.target.value })}
                        sx={{ ...inputSx, width: 160 }}
                        slotProps={{ htmlInput: { 'aria-label': 'To date' } }}
                    />
                </Box>
            )}
        </>
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {/* Header + integrity */}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 400px' } }}>
                <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <Box
                        sx={{
                            width: 40,
                            height: 40,
                            borderRadius: '10px',
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: 'var(--mui-palette-primary-soft)',
                            border: '1px solid var(--mui-palette-primary-softBorder)',
                            color: 'var(--crm-text-blue-600)',
                        }}
                    >
                        <SecurityOutlinedIcon />
                    </Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                            Audit Log
                        </Typography>
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                            Every change made in the CRM, with the values before and after, who made it, when, from which screen and IP address. Sign-ins, failed sign-ins
                            and refused access are recorded too. Entries can&apos;t be edited or deleted; they are kept forever. Open an entry to undo a change or restore a
                            deleted record. Suspicious activity (many failed sign-ins, mass deletes, large exports, far more records opened than usual, new devices, new admins) raises an alert on the Alerts tab.
                        </Typography>
                    </Box>
                </Box>
                <AuditIntegrityPanel />
            </Box>

            {/* Summary strip */}
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(6, minmax(0, 1fr))' } }}>
                <StatTile label="Events" value={stats.data?.total} hint={summaryLabel} icon={<EventNoteOutlinedIcon />} />
                <StatTile label="Today" value={stats.data?.today} hint="Since midnight" icon={<TodayOutlinedIcon />} onClick={() => showOnly({ time: { op: 'today' } })} />
                <StatTile
                    label="Failed sign-ins"
                    value={stats.data?.failedSignIns24h}
                    hint="Last 24 hours"
                    alert={(stats.data?.failedSignIns24h ?? 0) > 0}
                    icon={<LockPersonOutlinedIcon />}
                    onClick={() => showOnly({ action: { op: 'in', values: ['LOGIN_FAILED'] }, time: { op: 'last_7_days' } })}
                />
                <StatTile
                    label="Refused access"
                    value={stats.data?.accessDenied24h}
                    hint="Last 24 hours"
                    alert={(stats.data?.accessDenied24h ?? 0) > 0}
                    icon={<BlockOutlinedIcon />}
                    onClick={() => showOnly({ action: { op: 'in', values: ['ACCESS_DENIED'] }, time: { op: 'last_7_days' } })}
                />
                <StatTile
                    label="Deletes"
                    value={stats.data?.deletes7d}
                    hint="Last 7 days"
                    icon={<DeleteOutlineRoundedIcon />}
                    onClick={() => showOnly({ action: { op: 'in', values: ['DELETE'] }, time: { op: 'last_7_days' } })}
                />
                <StatTile
                    label="Open alerts"
                    value={alertSummary.data ? alertSummary.data.open : alertSummary.isError ? null : undefined}
                    hint={
                        alertSummary.data?.acknowledged
                            ? `${count(alertSummary.data.acknowledged)} acknowledged`
                            : !alertSummary.data && alertSummary.isError
                              ? 'Could not load'
                              : 'Security alerts'
                    }
                    alert={(alertSummary.data?.open ?? 0) > 0}
                    icon={<GppMaybeOutlinedIcon />}
                    tooltip="Show the alerts"
                    onClick={() => changeTab('alerts')}
                />
            </Box>

            {/* Chart + most active users */}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 2fr) minmax(0, 1fr)' } }}>
                <Box sx={{ ...surfaceSx, p: 2, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1.25, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)' }}>Events per day</Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>{summaryLabel}</Typography>
                    </Box>
                    {stats.isError ? (
                        <Alert severity="error">{errorMessage(stats.error, 'Could not load the summary.')}</Alert>
                    ) : stats.data ? (
                        <AuditEventsChart days={stats.data.eventsPerDay} onPickDay={(date) => setTime({ op: 'equals', value: date })} />
                    ) : (
                        <Skeleton variant="rounded" height={160} />
                    )}
                </Box>
                <Box sx={{ ...surfaceSx, p: 2, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1.25, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)' }}>Most active users</Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>{summaryLabel}</Typography>
                    </Box>
                    {!stats.data ? (
                        <Skeleton variant="rounded" height={140} />
                    ) : stats.data.mostActiveUsers.length === 0 ? (
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>No user activity in this period.</Typography>
                    ) : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                            {stats.data.mostActiveUsers.map((u) => {
                                const share = u.count / Math.max(1, stats.data!.mostActiveUsers[0].count);
                                return (
                                    <ButtonBase
                                        key={u.username}
                                        onClick={() => showOnly({ user: { op: 'in', values: [u.username] }, ...(time ? { time } : {}) })}
                                        sx={{
                                            display: 'grid',
                                            gridTemplateColumns: 'minmax(0, 1fr) auto',
                                            gap: 0.5,
                                            px: 1,
                                            py: 0.75,
                                            borderRadius: '8px',
                                            textAlign: 'left',
                                            '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)' },
                                        }}
                                    >
                                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {u.label}
                                        </Typography>
                                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>{count(u.count)}</Typography>
                                        <Box sx={{ gridColumn: '1 / -1', height: 4, borderRadius: 2, backgroundColor: 'var(--mui-palette-background-hover)', overflow: 'hidden' }}>
                                            <Box sx={{ width: `${share * 100}%`, height: '100%', borderRadius: 2, backgroundColor: 'var(--crm-chart-audit-data)' }} />
                                        </Box>
                                    </ButtonBase>
                                );
                            })}
                        </Box>
                    )}
                </Box>
            </Box>

            {/* Entries; on the Users tab the users, or one user's activity log */}
            <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    <PillTabs
                        items={AUDIT_TABS.map((t) => ({ key: t.key, label: t.label }))}
                        value={tab}
                        onChange={changeTab}
                        sx={{ flexWrap: { xs: 'wrap', sm: 'nowrap' }, rowGap: 0.75 }}
                    />
                    {userLog && activeUser && (
                        <AuditUserHeader
                            username={activeUser}
                            user={openUserInfo}
                            loading={usersActivity.isLoading}
                            error={usersActivity.isError ? errorMessage(usersActivity.error, 'Could not load this user’s summary.') : null}
                            periodLabel={usersPeriod}
                            category={userCategory}
                            onCategory={(next) => {
                                setUserCategory(next);
                                setSelectedId(null);
                            }}
                            onBack={closeUser}
                        />
                    )}
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                        {alertsTab ? (
                            alertsPanel.toolbar
                        ) : usersList ? (
                            usersPanel.toolbar
                        ) : (
                            <TextField
                                size="small"
                                placeholder={userLog ? 'Search this user’s entries…' : 'Search record, user, IP, value…'}
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                sx={{ ...inputSx, width: { xs: '100%', sm: 280 } }}
                                slotProps={{
                                    htmlInput: { 'aria-label': 'Search entries' },
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />
                        )}
                        {!alertsTab && dateControl}
                        {!usersList && !alertsTab && (
                            <MuiBadge
                                badgeContent={controller.activeCount}
                                invisible={controller.activeCount === 0}
                                sx={{ '& .MuiBadge-badge': { backgroundColor: 'var(--crm-fill-blue-600)', color: '#fff', fontWeight: 700 } }}
                            >
                                <Button variant="outlined" size="small" startIcon={<FilterListRoundedIcon />} sx={{ ...secondaryButtonSx, height: 36 }} onClick={controller.open}>
                                    Filter
                                </Button>
                            </MuiBadge>
                        )}
                        {!alertsTab && <Box sx={{ flex: 1 }} />}
                        <Tooltip title={alertsTab ? 'Load the latest alerts' : usersList ? 'Load the latest activity' : 'Load the newest entries'}>
                            <Button variant="outlined" size="small" startIcon={<RefreshRoundedIcon />} sx={{ ...secondaryButtonSx, height: 36 }} onClick={() => void refresh()}>
                                Refresh
                            </Button>
                        </Tooltip>
                        {!usersList && !alertsTab && exporter.button}
                    </Box>
                </Box>
                {!usersList && !alertsTab && <ActiveFilterChips controller={controller} />}
                {exporter.status}

                {alertsTab ? (
                    alertsPanel.body
                ) : usersList ? (
                    usersPanel.body
                ) : list.isLoading ? (
                    <Box sx={{ p: 2 }}>
                        <TableSkeleton rows={8} columns={userLog ? 6 : 7} toolbar={false} />
                    </Box>
                ) : list.isError ? (
                    <Alert severity="error" sx={{ m: 2 }}>
                        {errorMessage(list.error, 'Could not load the audit log.')}
                    </Alert>
                ) : rows.length === 0 ? (
                    <EmptyState
                        title="No entries"
                        description={userLog ? `${openUserName} has no entries that match these filters.` : 'Nothing in the audit log matches these filters.'}
                    />
                ) : (
                    <AuditEntriesTable
                        rows={rows}
                        selectedId={selectedId}
                        onSelect={setSelectedId}
                        onOpenRecord={(href) => router.push(href)}
                        userNames={userNames}
                        hideUser={userLog}
                        hasMore={Boolean(list.hasNextPage)}
                        loadingMore={list.isFetchingNextPage}
                        onLoadMore={() => void list.fetchNextPage()}
                        pageSize={PAGE_SIZE}
                    />
                )}
            </Box>

            <TableFilterModal controller={controller} sortOptions={[]} />
            <AuditEntryDrawer
                id={selectedId}
                userNames={userNames}
                onClose={() => setSelectedId(null)}
                onOpenEntry={setSelectedId}
                onOpenRecord={(href) => router.push(href)}
                onRecordHistory={(entry) => showOnly({ module: { op: 'in', values: [entry.module] }, entityId: { op: 'contains', value: entry.entityId } })}
                onUserDay={(entry) => showOnly({ user: { op: 'in', values: [entry.changedBy] }, time: { op: 'equals', value: dayOf(entry.createdAt) } })}
            />
            <SecurityAlertDrawer
                id={alertId}
                userNames={userNames}
                onClose={() => setAlertId(null)}
                onOpenEntry={setSelectedId}
                onShowMatching={(conditions) => {
                    setAlertId(null);
                    showOnly(conditions);
                }}
                notify={notify}
            />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
