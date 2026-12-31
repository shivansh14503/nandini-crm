'use client';

import React, { Suspense, useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import MonetizationOnOutlinedIcon from '@mui/icons-material/MonetizationOnOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../common/scorecard/useModuleScorecard';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { CommonMasterView } from '../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../common/TableFilter';
import { MasterHeaderActions, type MasterExportConfig } from '../common/MasterHeaderActions';
import { buildExtendedSearchConfig } from '../common/buildExtendedSearchConfig';
import { AppToast } from '../common/AppToast';
import { RecordDrawerLink } from '@/components/common/RecordDrawerLink';
import { useSaveFlash } from '@/utils/saveFlash';
import { DataImportModal } from '../common/import/DataImportModal';
import { type DataTableFilterItem } from '../common/DataTable';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import type { Opportunity } from '@/types/opportunity.types';
import { opportunityAmountBeforeTax } from './master/stageScorecard';
import {
    useBulkDeleteOpportunities,
    useDropdownOptionLabel,
    useMasterData,
    useOpportunity,
    useOpportunityListPage,
    useOpportunityListSummary,
} from '@/hooks/queries';
import { opportunityService, type OpportunityListQuery } from '@/services/opportunity.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePermissions } from '@/hooks/usePermissions';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { OpportunityFilterTab, OpportunitySortField } from './master';
import { useSearchScope } from '../search/SearchScope';
import { opportunityProductNames, opportunityQuoteCreated, opportunityQuoteSent, useOpportunityColumns } from './opportunityColumns';
import { useOpportunitiesSearchResults } from './master/useOpportunitiesSearchResults';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDate, exportDateTime, exportList, exportMoney, exportUser } from '@/utils/exportCells';
import { ProductLinkFilter } from './master/ProductLinkFilter';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const OpportunityDetailDrawer = lazyOnOpen(() => import('./OpportunityDetailDrawer').then((m) => m.OpportunityDetailDrawer));

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Opportunity[] = [];
/** One or more CRM users (a username, or several comma-separated) by display name, joined with ', '. */
const exportUserNames = (value: string | null | undefined) => exportList((value ?? '').split(',').map((v) => exportUser(v.trim())), ', ');
export function OpportunitiesMasterView() {
    const router = useRouter();
    const { parentLocked } = usePermissions();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    const leadSourceLabel = useDropdownOptionLabel('shared_lead_source');
    const customerResponseLabel = useDropdownOptionLabel('opportunity_customer_response');
    // Re-renders once the user directory loads, so the export writes users' full names.
    useMasterData();

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, sorted and paged here (useOpportunitiesSearchResults below). The list itself
    // pages, filters and counts on the server (POST /api/opportunities/query and /summary), so it never downloads
    // every opportunity (or every quotation: its rows, and the search results', carry Quote Created / Quote Sent).
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Opportunity[];
    const bulkDeleteMutation = useBulkDeleteOpportunities();
    const [activeTab, setActiveTab] = useResetTab<OpportunityFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('opportunities');
    const [sortField, setSortField] = useState<OpportunitySortField>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Tracked by id so the drawer always shows the cached copy and closes if the deal is deleted.
    const [drawerOppId, setDrawerOppId] = useState<string | null>(null);
    // ── Declarative Column Definitions ────────────────────────────────────────
    const openDrawerRecord = useCallback((record: Opportunity) => setDrawerOppId(record.id), []);
    const columns = useOpportunityColumns(openDrawerRecord);
    const tableFilter = useTableFilter<Opportunity>({
        module: 'opportunities',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : opportunityService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field as OpportunitySortField);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    const [importOpen, setImportOpen] = useState(false);
    const [toast, setToast] = useState<{
        open: boolean;
        message: string;
        severity: 'success' | 'error' | 'info' | 'warning';
    }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its "saved" toast here and open the saved record in the drawer.
    useSaveFlash(ROUTES.OPPORTUNITIES, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerOppId(flash.recordId);
    });

    const goToFirstPage = useCallback(() => setPage(0), []);

    // ── Stage Cards & counts ──────────────────────────────────────────────────
    // One card per sales stage with its count and value before tax, until an admin sets up other cards (or switches
    // them off) under Admin › List Scorecards. Counted on the server, over the active pill.
    const resolution = useScorecardResolution('opportunities');
    const groupBy = resolution.groupBy ?? 'salesStage';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a stage count would be fetched, then replaced).
    const summaryQuery = useOpportunityListSummary({ criteria, pill: activeTab, groupBy, sumBy }, { enabled: !embeddedInSearch && !resolution.loading });
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillCounts = summaryQuery.data?.pills;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    const scorecard = useModuleScorecard<Opportunity>({
        module: 'opportunities',
        // The search results count their own (already loaded) rows.
        rows: embeddedInSearch ? tableFilter.filteredRows : undefined,
        counts: scorecardCounts,
        onActiveChange: goToFirstPage,
    });
    const { configured: scorecardConfigured, activeId: scorecardActiveId, matches: matchesScorecard } = scorecard;

    // ── Quick View Pills ──────────────────────────────────────────────────────
    // The sales stage (All / Qualification / ...) lives on the stage cards; the pills are other views and toggle
    // off on re-click, as on Leads. Counted on the server over the records left by the Filter dialog.
    const filterItems: DataTableFilterItem<OpportunityFilterTab>[] = useMemo(() => {
        const pills = pillCounts;
        return [
            {
                id: 'open',
                label: 'Active Pipeline',
                icon: <MonetizationOnOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pills?.open ?? 0,
                activeColor: 'var(--mui-palette-primary-main)',
            },
            {
                id: 'followup_today',
                label: 'Followup Today',
                icon: <TodayOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pills?.followup_today ?? 0,
                activeColor: 'var(--mui-palette-warning-main)',
            },
            {
                id: 'high_value',
                label: 'High Value (₹1L+)',
                icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pills?.high_value ?? 0,
                activeColor: 'var(--crm-violet-600)',
            },
            {
                id: 'my_deals',
                label: 'My Deals',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (pills?.my_deals ?? 0) : 0,
            },
        ];
    }, [pillCounts, currentUsername]);

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<OpportunityListQuery, 'page' | 'limit'>>(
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
    const pageQuery = useOpportunityListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records filtered, carded, searched, sorted and paged in the browser.
    const searchScopeRows = useMemo(
        () => (embeddedInSearch ? tableFilter.filteredRows.filter((o) => matchesScorecard(o)) : NO_RECORDS),
        [embeddedInSearch, tableFilter.filteredRows, matchesScorecard]
    );
    const searchResults = useOpportunitiesSearchResults({
        rows: searchScopeRows,
        enabled: embeddedInSearch,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
        leadSourceLabel,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedOpportunities = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the deal from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched deal is loaded, including ones the user can't open through the list API.)
    const drawerOnPage = drawerOppId ? (embeddedInSearch ? scopeRows : paginatedOpportunities).find((o) => o.id === drawerOppId) : undefined;
    const drawerDetail = useOpportunity(drawerOppId && !drawerOnPage ? drawerOppId : undefined);
    const selectedDrawerOpp = drawerOnPage ?? (drawerOppId ? (drawerDetail.data ?? null) : null);

    const showNumber = useShowRecordNumber();
    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    const handleSort = (field: OpportunitySortField) => {
        if (sortField === field) {
            setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    const handleSelectRow = (id: string) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
        );
    };

    const handleSelectAll = (checked?: boolean) => {
        if (checked) {
            setSelectedIds(paginatedOpportunities.map((o) => o.id));
        } else {
            setSelectedIds([]);
        }
    };

    const handleEdit = useCallback(
        (id: string) => {
            router.push(ROUTES.OPPORTUNITY_EDIT(id));
        },
        [router]
    );

    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (
            confirm(
                `Are you sure you want to delete ${count} selected opportunities?`
            )
        ) {
            try {
                await bulkDeleteMutation.mutateAsync(selectedIds);
                if (drawerOppId && selectedIds.includes(drawerOppId)) {
                    closeDrawer();
                }
                setSelectedIds([]);
                setToast({
                    open: true,
                    message: `${count} opportunities deleted successfully.`,
                    severity: 'success',
                });
            } catch {
                setToast({
                    open: true,
                    message: 'Failed to bulk delete opportunities.',
                    severity: 'error',
                });
            }
        }
    };

    // ── CSV Export ────────────────────────────────────────────────────────────
    // The table's columns first (same headers, same text), then the deal's other details.
    const csvColumns = useMemo<CsvColumn<Opportunity>[]>(
        () => [
            { header: 'Assigned to', value: (o) => exportUserNames(o.assignedTo) },
            { header: 'Quote Created', value: (o) => (opportunityQuoteCreated(o) ? 'Yes' : 'No') },
            ...(showNumber('opportunity') ? [{ header: 'Opp Number', value: (o: Opportunity) => o.opportunityCode }] : []),
            { header: 'Organization Name', value: (o) => o.organizationName },
            { header: 'Product Category', value: (o) => exportList(o.productCategory, ', ') },
            { header: 'Products', value: (o) => exportList(opportunityProductNames(o), ', ') },
            { header: 'Type', value: (o) => o.type },
            { header: 'Next Followup Date', value: (o) => exportDate(o.nextFollowupDate) },
            { header: 'Next Followup Time', value: (o) => o.nextFollowupTime },
            { header: 'Followup Type', value: (o) => o.followupType },
            { header: 'Sales Stage', value: (o) => o.salesStage },
            { header: 'Actual (Before Tax)', value: (o) => exportMoney(opportunityAmountBeforeTax(o)) },
            { header: 'Advance Amount', value: (o) => exportMoney(o.advanceAmount) },
            { header: 'Latest Remarks', value: (o) => o.remarks },
            { header: 'Quote Sent', value: (o) => (opportunityQuoteSent(o) ? 'Yes' : 'No') },
            { header: 'Closed Won On', value: (o) => exportDateTime(o.closedWonAt) },
            { header: 'Date Created', value: (o) => exportDateTime(o.createdAt) },
            { header: 'Contact', value: (o) => o.contact },
            { header: 'Contact Number', value: (o) => o.contactNumber },
            { header: 'Contact Email', value: (o) => o.contactEmail },
            { header: 'Lead Source', value: (o) => leadSourceLabel(o.leadSource) },
            { header: 'Lead Given By', value: (o) => exportUser(o.leadGivenBy) },
            { header: 'Referred By', value: (o) => o.referredBy },
            { header: 'Partner Company', value: (o) => o.partnerCompany },
            { header: 'Customer Response', value: (o) => customerResponseLabel(o.customerResponse) },
            { header: 'Gross Amount', value: (o) => exportMoney(o.totalAmount) },
            { header: 'Total Discount', value: (o) => exportMoney(o.totalDiscount) },
            { header: 'Lump Sum Discount', value: (o) => exportMoney(o.lumpSumDiscount) },
            { header: 'Total Tax', value: (o) => exportMoney(o.totalTax) },
            { header: 'Grand Total', value: (o) => exportMoney(o.grandTotal) },
            // Each line item's Tally Serial No (CRM-390), in line order.
            { header: 'Tally Serial No', value: (o) => [...new Set((o.lineItems ?? []).map((line) => line.tallySerialNo?.trim()).filter(Boolean))].join(', ') },
            { header: 'Invoice No', value: (o) => o.invoiceNo },
            { header: 'Invoice Date', value: (o) => exportDate(o.invoiceDate) },
            { header: 'Commission', value: (o) => o.commission },
            { header: 'Commission Amount', value: (o) => (o.commission === 'Yes' ? exportMoney(o.commissionAmount) : '') },
            { header: 'Commission Type', value: (o) => o.commissionType },
            { header: 'Add Document', value: (o) => o.addDocument },
            { header: 'Document No', value: (o) => o.documentNo },
            { header: 'Document Date', value: (o) => exportDate(o.documentDate) },
            { header: 'Created By', value: (o) => exportUser(o.createdBy) },
            { header: 'Last Updated', value: (o) => exportDateTime(o.updatedAt) },
        ],
        [showNumber, leadSourceLabel, customerResponseLabel]
    );
    const exportConfig: MasterExportConfig<Opportunity> = {
        fileName: 'opportunities',
        noun: { singular: 'opportunity', plural: 'opportunities' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: opportunityService.exportFieldSets, download: (file, signal) => opportunityService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        // Selected rows if any, else every deal matching the current view (all pages), in the table's order. The list
        // asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((o) => selected.has(o.id)) : searchResults.sortedRows;
            }
            const res = await opportunityService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'opportunities');
            return res.data;
        },
        columns: csvColumns,
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };

    // Row clicks only open the drawer; its eye button leads on to the detail page with the related modules.
    const closeDrawer = useCallback(() => setDrawerOppId(null), []);

    return (
        <CommonMasterView<Opportunity, OpportunityFilterTab>
            importEntity="opportunities"
            loading={listLoading}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            filterConfig={{
                filters: filterItems,
                activeFilter: activeTab,
                onFilterChange: (tab) => {
                    setActiveTab((prev) => (prev === tab ? 'all' : tab));
                    setPage(0);
                },
            }}
            tableId="opportunities"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh opportunities.', severity: 'error' }
                                : { open: true, message: 'Opportunities refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.OPPORTUNITY_NEW)}
                    newButtonLabel="New Opportunity"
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
                searchPlaceholder: 'Search by deal, company, contact, stage, amount...',
                pageIds: paginatedOpportunities.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          opportunityService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching opportunities (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching opportunities.', severity: 'error' }));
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
            data={paginatedOpportunities}
            keyExtractor={(o) => o.id}
            selectedIds={selectedIds}
            onToggleSelectRow={handleSelectRow}
            onToggleSelectAll={handleSelectAll}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={(f) => handleSort(f as OpportunitySortField)}
            onView={(o) => setDrawerOppId(o.id)}
            getEditHref={(o) => (parentLocked(o) ? undefined : ROUTES.OPPORTUNITY_EDIT(o.id))}
            getRowHref={(opp) => ROUTES.OPPORTUNITY_DETAIL(opp.id)}
            onRowClick={(opp) => setDrawerOppId(opp.id)}
            activeRowId={selectedDrawerOpp?.id}
            viewTooltip="View Deal Details"
            editTooltip="Edit Opportunity"
            emptyTitle="No opportunities in pipeline"
            emptyDescription="Create your first deal opportunity and track it from qualification to closed won."
            emptyActionLabel="Create Opportunity"
            onEmptyAction={() => router.push(ROUTES.OPPORTUNITY_NEW)}
            emptyIcon={<TrendingUpOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
            minHeight={300}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                onPageChange: setPage,
                onRowsPerPageChange: (r) => {
                    setRowsPerPage(r);
                    setPage(0);
                },
                hideWhenEmpty: true,
            }}
            drawer={
                <OpportunityDetailDrawer
                    preloadWhenIdle
                    opportunity={selectedDrawerOpp}
                    open={Boolean(selectedDrawerOpp)}
                    onClose={closeDrawer}
                    onEdit={handleEdit}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerOpp)}
            toast={
                <AppToast
                    open={toast.open}
                    message={toast.message}
                    severity={toast.severity}
                    // A save that also dropped a Product Category (CRM-191) says more: give it time to be read.
                    autoHideDuration={toast.severity === 'warning' ? 8000 : undefined}
                    onClose={() => setToast((prev) => ({ ...prev, open: false }))}
                />
            }
        >
            {/* A product's usage counts link here (?product=…&outcome=…): open the list with that filter applied. */}
            {!embeddedInSearch && (
                <Suspense fallback={null}>
                    <ProductLinkFilter apply={tableFilter.apply} />
                </Suspense>
            )}
            <DataImportModal
                open={importOpen}
                entity="opportunities"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="opportunities" open={setDrawerOppId} />}
        </CommonMasterView>
    );
}
