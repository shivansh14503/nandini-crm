'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import ConnectWithoutContactOutlinedIcon from '@mui/icons-material/ConnectWithoutContactOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutlineOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import { CommonMasterView } from '../../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../../common/TableFilter';
import { MasterHeaderActions, type MasterExportConfig } from '../../common/MasterHeaderActions';
import { DataImportModal } from '../../common/import/DataImportModal';
import { buildExtendedSearchConfig } from '../../common/buildExtendedSearchConfig';
import { AppToast } from '../../common/AppToast';
import { RecordDrawerLink } from '@/components/common/RecordDrawerLink';
import { useSaveFlash } from '@/utils/saveFlash';
import { type DataTableFilterItem } from '../../common/DataTable';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useBulkDeleteReferrals, useMasterData, useReferral, useReferralListPage, useReferralListSummary } from '@/hooks/queries';
import { referralService, type ReferralListQuery } from '@/services/referral.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { ACTIVE_REFERRAL_STATUS, type Referral } from '@/types/referral.types';
import { useSearchScope } from '../../search/SearchScope';
import { REFERRAL_CSV_COLUMNS, useReferralColumns } from './referralColumns';
import { useReferralsSearchResults } from './useReferralsSearchResults';
import { scorecardCountsFromSummary } from '../../common/scorecard/scorecardItems';
import {
    ModuleScorecardSummary,
    SCORECARD_ALL_ID,
    useModuleScorecard,
    useScorecardResolution,
    type ScorecardCounts,
} from '../../common/scorecard/useModuleScorecard';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const ReferralDetailDrawer = lazyOnOpen(() => import('../ReferralDetailDrawer').then((m) => m.ReferralDetailDrawer));

export type ReferralFilterTab = 'all' | 'active' | 'inactive' | 'my_referrals';

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Referral[] = [];

