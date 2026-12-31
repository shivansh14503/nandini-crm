'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import PendingActionsOutlinedIcon from '@mui/icons-material/PendingActionsOutlined';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import NewReleasesOutlinedIcon from '@mui/icons-material/NewReleasesOutlined';
import TimerOffOutlinedIcon from '@mui/icons-material/TimerOffOutlined';
import { SLA_STATE_LABELS, clockText, currentClock, slaStateAt } from '@/components/sla/slaUi';
import { useNow } from '@/hooks/useNow';
import { businessNow, serverNow } from '@/utils/businessClock';
import { CommonMasterView } from '../../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../../common/TableFilter';
import { MasterHeaderActions, type MasterExportConfig } from '../../common/MasterHeaderActions';
import { buildExtendedSearchConfig } from '../../common/buildExtendedSearchConfig';
import { AppToast } from '../../common/AppToast';
import { RecordDrawerLink } from '@/components/common/RecordDrawerLink';
import { useSaveFlash } from '@/utils/saveFlash';
import { DataImportModal } from '../../common/import/DataImportModal';
import { type DataTableFilterItem } from '../../common/DataTable';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { isTicketOverdue, type Ticket } from '@/types/ticket.types';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDateTime, exportUser, exportYesNo } from '@/utils/exportCells';
import { DEFAULT_DISPLAY_FORMATS, formatWallClock } from '@/lib/display-formats/displayFormats';
import { isWallClock } from '@/utils/zonedTime';
import { useBulkDeleteTickets, useMasterData, useTicket, useTicketListPage, useTicketListSummary } from '@/hooks/queries';
import { ticketService, type TicketListQuery } from '@/services/ticket.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { TicketFilterTab } from './types';
import { useHelpdeskTeamOptions } from '@/hooks/queries/useHelpdeskTeams';
import { ticketInTab, useTicketsSearchResults } from './useTicketsSearchResults';
import { useSearchScope } from '../../search/SearchScope';
import { scorecardCountsFromSummary } from '../../common/scorecard/scorecardItems';
import { useTicketColumns } from './ticketColumns';
import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../../common/scorecard/useModuleScorecard';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const TicketDetailDrawer = lazyOnOpen(() => import('../TicketDetailDrawer').then((m) => m.TicketDetailDrawer));

/**
 * Due date export cell: a `YYYY-MM-DDTHH:mm` wall clock is written as it is (it is already business-clock time, so it
 * must not be re-read in the browser's zone); an ISO instant goes through the shared export formatter.
 */
const exportTicketDue = (value: string | undefined): string =>
    isWallClock(value) ? formatWallClock(value, DEFAULT_DISPLAY_FORMATS, { legacyTime: 'hh:mm A' }) : exportDateTime(value);

/**
 * CSV export columns: the list table's columns in the same order and with the same headers (Ticket No. only while
 * ticket numbers are shown), then the ticket's other scalar fields. Long text fields (problem, resolution, RCA…) are
 * left out.
 */
/** "Resolution: Overdue by 2h (Breached)", as the SLA column reads; empty without a policy. */
function exportSla(t: Ticket): string {
    const now = serverNow();
    const current = t.sla ? currentClock(t.sla) : null;
    return t.sla && current ? `${current.label}: ${clockText(current.clock, now)} (${SLA_STATE_LABELS[slaStateAt(t.sla, now)]})` : '';
}

