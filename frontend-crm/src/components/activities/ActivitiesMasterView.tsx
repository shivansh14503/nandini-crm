'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ListItemIcon, ListItemText, Menu, MenuItem } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import DateRangeOutlinedIcon from '@mui/icons-material/DateRangeOutlined';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined';
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import CheckIcon from '@mui/icons-material/Check';

import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../common/scorecard/useModuleScorecard';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { CommonMasterView } from '../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../common/TableFilter';
import { MasterHeaderActions, outlinedHeaderButtonSx, type MasterExportConfig } from '../common/MasterHeaderActions';
import { DataImportModal } from '../common/import/DataImportModal';
import { buildExtendedSearchConfig } from '../common/buildExtendedSearchConfig';
import { AppToast } from '../common/AppToast';
import { type DataTableFilterItem } from '../common/DataTable';
import { useResetTab } from '@/hooks/useResetTab';
import { useSaveFlash } from '@/utils/saveFlash';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { findCrmUser } from '@/services/masterData.store';
import { isFollowUpActivity, isVideoProvider, NOTE_TYPE, PLANNED_STATUS, TASK_TYPE, VIDEO_PROVIDER_LABELS, type Activity } from '@/types/activity.types';
import { useBulkDeleteActivitiesWithResult, useDeleteActivity, useDeleteActivityScoped } from '@/hooks/queries/useActivities';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { useServerListPage, useServerListSummary } from '@/hooks/queries/useServerList';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useNow } from '@/hooks/useNow';
import { activityService, type ActivityListPill, type ActivityListQuery } from '@/services/activity.service';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import type { FilterCondition } from '../common/TableFilter/types';
import { calendarRemovalNote } from './ActivitySyncStatus';
import { useSeriesScopePrompt } from './SeriesScopeDialog';
import { instantToZonedWallClock } from '@/utils/zonedTime';
import { useSearchScope } from '../search/SearchScope';
import { activityCalendarLabel, useActivityColumns } from './activityColumns';
import { relatedModuleLabel } from './activityLinks';
import { useActivityTypeLabel } from './ActivityBadges';
import { attendeeLabel } from './RhfAttendeesField';
import { ACTIVITY_WINDOWS, activitySortTime, isActivityOverdue, useBusinessClock } from './activityTime';
import { useActivityWindowCondition } from './useActivityWindowCondition';
import { useDropdownPillOptions } from '../common/filterPills/useDropdownPillOptions';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '@/utils/formConfig';
import { type CsvColumn } from '@/utils/csvExport';
import { exportDate, exportDateTime, exportList, exportUser, exportYesNo, selectedOrAll } from '@/utils/exportCells';
import { useActivityResponseLabel } from '@/hooks/queries/useFormConfigs';
import { useBusinessToday } from '@/utils/userAvailability';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const ActivityDetailDrawer = lazyOnOpen(() => import('./ActivityDetailDrawer').then((m) => m.ActivityDetailDrawer));

/** Quick-view pills ('all' = none picked). `type` is a Followup Type the nav asked for that has no pill of its own. */
export type ActivityFilterTab = 'all' | 'mine' | 'today' | 'overdue' | 'next7' | 'calls' | 'meetings' | 'tasks' | 'notes' | 'type';

/**
 * Pills that stand for one Followup Type (option values; an admin rename keeps them). Each shows only while its
 * option is active in the Dropdown Manager, under the option's label once an admin renames it.
 */
const TYPE_PILLS: Partial<Record<ActivityFilterTab, string>> = { calls: 'Call', meetings: 'Meeting', tasks: TASK_TYPE, notes: NOTE_TYPE };

const userName = (username: string | undefined) => (username ? findCrmUser(username)?.name || username : '');

/** Sort keys that aren't plain text: times as instants, people by full name. */
const sortValue = (a: Activity, field: string): string | number => {
    switch (field) {
        case 'startAt':
            return activitySortTime(a);
        case 'endAt':
            return Date.parse(a.endAt || a.startAt || a.createdAt) || 0;
        case 'createdAt':
            return Date.parse(a.createdAt) || 0;
        case 'assignedTo':
        case 'createdBy':
            return userName(a[field]).toLowerCase();
        case 'allDay':
            return a.allDay ? 1 : 0;
        case 'attendees':
            return a.attendees.length;
        default:
            return String((a as unknown as Record<string, unknown>)[field] ?? '').toLowerCase();
    }
};