export function ReferralsMasterView() {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    // Re-renders once the user directory loads, so Assigned To (table and export) shows full names.
    useMasterData();

    // On the global search results page the table shows the matched records (already loaded) instead of this list:
    // those few rows are filtered, counted, searched, sorted and paged here (useReferralsSearchResults). The list
    // itself pages, filters and counts on the server (POST /api/referrals/query and /summary), so it never downloads
    // every referral.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Referral[];
    const bulkDeleteMutation = useBulkDeleteReferrals();
    const [activeTab, setActiveTab] = useResetTab<ReferralFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('referrals');
    const [sortField, setSortField] = useState<string>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    const [drawerId, setDrawerId] = useState<string | null>(null);
    const [importOpen, setImportOpen] = useState(false);
    const openDrawerRecord = useCallback((record: Referral) => setDrawerId(record.id), []);
    const columns = useReferralColumns(openDrawerRecord);
    const tableFilter = useTableFilter<Referral>({
        module: 'referrals',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : referralService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    /** Search results only: the matched records left by the Filter dialog (pills, cards and search work on these). */
    const scopeFiltered = tableFilter.filteredRows;
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its "saved" toast here and open the saved record in the drawer.
    useSaveFlash(ROUTES.REFERRALS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerId(flash.recordId);
    });

    const inTab = useCallback(
        (r: Referral, tab: ReferralFilterTab) => {
            if (tab === 'active') return r.status === ACTIVE_REFERRAL_STATUS;
            if (tab === 'inactive') return r.status !== ACTIVE_REFERRAL_STATUS;
            if (tab === 'my_referrals') return Boolean(currentUsername) && r.assignedTo === currentUsername;
            return true;
        },
        [currentUsername]
    );

    // ── Scorecard & counts ────────────────────────────────────────────────────
    // Cards appear once an admin saves a scorecard (Admin › List Scorecards); the list counts them on the server, by
    // the scorecard's field, over the active pill. The search results count their own rows.
    const goToFirstPage = useCallback(() => setPage(0), []);
    const resolution = useScorecardResolution('referrals');
    const groupBy = resolution.groupBy ?? 'status';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a status count would be fetched, then replaced).
    const summaryQuery = useReferralListSummary(
        { criteria, pill: activeTab, groupBy, sumBy },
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
    const scopeTabRows = useMemo(
        () => (embeddedInSearch ? scopeFiltered.filter((r) => inTab(r, activeTab)) : NO_RECORDS),
        [embeddedInSearch, scopeFiltered, inTab, activeTab]
    );
    const scorecard = useModuleScorecard<Referral>({
        module: 'referrals',
        rows: scopeTabRows,
        counts: embeddedInSearch ? undefined : scorecardCounts,
        onActiveChange: goToFirstPage,
    });
    const { configured: scorecardConfigured, activeId: scorecardActiveId, matches: matchesScorecard } = scorecard;

    // ── Quick View Pills ──────────────────────────────────────────────────────
    const filterItems: DataTableFilterItem<ReferralFilterTab>[] = useMemo(() => {
        const count = (tab: ReferralFilterTab): number => {
            if (embeddedInSearch) return scopeFiltered.filter((r) => inTab(r, tab)).length;
            if (tab === 'all') return pillSummary?.total ?? 0;
            if (tab === 'my_referrals' && !currentUsername) return 0;
            return pillSummary?.pills[tab] ?? 0;
        };
        return [
            { id: 'all', label: 'All Referrals', icon: <ConnectWithoutContactOutlinedIcon sx={{ fontSize: 16 }} />, count: count('all') },
            { id: 'active', label: 'Active', icon: <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />, count: count('active') },
            { id: 'inactive', label: 'Inactive', icon: <PauseCircleOutlineIcon sx={{ fontSize: 16 }} />, count: count('inactive') },
            { id: 'my_referrals', label: 'My Referrals', icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />, count: count('my_referrals') },
        ];
    }, [embeddedInSearch, scopeFiltered, inTab, pillSummary, currentUsername]);

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<ReferralListQuery, 'page' | 'limit'>>(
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
    const pageQuery = useReferralListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records narrowed by the pill and card, searched, sorted and paged in the browser.
    const scopeCardRows = useMemo(() => scopeTabRows.filter(matchesScorecard), [scopeTabRows, matchesScorecard]);
    const searchResults = useReferralsSearchResults({
        rows: scopeCardRows,
        enabled: embeddedInSearch,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginated = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the referral from the page, else (opened from a save, or paged away) loads it by id.
    const drawerOnPage = drawerId ? (embeddedInSearch ? scopeRows : paginated).find((r) => r.id === drawerId) : undefined;
    const drawerDetail = useReferral(drawerId && !drawerOnPage ? drawerId : undefined);
    const selectedDrawerReferral = drawerOnPage ?? (drawerId ? (drawerDetail.data ?? null) : null);

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    const handleSort = (field: string) => {
        if (sortField === field) {
            setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    const handleBulkDelete = async () => {
        if (!window.confirm(`Delete ${selectedIds.length} selected referral(s)?`)) return;
        const count = selectedIds.length;
        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            setSelectedIds([]);
            setToast({ open: true, message: `${count} referral(s) deleted successfully.`, severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete referrals.', severity: 'error' });
        }
    };

    const closeDrawer = useCallback(() => setDrawerId(null), []);

    /** Export button: the selected referrals, otherwise every referral in the current view (all pages), in the table's order. */
    const exportConfig: MasterExportConfig<Referral> = {
        fileName: 'referrals',
        noun: { singular: 'referral', plural: 'referrals' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: referralService.exportFieldSets, download: (file, signal) => referralService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        // The list asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((r) => selected.has(r.id)) : searchResults.sortedRows;
            }
            const res = await referralService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'referrals');
            return res.data;
        },
        columns: REFERRAL_CSV_COLUMNS,
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };

    return (
        <CommonMasterView<Referral, ReferralFilterTab>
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
            tableId="referrals"
            importEntity="referrals"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh referrals.', severity: 'error' }
                                : { open: true, message: 'Referrals refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.REFERRAL_NEW)}
                    newButtonLabel="New Referral"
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
                searchPlaceholder: 'Search by name, company, phone, email...',
                pageIds: paginated.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          referralService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching referrals (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching referrals.', severity: 'error' }));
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
            keyExtractor={(r) => r.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))}
            onToggleSelectAll={(checked) => setSelectedIds(checked ? paginated.map((r) => r.id) : [])}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(r) => router.push(ROUTES.REFERRAL_DETAIL(r.id))}
            getEditHref={(r) => ROUTES.REFERRAL_EDIT(r.id)}
            getRowHref={(r) => ROUTES.REFERRAL_DETAIL(r.id)}
            onRowClick={(r) => setDrawerId(r.id)}
            activeRowId={selectedDrawerReferral?.id}
            viewTooltip="View Referral"
            editTooltip="Edit Referral"
            emptyTitle="No referrals recorded yet"
            emptyDescription="Add the partners, agents and clients who refer business. Active referrals can be picked as Referred By on leads."
            emptyActionLabel="Create Referral"
            onEmptyAction={() => router.push(ROUTES.REFERRAL_NEW)}
            emptyIcon={<ConnectWithoutContactOutlinedIcon sx={{ fontSize: 48, color: 'var(--mui-palette-text-muted)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                onPageChange: setPage,
                onRowsPerPageChange: (size) => {
                    setRowsPerPage(size);
                    setPage(0);
                },
                hideWhenEmpty: true,
            }}
            drawer={<ReferralDetailDrawer preloadWhenIdle referral={selectedDrawerReferral} open={Boolean(selectedDrawerReferral)} onClose={closeDrawer} />}
            isDrawerOpen={Boolean(selectedDrawerReferral)}
            toast={
                <AppToast
                    open={toast.open}
                    message={toast.message}
                    severity={toast.severity}
                    onClose={() => setToast((prev) => ({ ...prev, open: false }))}
                />
            }
        >
            <DataImportModal open={importOpen} entity="referrals" onClose={() => setImportOpen(false)} />
            {!embeddedInSearch && <RecordDrawerLink module="referrals" open={setDrawerId} />}
        </CommonMasterView>
    );
}