const ticketCsvColumns = (showTicketNumber: boolean): CsvColumn<Ticket>[] => [
    ...(showTicketNumber ? [{ header: 'Ticket No.', value: (t: Ticket) => t.ticketNumber }] : []),
    { header: 'Subject', value: (t) => t.ticketSubject || t.problemReported },
    { header: 'Organization', value: (t) => t.organizationName },
    { header: 'Contact', value: (t) => t.contact },
    { header: 'Contact Number', value: (t) => t.contactNumber },
    { header: 'Priority', value: (t) => t.ticketPriority },
    { header: 'Status', value: (t) => t.ticketStatus },
    { header: 'Nature of Call', value: (t) => t.natureOfCall },
    { header: 'Due Date', value: (t) => exportTicketDue(t.dueDate) },
    { header: 'Overdue', value: (t) => exportYesNo(isTicketOverdue(t, businessNow())) },
    { header: 'SLA', value: (t) => exportSla(t) },
    { header: 'Helpdesk Team', value: (t) => t.team ?? '' },
    { header: 'Assigned To', value: (t) => exportUser(t.assignedTo) },
    { header: 'Contact Email', value: (t) => t.contactEmail },
    { header: 'Source', value: (t) => t.source },
    { header: 'Support Type', value: (t) => t.supportType },
    { header: 'Support Mode', value: (t) => t.supportMode },
    { header: 'Active AMC', value: (t) => exportYesNo(t.amcFlag) },
    { header: 'Active Cloud', value: (t) => exportYesNo(t.cloudFlag) },
    { header: 'Left Job', value: (t) => t.leftJob },
    { header: 'Account Address', value: (t) => t.accountAddress },
    { header: 'Created By', value: (t) => exportUser(t.createdBy) },
    { header: 'Date Created', value: (t) => exportDateTime(t.createdAt) },
    { header: 'Last Updated', value: (t) => exportDateTime(t.updatedAt) },
];

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Ticket[] = [];
const NO_TEAMS: readonly number[] = [];
export function TicketsMasterView() {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    // The helpdesk teams the user is in or leads: the "Unassigned in my teams" tab is theirs only.
    const myTeams = useHelpdeskTeamOptions().data?.mine ?? NO_TEAMS;
    // Re-renders once the user directory loads, so the export's user columns show full names.
    useMasterData();

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, sorted and paged here (useTicketsSearchResults). The list itself pages, filters
    // and counts on the server (POST /api/tickets/query and /summary), so it never downloads every ticket.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Ticket[];
    const bulkDeleteMutation = useBulkDeleteTickets();
    const [activeTab, setActiveTab] = useResetTab<TicketFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('tickets');
    const [sortField, setSortField] = useState<string>('ticketNumber');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Tracked by id so the drawer always shows the cached copy and closes if the ticket is deleted.
    const [drawerTicketId, setDrawerTicketId] = useState<string | null>(null);
    // The search results sort their own rows into the Recently Added and SLA Breached tabs by the clock. The list asks the
    // server, and its cells tell the time themselves: the page needn't be drawn again every minute.
    const now = useNow(embeddedInSearch).getTime();
    // ── Declarative Column Definitions ────────────────────────────────────────
    const openDrawerRecord = useCallback((record: Ticket) => setDrawerTicketId(record.id), []);
    const columns = useTicketColumns(openDrawerRecord);
    const tableFilter = useTableFilter<Ticket>({
        module: 'tickets',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : ticketService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    /** Search results only: the matched records left by the Filter dialog (tabs, cards and search work on these). */
    const scopeFiltered = tableFilter.filteredRows;
    const [importOpen, setImportOpen] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'info' | 'error' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its "saved" toast here and open the saved record in the drawer.
    useSaveFlash(ROUTES.TICKETS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerTicketId(flash.recordId);
    });

    const showNumber = useShowRecordNumber();

    // ── Scorecard & counts ────────────────────────────────────────────────────
    // Cards appear once an admin saves a scorecard (Admin › List Scorecards); the list counts them on the server, by
    // the scorecard's field, over the active tab. The search results count their own rows.
    const goToFirstPage = useCallback(() => setPage(0), []);
    const resolution = useScorecardResolution('tickets');
    const groupBy = resolution.groupBy ?? 'ticketStatus';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a status count would be fetched, then replaced).
    const summaryQuery = useTicketListSummary({ criteria, pill: activeTab, groupBy, sumBy }, { enabled: !embeddedInSearch && !resolution.loading });
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillSummary = summaryQuery.data;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    /** Search results only: the matched records in the active tab (what their cards count). */
    const scopeTabRows = useMemo(
        () => (embeddedInSearch ? scopeFiltered.filter((t) => ticketInTab(t, activeTab, currentUsername, now, myTeams)) : NO_RECORDS),
        [embeddedInSearch, scopeFiltered, activeTab, currentUsername, now, myTeams]
    );
    const scorecard = useModuleScorecard<Ticket>({
        module: 'tickets',
        rows: scopeTabRows,
        counts: embeddedInSearch ? undefined : scorecardCounts,
        onActiveChange: goToFirstPage,
    });
    const { configured: scorecardConfigured, activeId: scorecardActiveId, matches: matchesScorecard } = scorecard;

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<TicketListQuery, 'page' | 'limit'>>(
        () => ({
            search: search || undefined,
            sortBy: sortField,
            sortOrder,
            criteria,
            pill: activeTab,
            bucket: 'all',
            card: scorecardConfigured && scorecardActiveId !== SCORECARD_ALL_ID ? { fieldKey: groupBy, value: scorecardActiveId } : null,
        }),
        [search, sortField, sortOrder, criteria, activeTab, scorecardConfigured, scorecardActiveId, groupBy]
    );
    const pageQuery = useTicketListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records narrowed by the tab and card, searched, sorted and paged in the browser.
    const scopeCardRows = useMemo(() => scopeTabRows.filter(matchesScorecard), [scopeTabRows, matchesScorecard]);
    const searchResults = useTicketsSearchResults({
        rows: scopeCardRows,
        enabled: embeddedInSearch,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedTickets = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the ticket from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched ticket is loaded, including ones the user can't open through the list API.)
    const drawerOnPage = drawerTicketId ? (embeddedInSearch ? scopeRows : paginatedTickets).find((t) => t.id === drawerTicketId) : undefined;
    const drawerDetail = useTicket(drawerTicketId && !drawerOnPage ? drawerTicketId : undefined);
    const selectedDrawerTicket = drawerOnPage ?? (drawerTicketId ? (drawerDetail.data ?? null) : null);

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    const handleSort = (field: string) => {
        if (sortField === field) {
            setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    const handleToggleSelectAll = (checked?: boolean) => {
        setSelectedIds(checked ? paginatedTickets.map((t) => t.id) : []);
    };

    const handleToggleSelectRow = (id: string) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id]));
    };

    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (!window.confirm(`Delete ${count} ticket(s)?`)) return;
        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            setSelectedIds([]);
            setToast({ open: true, message: `${count} ticket(s) deleted.`, severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete tickets.', severity: 'error' });
        }
    };

    // ── Filter Tabs Configuration ─────────────────────────────────────────────
    const filterItems: DataTableFilterItem<TicketFilterTab>[] = useMemo(() => {
        const count = (tab: TicketFilterTab): number => {
            if (embeddedInSearch) return scopeFiltered.filter((t) => ticketInTab(t, tab, currentUsername, now, myTeams)).length;
            if (tab === 'all') return pillSummary?.total ?? 0;
            if (tab === 'my' && !currentUsername) return 0;
            return pillSummary?.pills[tab] ?? 0;
        };
        return [
            { id: 'all', label: 'All Tickets', icon: <ConfirmationNumberOutlinedIcon sx={{ fontSize: 16 }} />, count: count('all') },
            { id: 'my', label: 'My Tickets', icon: <PersonOutlinedIcon sx={{ fontSize: 16 }} />, count: count('my') },
            // Only for people in (or leading) a helpdesk team.
            ...(myTeams.length ? [{ id: 'team_queue' as const, label: 'Unassigned in my teams', icon: <GroupsOutlinedIcon sx={{ fontSize: 16 }} />, count: count('team_queue') }] : []),
            { id: 'open', label: 'Open Tickets', icon: <PendingActionsOutlinedIcon sx={{ fontSize: 16 }} />, count: count('open') },
            { id: 'high_priority', label: 'High Priority', icon: <PriorityHighIcon sx={{ fontSize: 16 }} />, count: count('high_priority') },
            { id: 'recently_added', label: 'Recently Added', icon: <NewReleasesOutlinedIcon sx={{ fontSize: 16 }} />, count: count('recently_added') },
            { id: 'sla_breached', label: 'SLA Breached', icon: <TimerOffOutlinedIcon sx={{ fontSize: 16 }} />, count: count('sla_breached') },
        ];
    }, [embeddedInSearch, scopeFiltered, currentUsername, now, pillSummary, myTeams]);

    // Export: the selected tickets, else every ticket in the current tab / card / search / filter (all pages), in table
    // order. The list asks the server for them; the search results already hold theirs.
    const exportConfig: MasterExportConfig<Ticket> = {
        fileName: 'tickets',
        noun: { singular: 'ticket', plural: 'tickets' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: ticketService.exportFieldSets, download: (file, signal) => ticketService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((t) => selected.has(t.id)) : searchResults.sortedRows;
            }
            const res = await ticketService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'tickets');
            return res.data;
        },
        columns: ticketCsvColumns(showNumber('ticket')),
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };

    // Row clicks only open the drawer; its eye button leads on to the detail page with the related modules.
    const closeDrawer = useCallback(() => setDrawerTicketId(null), []);

    return (
        <CommonMasterView<Ticket, TicketFilterTab>
            importEntity="tickets"
            loading={listLoading}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            filterConfig={{
                filters: filterItems,
                activeFilter: activeTab,
                onFilterChange: (tab) => {
                    setActiveTab(tab);
                    setPage(0);
                },
            }}
            tableId="tickets"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh tickets.', severity: 'error' }
                                : { open: true, message: 'Tickets refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.TICKET_NEW)}
                    newButtonLabel="New Ticket"
                    onImportClick={() => setImportOpen(true)}
                    exportConfig={exportConfig}
                />
            )}
            searchConfig={buildExtendedSearchConfig({
                searchQuery,
                onSearchChange: (q) => {
                    setSearchQuery(q);
                    setPage(0);
                },
                searchPlaceholder: 'Search by ticket #, subject, organization, contact...',
                pageIds: paginatedTickets.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          ticketService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching tickets (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching tickets.', severity: 'error' }));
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
            data={paginatedTickets}
            keyExtractor={(t) => t.id}
            selectedIds={selectedIds}
            onToggleSelectRow={handleToggleSelectRow}
            onToggleSelectAll={handleToggleSelectAll}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(t) => router.push(ROUTES.TICKET_DETAIL(t.id))}
            getEditHref={(t) => ROUTES.TICKET_EDIT(t.id)}
            getRowHref={(t) => ROUTES.TICKET_DETAIL(t.id)}
            onRowClick={(t) => setDrawerTicketId(t.id)}
            activeRowId={selectedDrawerTicket?.id}
            viewTooltip="View Ticket"
            editTooltip="Edit Ticket"
            emptyTitle="No tickets found"
            emptyDescription="No support tickets match your current search and filter criteria."
            emptyActionLabel="Log Ticket"
            onEmptyAction={() => router.push(ROUTES.TICKET_NEW)}
            emptyIcon={<ConfirmationNumberOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                onPageChange: setPage,
                onRowsPerPageChange: (n) => {
                    setRowsPerPage(n);
                    setPage(0);
                },
            }}
            drawer={
                <TicketDetailDrawer
                    preloadWhenIdle
                    ticket={selectedDrawerTicket}
                    open={Boolean(selectedDrawerTicket)}
                    onClose={closeDrawer}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerTicket)}
            toast={
                <AppToast
                    open={toast.open}
                    message={toast.message}
                    severity={toast.severity}
                    onClose={() => setToast((t) => ({ ...t, open: false }))}
                />
            }
        >
            <DataImportModal
                open={importOpen}
                entity="tickets"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="tickets" open={setDrawerTicketId} />}
        </CommonMasterView>
    );
}