const NO_RECORDS: Activity[] = [];

/** The activities list's rows on the server live under this key: every activity write refreshes them. */
const ACTIVITY_LISTS_KEY = queryKeys.activities.lists();

/** A `?status=` value as a Filter condition, combined with the dialog's own Status condition (both must hold). */
function statusCondition(status: string, own: FilterCondition | undefined): FilterCondition {
    if (own?.op !== 'in' || !own.values?.length) return { op: 'in', values: [status] };
    const kept = own.values.filter((v) => v.toLowerCase() === status.toLowerCase());
    // The dialog asks for other statuses only: nothing matches both (a value no option has).
    return { op: 'in', values: kept.length ? kept : ['\u0000'] };
}

/**
 * True when the signed-in user may change or delete the row: the list also holds activities they were only invited to
 * (`viewer.canEdit` false), which they may see and reply to, not edit. A row without viewer info keeps its actions
 * (the API still checks).
 */
const canChange = (a: Activity) => a.viewer?.canEdit !== false;

export interface ActivitiesMasterViewProps {
    /** `?mine=1` (My Activities). */
    mine?: boolean;
    /** `?type=Call` …: the Followup Type to show. */
    type?: string;
    /** `?status=Planned` …. */
    status?: string;
}

export function ActivitiesMasterView({ mine = false, type = '', status = '' }: ActivitiesMasterViewProps) {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    const clock = useBusinessClock();
    const typeLabel = useActivityTypeLabel();

    // ── Load window (business timezone) ─────────────────────────────────────────
    const [windowId, setWindowId] = useState('default');
    const [windowMenu, setWindowMenu] = useState<HTMLElement | null>(null);
    const activeWindow = ACTIVITY_WINDOWS.find((w) => w.id === windowId) ?? ACTIVITY_WINDOWS[0];
    const { timeZone } = clock;
    const todayKey = useBusinessToday();
    // The window as a Filter condition (business days, inclusive), as the server list engine reads it: activities
    // whose time overlaps it, and notes written in it (as GET /api/activities?from&to did).
    const windowCondition = useActivityWindowCondition(activeWindow);
    // The Filter dialog's live count and the "N match" chip count inside the load window too, as the list does. Their
    // cache key holds only the dialog's conditions, so a window change drops the counts asked under the old one.
    const queryClient = useQueryClient();
    const windowRef = useRef(windowCondition);
    const countInWindow = useCallback(
        (c: { conditions: Record<string, FilterCondition> }, signal?: AbortSignal) =>
            activityService.count({ conditions: { ...c.conditions, window: windowRef.current } }, signal),
        []
    );
    useEffect(() => {
        if (windowRef.current === windowCondition) return;
        windowRef.current = windowCondition;
        void queryClient.invalidateQueries({ queryKey: [...queryKeys.activities.lists(), 'filter-count'] });
    }, [windowCondition, queryClient]);

    // On the global search results page the table shows the matched records (filtered, sorted and paged here)
    // instead of this list. The list itself pages, filters and counts on the server (POST /api/activities/query and
    // /summary), so it never downloads the window's activities.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Activity[];
    const deleteMutation = useDeleteActivity();
    const deleteScopedMutation = useDeleteActivityScoped();
    // Recurring activities (Calendar Phase 4): deleting an occurrence asks this / following / all.
    const scopePrompt = useSeriesScopePrompt();
    const bulkDeleteMutation = useBulkDeleteActivitiesWithResult();

    // ?mine=1 / ?type=… from the nav preselect a pill.
    const initialTab: ActivityFilterTab = mine
        ? 'mine'
        : ((Object.entries(TYPE_PILLS).find(([, value]) => value.toLowerCase() === type.toLowerCase())?.[0] as ActivityFilterTab | undefined) ??
          (type ? 'type' : 'all'));
    const [activeTab, setActiveTab] = useResetTab<ActivityFilterTab>(initialTab);
    const followupTypes = useDropdownPillOptions(FOLLOWUP_TYPE_CATEGORY_KEY, 'activities');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('activities');
    const [sortField, setSortField] = useState<string>('startAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    const [drawerId, setDrawerId] = useState<string | null>(null);
    const [importOpen, setImportOpen] = useState(false);
    const openDrawerRecord = useCallback((record: Activity) => setDrawerId(record.id), []);
    // The list filters on the server, which can't filter by the Calendar column; search results filter in the browser.
    const columns = useActivityColumns(openDrawerRecord, { serverFiltered: !embeddedInSearch });
    const tableFilter = useTableFilter<Activity>({
        module: 'activities',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count), within the load window.
        serverCount: embeddedInSearch ? undefined : countInWindow,
        columns,
        onSortChange: (s) => {
            setSortField(s.field);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    // What the server list filters by: the dialog's conditions, the load window and ?status=… (no pill: the status
    // cards and the filter dialog cover statuses).
    const criteria = useMemo(() => {
        const conditions: Record<string, FilterCondition> = { ...(tableFilter.criteria?.conditions ?? {}), window: windowCondition };
        if (status) conditions.status = statusCondition(status, tableFilter.criteria?.conditions.status);
        return { conditions };
    }, [tableFilter.criteria, windowCondition, status]);
    /** Search results only: the matched records left by the Filter dialog and ?status=…. */
    const activities = useMemo(
        () => (status ? tableFilter.filteredRows.filter((a) => a.status.toLowerCase() === status.toLowerCase()) : tableFilter.filteredRows),
        [tableFilter.filteredRows, status]
    );
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its toast and open the saved activity in the drawer.
    useSaveFlash(ROUTES.ACTIVITIES, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerId(flash.recordId);
    });
    const closeDrawer = useCallback(() => setDrawerId(null), []);

    const handleDelete = async (activity: Activity) => {
        // An occurrence of a recurring activity asks This event / This and following / All events, as the drawer does.
        if (activity.seriesId) {
            const scope = await scopePrompt.ask({ action: 'delete', calendarNote: calendarRemovalNote(activity, user?.username, 'delete').trim() });
            if (!scope) return;
            try {
                await deleteScopedMutation.mutateAsync({ id: activity.id, scope });
                if (drawerId === activity.id) closeDrawer();
                setToast({ open: true, message: scope === 'this' ? 'Activity deleted successfully.' : 'Repeating activities deleted.', severity: 'success' });
            } catch (err: unknown) {
                setToast({ open: true, message: err instanceof Error ? err.message : 'Failed to delete activity.', severity: 'error' });
            }
            return;
        }
        if (!window.confirm(`Are you sure you want to delete "${activity.subject}"?${calendarRemovalNote(activity, user?.username, 'delete')}`)) return;
        try {
            await deleteMutation.mutateAsync(activity.id);
            if (drawerId === activity.id) closeDrawer();
            setToast({ open: true, message: 'Activity deleted successfully.', severity: 'success' });
        } catch (err: unknown) {
            setToast({ open: true, message: err instanceof Error ? err.message : 'Failed to delete activity.', severity: 'error' });
        }
    };

    const handleBulkDelete = async () => {
        // Left out: activities the user was only invited to (one would fail the whole batch, 403), and lead /
        // opportunity follow-up activities (P2-4), which stay with their record (the API skips them too).
        let lookedUp: Activity[];
        try {
            // The selection can span pages ("Select all matching"): their rows come from the server (POST /rows).
            lookedUp = embeddedInSearch ? scopeRows : await activityService.rows(selectedIds);
        } catch {
            setToast({ open: true, message: 'Failed to check the selected activities.', severity: 'error' });
            return;
        }
        const byId = new Map(lookedUp.map((a) => [a.id, a]));
        let invited = 0;
        let followUps = 0;
        const ids = selectedIds.filter((id) => {
            const row = byId.get(id);
            if (!row) return true;
            if (isFollowUpActivity(row)) {
                followUps++;
                return false;
            }
            if (!canChange(row)) {
                invited++;
                return false;
            }
            return true;
        });
        const skipped = invited + followUps;
        const count = ids.length;
        const plural = (n: number) => `activit${n === 1 ? 'y' : 'ies'}`;
        const reasons = [
            invited > 0 ? `${invited} ${plural(invited)} you were only invited to` : '',
            followUps > 0 ? `${followUps} lead / opportunity follow-up ${plural(followUps)} (they stay with their record)` : '',
        ].filter(Boolean);
        const skippedNote = skipped > 0 ? ` ${reasons.join(' and ')} can't be deleted and will be kept.` : '';
        if (count === 0) {
            if (skipped > 0) {
                setToast({
                    open: true,
                    message:
                        followUps > 0
                            ? `The selected ${plural(skipped)} can't be deleted: follow-up activities stay with their lead / opportunity${invited > 0 ? ', and only the owner deletes the ones you were invited to' : ''}.`
                            : `You were only invited to the selected ${plural(skipped)}: only the owner can delete them.`,
                    severity: 'warning',
                });
            }
            return;
        }
        // Calendar copies (P2-3c): CRM-made events are cancelled in their owners' calendars (guests are notified).
        const inCalendars = ids.filter((id) => {
            const row = byId.get(id);
            return Boolean(row && row.origin !== 'calendar' && calendarRemovalNote(row, user?.username, 'delete'));
        }).length;
        const calendarNote =
            inCalendars > 0
                ? ` ${inCalendars === count ? (count === 1 ? 'It is' : 'They are') : `${inCalendars} of them are`} also cancelled in their owner's calendar, and invited attendees are notified.`
                : '';
        if (!window.confirm(`Are you sure you want to delete ${count} selected ${plural(count)}?${skippedNote}${calendarNote}`)) return;
        try {
            const result = await bulkDeleteMutation.mutateAsync(ids);
            if (drawerId && ids.includes(drawerId)) closeDrawer();
            setSelectedIds([]);
            // The server's own skips (rows that changed since the list loaded): told with its reasons.
            const serverSkipped = result?.skipped ?? [];
            const kept = skipped + serverSkipped.length;
            const deleted = typeof result?.deleted === 'number' ? result.deleted : count;
            const serverReasons = Array.from(new Set(serverSkipped.map((s) => s.reason).filter(Boolean)));
            setToast({
                open: true,
                message:
                    `${deleted} ${plural(deleted)} deleted successfully.${kept > 0 ? ` ${kept} kept.` : ''}` +
                    (serverReasons.length > 0 ? ` ${serverReasons.slice(0, 2).join('; ')}${serverReasons.length > 2 ? '; …' : ''}.` : ''),
                severity: serverSkipped.length > 0 ? 'warning' : 'success',
            });
        } catch (err: unknown) {
            setToast({ open: true, message: err instanceof Error ? err.message : 'Failed to delete activities.', severity: 'error' });
        }
    };

    // ── Quick View Pills ──────────────────────────────────────────────────────
    // The list counts and applies them on the server; the search results test their own rows with `predicates`.
    const now = useNow();
    const nowMs = now.getTime();
    const weekAheadMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    // Overdue, Today and Next 7 days go by the clock on the server as well: it lists and counts them again with each new
    // minute, when rows turn red here.
    const countedAt = useRef(nowMs);
    useEffect(() => {
        if (embeddedInSearch || countedAt.current === nowMs) return;
        countedAt.current = nowMs;
        void queryClient.invalidateQueries({ queryKey: ACTIVITY_LISTS_KEY });
    }, [embeddedInSearch, nowMs, queryClient]);
    const predicates = useMemo<Record<Exclude<ActivityFilterTab, 'all'>, (a: Activity) => boolean>>(() => {
        const at = new Date(nowMs);
        const isToday = (a: Activity) => {
            if (a.followupType === NOTE_TYPE) return false;
            if (a.allDay) return Boolean(a.startDay) && a.startDay <= todayKey && (a.endDay || a.startDay) >= todayKey;
            return Boolean(a.startAt) && instantToZonedWallClock(new Date(a.startAt), timeZone).slice(0, 10) === todayKey;
        };
        const ofType = (value: string) => (a: Activity) => a.followupType.toLowerCase() === value.toLowerCase();
        return {
            mine: (a) => Boolean(currentUsername) && a.assignedTo === currentUsername,
            today: isToday,
            overdue: (a) => isActivityOverdue(a, at),
            next7: (a) => {
                const start = Date.parse(a.startAt);
                return a.status === 'Planned' && a.followupType !== NOTE_TYPE && Number.isFinite(start) && start >= nowMs && start < weekAheadMs;
            },
            calls: ofType('Call'),
            meetings: ofType('Meeting'),
            tasks: ofType(TASK_TYPE),
            notes: ofType(NOTE_TYPE),
            type: ofType(type),
        };
    }, [currentUsername, nowMs, weekAheadMs, todayKey, timeZone, type]);

    /**
     * A tab's server pill: the fixed ones as they are, a type tab as `type:<option value>` (the server names a pill
     * after each active Followup Type option). A type whose option is no longer active has no pill: "All".
     */
    const serverPill = useCallback(
        (tab: ActivityFilterTab): ActivityListPill | 'all' => {
            if (tab === 'all' || tab === 'mine' || tab === 'today' || tab === 'overdue' || tab === 'next7') return tab;
            const option = followupTypes.find(tab === 'type' ? type : (TYPE_PILLS[tab] ?? ''));
            return option ? `type:${option.value}` : 'all';
        },
        [followupTypes, type]
    );

    // A selected type pill whose option was removed shows the whole list (its pill is gone).
    const effectiveTab: ActivityFilterTab = TYPE_PILLS[activeTab] && !followupTypes.find(TYPE_PILLS[activeTab] ?? '') ? 'all' : activeTab;
    const pill = serverPill(effectiveTab);

    // ── Scorecard & counts ────────────────────────────────────────────────────
    // Cards appear once an admin saves a scorecard (Admin › List Scorecards); the list counts them on the server, by
    // the scorecard's field, over the active pill. The search results count their own rows.
    const goToFirstPage = useCallback(() => setPage(0), []);
    const resolution = useScorecardResolution('activities');
    const groupBy = resolution.groupBy ?? 'status';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a status count would be fetched, then replaced).
    const summaryQuery = useServerListSummary(
        ACTIVITY_LISTS_KEY,
        activityService,
        { criteria, pill, groupBy, sumBy },
        { enabled: !embeddedInSearch && !resolution.loading }
    );
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillSummary = summaryQuery.data;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    /** Search results only: the matched records in the active pill (what their cards count). */
    const tabActivities = useMemo(
        () => (!embeddedInSearch ? NO_RECORDS : effectiveTab === 'all' ? activities : activities.filter(predicates[effectiveTab])),
        [embeddedInSearch, activities, effectiveTab, predicates]
    );
    const scorecard = useModuleScorecard<Activity>({
        module: 'activities',
        rows: tabActivities,
        counts: embeddedInSearch ? undefined : scorecardCounts,
        onActiveChange: goToFirstPage,
    });
    const { configured: scorecardConfigured, activeId: scorecardActiveId, matches: matchesScorecard } = scorecard;

    const filterItems: DataTableFilterItem<ActivityFilterTab>[] = useMemo(() => {
        const count = (id: Exclude<ActivityFilterTab, 'all'>) => {
            if (embeddedInSearch) return activities.filter(predicates[id]).length;
            if (id === 'mine' && !currentUsername) return 0;
            const key = serverPill(id);
            return key === 'all' ? (pillSummary?.total ?? 0) : (pillSummary?.pills[key] ?? 0);
        };
        // A type pill whose option an admin removed is left out; a renamed option shows its new label.
        const typePill = (id: Exclude<ActivityFilterTab, 'all'>, plural: string, icon: React.ReactElement) => {
            const option = followupTypes.find(TYPE_PILLS[id] ?? '');
            if (!option) return [];
            return [{ id, label: option.label === option.value ? plural : option.label, icon, count: count(id) }];
        };
        return [
            { id: 'mine', label: 'My Activities', icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />, count: count('mine') },
            { id: 'today', label: 'Today', icon: <TodayOutlinedIcon sx={{ fontSize: 16 }} />, count: count('today') },
            {
                id: 'overdue',
                label: 'Overdue',
                icon: <EventBusyOutlinedIcon sx={{ fontSize: 16 }} />,
                count: count('overdue'),
                activeColor: 'var(--mui-palette-error-main)',
            },
            { id: 'next7', label: 'Next 7 days', icon: <DateRangeOutlinedIcon sx={{ fontSize: 16 }} />, count: count('next7') },
            ...typePill('calls', 'Calls', <CallOutlinedIcon sx={{ fontSize: 16 }} />),
            ...typePill('meetings', 'Meetings', <GroupsOutlinedIcon sx={{ fontSize: 16 }} />),
            ...typePill('tasks', 'Tasks', <TaskAltOutlinedIcon sx={{ fontSize: 16 }} />),
            ...typePill('notes', 'Notes', <StickyNote2OutlinedIcon sx={{ fontSize: 16 }} />),
            // A type the nav asked for (Emails …) without a pill of its own.
            ...(initialTab === 'type'
                ? [{ id: 'type' as const, label: typeLabel(type) || type, icon: <FilterAltOutlinedIcon sx={{ fontSize: 16 }} />, count: count('type') }]
                : []),
        ];
    }, [embeddedInSearch, activities, predicates, currentUsername, serverPill, pillSummary, initialTab, type, typeLabel, followupTypes]);

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<ActivityListQuery, 'page' | 'limit'>>(
        () => ({
            search: search || undefined,
            // Always a sort: without one the server would order notes (no start time) by an empty value.
            sortBy: sortField || 'startAt',
            sortOrder,
            criteria,
            pill,
            bucket: 'all',
            card: scorecardConfigured && scorecardActiveId !== SCORECARD_ALL_ID ? { fieldKey: groupBy, value: scorecardActiveId } : null,
        }),
        [search, sortField, sortOrder, criteria, pill, scorecardConfigured, scorecardActiveId, groupBy]
    );
    const pageQuery = useServerListPage(ACTIVITY_LISTS_KEY, activityService, { ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);
    const listLoading = !embeddedInSearch && pageQuery.isPending;

    // ── Search results: filter & sort in the browser ──────────────────────────
    const filtered = useMemo(() => {
        if (!embeddedInSearch) return NO_RECORDS;
        const q = searchQuery.toLowerCase().trim();
        const result = tabActivities.filter((a) => {
            if (!matchesScorecard(a)) return false;
            if (!q) return true;
            return [
                a.subject,
                a.followupType,
                a.relatedTo,
                a.relatedCode,
                a.organizationName,
                a.contact,
                a.location,
                a.remarks,
                a.assignedTo,
                userName(a.assignedTo),
                ...a.attendees.map(attendeeLabel),
            ].some((v) => (v || '').toLowerCase().includes(q));
        });
        const dir = sortOrder === 'asc' ? 1 : -1;
        return result.sort((x, y) => {
            const vx = sortValue(x, sortField);
            const vy = sortValue(y, sortField);
            const diff = typeof vx === 'number' && typeof vy === 'number' ? vx - vy : String(vx).localeCompare(String(vy), undefined, { numeric: true });
            return diff * dir;
        });
    }, [embeddedInSearch, tabActivities, matchesScorecard, searchQuery, sortField, sortOrder]);

    const paginated = useMemo(
        () => (embeddedInSearch ? filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage) : (pageQuery.data?.data ?? NO_RECORDS)),
        [embeddedInSearch, filtered, page, rowsPerPage, pageQuery.data]
    );
    const totalCount = embeddedInSearch ? filtered.length : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the activity from the page (the search results: from every matched row); else it loads it by id.
    const drawerActivity = useMemo(
        () => (drawerId ? ((embeddedInSearch ? scopeRows : paginated).find((a) => a.id === drawerId) ?? null) : null),
        [drawerId, embeddedInSearch, scopeRows, paginated]
    );

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    // ── CSV export ─────────────────────────────────────────────────────────────
    // The table's columns in its order and words (labels, not stored values; user names, not usernames), then the
    // other useful fields. Times use the fixed export format on the business clock; notes have no schedule.
    const responseLabel = useActivityResponseLabel();
    const csvColumns = useMemo<CsvColumn<Activity>[]>(() => {
        const isNote = (a: Activity) => a.followupType === NOTE_TYPE;
        const startCell = (a: Activity) => (isNote(a) ? '' : a.allDay ? exportDate(a.startDay || a.startAt) : exportDateTime(a.startAt));
        const endCell = (a: Activity) => (isNote(a) ? '' : a.allDay ? exportDate(a.endDay || a.startDay || a.endAt) : exportDateTime(a.endAt));
        return [
            { header: 'Type', value: (a) => typeLabel(a.followupType) || a.followupType },
            { header: 'Subject', value: (a) => a.subject },
            { header: 'Start', value: startCell },
            {
                header: 'Status',
                value: (a) => (isNote(a) ? 'Note' : a.status === PLANNED_STATUS && isActivityOverdue(a, clock.now()) ? 'Overdue' : a.status),
            },
            { header: 'Related To', value: (a) => (a.relatedTo ? `${relatedModuleLabel(a.relatedModule)}${a.relatedModule ? ': ' : ''}${a.relatedTo}` : '') },
            { header: 'Related Record Number', value: (a) => a.relatedCode },
            { header: 'Organization', value: (a) => a.organizationName },
            { header: 'Contact', value: (a) => a.contact },
            { header: 'Assigned To', value: (a) => exportUser(a.assignedTo) },
            { header: 'Customer Response', value: (a) => responseLabel(a) },
            { header: 'End', value: endCell },
            { header: 'All Day', value: (a) => (isNote(a) ? '' : exportYesNo(a.allDay)) },
            { header: 'Reminder', value: (a) => a.reminder },
            { header: 'Location', value: (a) => a.location },
            { header: 'Video Meeting', value: (a) => (isVideoProvider(a.videoMeeting) ? VIDEO_PROVIDER_LABELS[a.videoMeeting] : '') },
            { header: 'Attendees', value: (a) => exportList(a.attendees.map(attendeeLabel), ', ') },
            { header: 'Calendar', value: (a) => activityCalendarLabel(a.calendar) },
            { header: 'Repeats', value: (a) => a.series?.summary ?? '' },
            { header: 'Remarks', value: (a) => a.remarks },
            { header: 'Completed On', value: (a) => exportDateTime(a.completedAt) },
            { header: 'Completed By', value: (a) => exportUser(a.completedBy) },
            { header: 'Date Created', value: (a) => exportDateTime(a.createdAt) },
            { header: 'Created By', value: (a) => exportUser(a.createdBy) },
        ];
    }, [typeLabel, clock, responseLabel]);
    const exportConfig: MasterExportConfig<Activity> = {
        fileName: 'activities',
        noun: { singular: 'activity', plural: 'activities' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: activityService.exportFieldSets, download: (file, signal) => activityService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        // Selected rows if any, else every activity matching the current view (window, pill, card, search, filters; all
        // pages), in table order. The list asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) return selectedOrAll(filtered, selectedIds, scopeRows);
            const res = await activityService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'activities');
            return res.data;
        },
        columns: csvColumns,
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };


    const handleSort = (field: string) => {
        const isAsc = sortField === field && sortOrder === 'asc';
        setSortOrder(isAsc ? 'desc' : 'asc');
        setSortField(field);
    };

    const pageTitle = mine ? 'My Activities' : initialTab !== 'all' && initialTab !== 'mine' ? filterItems.find((f) => f.id === initialTab)?.label : undefined;

    return (
        <CommonMasterView<Activity, ActivityFilterTab>
            importEntity="activities"
            loading={listLoading}
            breadcrumbItems={[{ label: 'Activities', href: pageTitle ? ROUTES.ACTIVITIES : undefined }, ...(pageTitle ? [{ label: pageTitle }] : [])]}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            filterConfig={{
                filters: filterItems,
                activeFilter: effectiveTab,
                onFilterChange: (tab) => {
                    setActiveTab((prev) => (prev === tab ? 'all' : tab));
                    setPage(0);
                },
            }}
            tableId="activities"
            formModule="activities"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh activities.', severity: 'error' }
                                : { open: true, message: 'Activities refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.ACTIVITY_NEW)}
                    newButtonLabel="New Activity"
                    onImportClick={() => setImportOpen(true)}
                    exportConfig={exportConfig}
                >
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<DateRangeOutlinedIcon sx={{ fontSize: 16 }} />}
                        onClick={(e) => setWindowMenu(e.currentTarget)}
                        aria-haspopup="menu"
                        sx={{ ...outlinedHeaderButtonSx, maxWidth: '100%' }}
                    >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeWindow.label}</span>
                    </Button>
                    <Menu
                        anchorEl={windowMenu}
                        open={Boolean(windowMenu)}
                        onClose={() => setWindowMenu(null)}
                        slotProps={{ paper: { sx: { mt: 0.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)' } } }}
                    >
                        {ACTIVITY_WINDOWS.map((w) => (
                            <MenuItem
                                key={w.id}
                                selected={w.id === windowId}
                                onClick={() => {
                                    setWindowId(w.id);
                                    setWindowMenu(null);
                                    setPage(0);
                                }}
                                sx={{ fontSize: '0.84rem', minHeight: 40 }}
                            >
                                <ListItemIcon sx={{ minWidth: 28 }}>{w.id === windowId && <CheckIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />}</ListItemIcon>
                                <ListItemText slotProps={{ primary: { sx: { fontSize: '0.84rem' } } }}>{w.label}</ListItemText>
                            </MenuItem>
                        ))}
                    </Menu>
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<CalendarMonthOutlinedIcon sx={{ fontSize: 16 }} />}
                        onClick={() => router.push(ROUTES.CALENDAR)}
                        sx={outlinedHeaderButtonSx}
                    >
                        Calendar
                    </Button>
                </MasterHeaderActions>
            )}
            searchConfig={buildExtendedSearchConfig({
                searchQuery,
                onSearchChange: (q) => {
                    setSearchQuery(q);
                    setPage(0);
                },
                searchPlaceholder: 'Search by subject, related record, organization, contact, attendee...',
                pageIds: paginated.map((r) => r.id),
                allIds: embeddedInSearch ? filtered.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          activityService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching activities (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching activities.', severity: 'error' }));
                      },
                selectedIds,
                onSelectedIdsChange: setSelectedIds,
                page,
                rowsPerPage,
                totalRecords: totalCount,
                onPageChange: setPage,
                onBulkDelete: handleBulkDelete,
            })}
            columns={columns}
            data={paginated}
            keyExtractor={(a) => a.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]))}
            onToggleSelectAll={(checked) => setSelectedIds(checked ? paginated.map((a) => a.id) : [])}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(a) => router.push(ROUTES.ACTIVITY_DETAIL(a.id))}
            getEditHref={(a) => (canChange(a) ? ROUTES.ACTIVITY_EDIT(a.id) : undefined)}
            onDelete={handleDelete}
            canDeleteRow={(a) => canChange(a) && !isFollowUpActivity(a)}
            getRowHref={(a) => ROUTES.ACTIVITY_DETAIL(a.id)}
            onRowClick={(a) => setDrawerId(a.id)}
            activeRowId={drawerActivity?.id}
            viewTooltip="View Activity"
            editTooltip="Edit Activity"
            deleteTooltip="Delete Activity"
            emptyTitle="No activities found"
            emptyDescription="No activities in this window match your search and filters. Widen the date window or clear the filters."
            emptyActionLabel="New Activity"
            onEmptyAction={() => router.push(ROUTES.ACTIVITY_NEW)}
            emptyIcon={<EventNoteOutlinedIcon sx={{ fontSize: 48, color: 'var(--mui-palette-text-muted)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                entityLabel: 'Activities',
                onPageChange: setPage,
                onRowsPerPageChange: (n) => {
                    setRowsPerPage(n);
                    setPage(0);
                },
            }}
            drawer={
                <ActivityDetailDrawer
                    preloadWhenIdle
                    activity={drawerActivity}
                    activityId={drawerId}
                    open={Boolean(drawerId)}
                    onClose={closeDrawer}
                    onEdit={(id) => router.push(ROUTES.ACTIVITY_EDIT(id))}
                />
            }
            isDrawerOpen={Boolean(drawerId)}
            toast={
                <>
                    {scopePrompt.dialog}
                    <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((prev) => ({ ...prev, open: false }))} />
                </>
            }
        >
            <DataImportModal open={importOpen} entity="activities" onClose={() => setImportOpen(false)} />
        </CommonMasterView>
    );
}
