'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';

import {
    ModuleScorecardSummary,
    SCORECARD_ALL_ID,
    useModuleScorecard,
    useScorecardResolution,
    type ScorecardCounts,
} from '../common/scorecard/useModuleScorecard';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { CommonMasterView } from '../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../common/TableFilter';
import { MasterHeaderActions, type MasterExportConfig } from '../common/MasterHeaderActions';
import { DataImportModal } from '../common/import/DataImportModal';
import { buildExtendedSearchConfig } from '../common/buildExtendedSearchConfig';
import { AppToast } from '../common/AppToast';
import { type DataTableFilterItem } from '../common/DataTable';
import { RecordDrawerLink } from '@/components/common/RecordDrawerLink';
import { useSaveFlash } from '@/utils/saveFlash';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import type { Contract } from '@/types/contract.types';
import { useBulkDeleteContracts, useContract, useContractListPage, useContractListSummary, useDeleteContract } from '@/hooks/queries';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { contractService, type ContractListQuery } from '@/services/contract.service';
import { useSearchScope } from '../search/SearchScope';
import { contractCsvColumns, useContractColumns } from './contractColumns';
import { useContractsSearchResults } from './master/useContractsSearchResults';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const ContractDetailDrawer = lazyOnOpen(() => import('./ContractDetailDrawer').then((m) => m.ContractDetailDrawer));

/** Quick-view pills ('all' = none picked); the status lives on the status cards. */
export type ContractFilterTab = 'all' | 'my_contracts' | 'expiring_soon';
const CONTRACT_FILTER_TABS: readonly ContractFilterTab[] = ['all', 'my_contracts', 'expiring_soon'];
const isContractFilterTab = (value: string | undefined): value is ContractFilterTab =>
    (CONTRACT_FILTER_TABS as readonly string[]).includes(value ?? '');
/** Any column's field key: the table sorts on the row's value, including columns added from the form. */
export type ContractSortField = string;

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Contract[] = [];

export interface ContractsMasterViewProps {
    /** `?view=expiring_soon` / `?view=my_contracts` (the morning summary email's links): the pill to start on. */
    view?: string;
}

export function ContractsMasterView({ view: initialView }: ContractsMasterViewProps) {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, sorted and paged here (useContractsSearchResults). The list itself pages,
    // filters and counts on the server (POST /api/contracts/query and /summary), so it never downloads every contract.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Contract[];
    const deleteMutation = useDeleteContract();
    const bulkDeleteMutation = useBulkDeleteContracts();
    const [activeTab, setActiveTab] = useResetTab<ContractFilterTab>(isContractFilterTab(initialView) ? initialView : 'all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('contracts');
    const [sortField, setSortField] = useState<ContractSortField>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Tracked by id so the drawer always shows the cached copy and closes if the contract is deleted.
    const [drawerContractId, setDrawerContractId] = useState<string | null>(null);
    const [importOpen, setImportOpen] = useState(false);
    // ── Columns ───────────────────────────────────────────────────────────────
    const openDrawerRecord = useCallback((record: Contract) => setDrawerContractId(record.id), []);
    const columns = useContractColumns(openDrawerRecord);
    const tableFilter = useTableFilter<Contract>({
        module: 'contracts',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : contractService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its "saved" toast here and open the saved record in the drawer.
    useSaveFlash(ROUTES.CONTRACTS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerContractId(flash.recordId);
    });

    // Row clicks only open the drawer; its eye button leads on to the detail page with the related modules.
    const closeDrawer = useCallback(() => setDrawerContractId(null), []);
    const showNumber = useShowRecordNumber();
    const goToFirstPage = useCallback(() => setPage(0), []);

    // ── Status Cards & counts ─────────────────────────────────────────────────
    // One card per contract status with its count and Contract Value. Admins recolor / hide statuses, count by
    // another dropdown or total another amount (or switch the cards off) under Admin › List Scorecards. The cards
    // count on the server, over the active pill.
    const resolution = useScorecardResolution('contracts');
    const groupBy = resolution.groupBy ?? 'status';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a status count would be fetched, then replaced).
    const summaryQuery = useContractListSummary(
        { criteria, pill: activeTab, groupBy, sumBy },
        { enabled: !embeddedInSearch && !resolution.loading }
    );
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillCounts = summaryQuery.data?.pills;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    const scorecard = useModuleScorecard<Contract>({ module: 'contracts', counts: scorecardCounts, onActiveChange: goToFirstPage });
    const { configured: scorecardConfigured, activeId: scorecardActiveId } = scorecard;

    // ── Quick View Pills ──────────────────────────────────────────────────────
    // The status lives on the status cards; the pills are other views and toggle off on re-click, as on Quotations.
    // They count the records left by the Filter dialog; "today" is the business day on the server.
    const filterItems: DataTableFilterItem<ContractFilterTab>[] = useMemo(
        () => [
            {
                id: 'my_contracts',
                label: 'My Contracts',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (pillCounts?.my_contracts ?? 0) : 0,
            },
            {
                id: 'expiring_soon',
                label: 'Expiring in 30 Days',
                icon: <EventBusyOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pillCounts?.expiring_soon ?? 0,
                activeColor: 'var(--crm-amber-700)',
            },
        ],
        [pillCounts, currentUsername]
    );

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<ContractListQuery, 'page' | 'limit'>>(
        () => ({
            search: search || undefined,
            sortBy: sortField,
            sortOrder,
            criteria,
            pill: activeTab,
            card: scorecardConfigured && scorecardActiveId !== SCORECARD_ALL_ID ? { fieldKey: groupBy, value: scorecardActiveId } : null,
        }),
        [search, sortField, sortOrder, criteria, activeTab, scorecardConfigured, scorecardActiveId, groupBy]
    );
    const pageQuery = useContractListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records filtered, searched, sorted and paged in the browser.
    const searchResults = useContractsSearchResults({
        rows: tableFilter.filteredRows,
        enabled: embeddedInSearch,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedContracts = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the contract from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched contract is loaded, including ones the user can't open through the list API.)
    const drawerOnPage = drawerContractId
        ? (embeddedInSearch ? scopeRows : paginatedContracts).find((c) => c.id === drawerContractId)
        : undefined;
    const drawerDetail = useContract(drawerContractId && !drawerOnPage ? drawerContractId : undefined);
    const selectedDrawerContract = drawerOnPage ?? (drawerContractId ? (drawerDetail.data ?? null) : null);

    const handleDelete = async (contract: Contract) => {
        const label = showNumber('contract') && contract.contractNumber ? `"${contract.contractNumber}"` : 'this contract';
        if (!window.confirm(`Are you sure you want to delete ${label}?`)) return;
        try {
            await deleteMutation.mutateAsync(contract.id);
            if (drawerContractId === contract.id) closeDrawer();
            setToast({ open: true, message: 'Contract deleted successfully.', severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete contract.', severity: 'error' });
        }
    };

    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (!window.confirm(`Are you sure you want to delete ${count} selected contract(s)?`)) return;
        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            if (drawerContractId && selectedIds.includes(drawerContractId)) closeDrawer();
            setSelectedIds([]);
            setToast({ open: true, message: `${count} contract(s) deleted successfully.`, severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete contracts.', severity: 'error' });
        }
    };

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    // ── Export ────────────────────────────────────────────────────────────────
    // The selected contracts, else every contract in the current pill / status card / search / Filter view (all
    // pages), in the table's order. The list asks the server for them; the search results already hold theirs.
    const exportConfig: MasterExportConfig<Contract> = {
        fileName: 'contracts',
        noun: { singular: 'contract', plural: 'contracts' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: contractService.exportFieldSets, download: (file, signal) => contractService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((c) => selected.has(c.id)) : searchResults.sortedRows;
            }
            const res = await contractService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'contracts');
            return res.data;
        },
        columns: contractCsvColumns(showNumber('contract')),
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

    return (
        <CommonMasterView<Contract, ContractFilterTab>
            importEntity="contracts"
            loading={listLoading}
            breadcrumbItems={[{ label: 'Support' }, { label: 'Contracts' }]}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            filterConfig={{
                filters: filterItems,
                activeFilter: activeTab,
                onFilterChange: (tab) => {
                    setActiveTab((prev) => (prev === tab ? 'all' : tab));
                    setPage(0);
                },
            }}
            tableId="contracts"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh contracts.', severity: 'error' }
                                : { open: true, message: 'Contracts refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.CONTRACT_NEW)}
                    newButtonLabel="New Contract"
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
                searchPlaceholder: 'Search by title, organization, contact, opportunity...',
                pageIds: paginatedContracts.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          contractService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching contracts (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching contracts.', severity: 'error' }));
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
            data={paginatedContracts}
            keyExtractor={(c) => c.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]))}
            onToggleSelectAll={(checked) => setSelectedIds(checked ? paginatedContracts.map((c) => c.id) : [])}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(c) => router.push(ROUTES.CONTRACT_DETAIL(c.id))}
            getEditHref={(c) => ROUTES.CONTRACT_EDIT(c.id)}
            onDelete={handleDelete}
            getRowHref={(c) => ROUTES.CONTRACT_DETAIL(c.id)}
            onRowClick={(c) => setDrawerContractId(c.id)}
            activeRowId={selectedDrawerContract?.id}
            viewTooltip="View Contract"
            editTooltip="Edit Contract"
            deleteTooltip="Delete Contract"
            emptyTitle="No contracts found"
            emptyDescription="No contracts match your current search and filter criteria."
            emptyActionLabel="New Contract"
            onEmptyAction={() => router.push(ROUTES.CONTRACT_NEW)}
            emptyIcon={<HistoryEduOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                entityLabel: 'Contracts',
                onPageChange: setPage,
                onRowsPerPageChange: (n) => {
                    setRowsPerPage(n);
                    setPage(0);
                },
            }}
            drawer={
                <ContractDetailDrawer
                    preloadWhenIdle
                    contract={selectedDrawerContract}
                    open={Boolean(selectedDrawerContract)}
                    onClose={closeDrawer}
                    onEdit={(id) => router.push(ROUTES.CONTRACT_EDIT(id))}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerContract)}
            toast={
                <AppToast
                    open={toast.open}
                    message={toast.message}
                    severity={toast.severity}
                    onClose={() => setToast((prev) => ({ ...prev, open: false }))}
                />
            }
        >
            <DataImportModal
                open={importOpen}
                entity="contracts"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="contracts" open={setDrawerContractId} />}
        </CommonMasterView>
    );
}
