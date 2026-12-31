'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import { Button } from '@mui/material';

import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../common/scorecard/useModuleScorecard';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { CommonMasterView } from '../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../common/TableFilter';
import { MasterHeaderActions, outlinedHeaderButtonSx, type MasterExportConfig } from '../common/MasterHeaderActions';
import { useMasterPermissions } from '../common/masterPermissions';
import { useQuotationRevisionRules } from './quotationRevisions';
import { buildExtendedSearchConfig } from '../common/buildExtendedSearchConfig';
import { AppToast } from '../common/AppToast';
import { DataImportModal } from '../common/import/DataImportModal';
import { wasModified } from '../common/Drawer/RecordAuditFooter';
import { RecordDrawerLink } from '@/components/common/RecordDrawerLink';
import { useSaveFlash } from '@/utils/saveFlash';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDate, exportDateTime, exportList, exportMoney, exportNumber, exportUser, exportYesNo, selectedOrAll } from '@/utils/exportCells';
import { getCountryNameByCode } from '@/data/countryMaster';
import { type DataTableFilterItem } from '../common/DataTable';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import type { Quotation } from '@/types/quotation.types';
import { useDeleteQuotation, useBulkDeleteQuotations, useMasterData, useQuotation, useQuotationListPage, useQuotationListSummary } from '@/hooks/queries';
import { quotationService, type QuotationListPill, type QuotationListView } from '@/services/quotation.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { useSearchScope } from '../search/SearchScope';
import { useQuotationsSearchPills, useQuotationsSearchResults } from './useQuotationsSearchResults';
import { useQuotationColumns } from './quotationColumns';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const QuotationDetailDrawer = lazyOnOpen(() => import('./QuotationDetailDrawer').then((m) => m.QuotationDetailDrawer));

/** Quick-view pills ('all' = none picked); the quote stage lives on the stage cards. */
export type QuotationFilterTab = QuotationListPill | 'all';
/** Any column's field key: the table sorts on `row[sortField]`, including columns added from the form. */
export type QuotationSortField = string;

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Quotation[] = [];

/** Assigned users (one username or several, comma-separated) by display name, joined with ', '. */
const exportAssignees = (value: string | null | undefined): string =>
    exportList((value || '').split(',').map((v) => exportUser(v.trim())), ', ');

/** A billing / shipping country (stored as an ISO code, older rows by name) by its name. */
const exportCountry = (value: string | null | undefined): string => (value ? getCountryNameByCode(value) || value : '');

/**
 * The quotations CSV: the table's columns first (same headers, same text), then the other useful scalar fields of
 * the quote.
 * The number columns follow the document series' "show number" setting, as the table does.
 */
function buildQuotationCsvColumns(showQuoteNumber: boolean, showOpportunityNumber: boolean): CsvColumn<Quotation>[] {
    return [
        ...(showQuoteNumber ? [{ header: 'Quotation Number', value: (q: Quotation) => q.quotationCode }] : []),
        ...(showOpportunityNumber ? [{ header: 'Opportunity Number', value: (q: Quotation) => q.opportunityCode }] : []),
        { header: 'Product Category', value: (q) => exportList(q.productCategory, ', ') },
        { header: 'Revised', value: (q) => exportYesNo(wasModified(q)) },
        { header: 'Quote Stage', value: (q) => String(q.quoteStage || 'Draft') },
        { header: 'Contact', value: (q) => q.contact },
        { header: 'Organization', value: (q) => q.organizationName },
        { header: 'Grand Total', value: (q) => exportMoney(q.grandTotal) },
        { header: 'Valid Until', value: (q) => exportDate(q.validUntil) },
        { header: 'Assigned to', value: (q) => exportAssignees(q.assignedTo) },
        // Export cells keep one fixed format whatever the company display formats.
        { header: 'Date Created', value: (q) => exportDateTime(q.createdAt) },
        { header: 'Quotation Date', value: (q) => exportDate(q.quotationDate || q.quoteDate) },
        { header: 'Company', value: (q) => q.company },
        { header: 'Validation Period', value: (q) => q.validationPeriod },
        { header: 'Prepared For', value: (q) => q.preparedFor },
        { header: 'Payment Terms', value: (q) => q.paymentTerms },
        { header: 'Terms and Conditions', value: (q) => q.termsAndCondition },
        { header: 'Other Reference', value: (q) => q.otherRef },
        { header: 'Currency', value: (q) => q.currency },
        // Rupees per unit of the quotation's currency (1 for INR, CRM-291).
        { header: 'Exchange Rate', value: (q) => exportNumber(q.exchangeRate) },
        { header: 'Gross Amount', value: (q) => exportMoney(q.totalAmount) },
        { header: 'Total Discount', value: (q) => exportMoney(q.totalDiscount) },
        { header: 'Total Taxable Amount', value: (q) => exportMoney(q.subtotal) },
        { header: 'Lump Sum Discount', value: (q) => exportMoney(q.lumpSumDiscount) },
        { header: 'Total Tax', value: (q) => exportMoney(q.totalTax) },
        { header: 'Round Off', value: (q) => exportMoney(q.roundOffAmount) },
        { header: 'Contact Number', value: (q) => q.contactNumber },
        { header: 'Contact Email', value: (q) => q.contactEmail },
        { header: 'GST Number', value: (q) => q.gstNumber },
        { header: 'Billing City', value: (q) => q.billingCity },
        { header: 'Billing State', value: (q) => q.billingState },
        { header: 'Billing Country', value: (q) => exportCountry(q.billingCountry) },
        { header: 'Shipping City', value: (q) => q.shippingCity },
        { header: 'Shipping State', value: (q) => q.shippingState },
        { header: 'Shipping Country', value: (q) => exportCountry(q.shippingCountry) },
        { header: 'Created By', value: (q) => exportUser(q.createdBy) },
        { header: 'Last Modified', value: (q) => exportDateTime(q.updatedAt) },
    ];
}

/**
 * Import button for the quotations list. Quotations have no New button (they are created from an opportunity), so
 * MasterHeaderActions' New / Import split button never shows here; this outlined button takes its place, shown only
 * when the role may both create and import quotations (the same rule as the split button).
 */
function QuotationImportButton({ onClick }: { onClick: () => void }) {
    const { canCreate, canImport } = useMasterPermissions();
    if (!canCreate || !canImport) return null;
    return (
        <Button
            variant="outlined"
            size="small"
            startIcon={<FileUploadOutlinedIcon sx={{ fontSize: 16 }} />}
            onClick={onClick}
            sx={outlinedHeaderButtonSx}
        >
            Import
        </Button>
    );
}

export function QuotationsMasterView() {
    const revisionRules = useQuotationRevisionRules();
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    // Re-renders once the user directory loads, so the export writes users by full name.
    useMasterData();

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, counted, sorted and paged here (useQuotationsSearchResults). The list itself
    // pages, filters and counts on the server (POST /api/quotations/query and /summary), so it never downloads
    // every quotation.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Quotation[];
    const deleteMutation = useDeleteQuotation();
    const bulkDeleteMutation = useBulkDeleteQuotations();
    const [activeTab, setActiveTab] = useResetTab<QuotationFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [importOpen, setImportOpen] = useState(false);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('quotations');
    const [sortField, setSortField] = useState<QuotationSortField>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Tracked by id so the drawer always shows the cached copy and closes if the quotation is deleted.
    const [drawerQuotationId, setDrawerQuotationId] = useState<string | null>(null);
    // ── Columns ───────────────────────────────────────────────────────────────
    const openDrawerRecord = useCallback((record: Quotation) => setDrawerQuotationId(record.id), []);
    const columns = useQuotationColumns(openDrawerRecord);
    const tableFilter = useTableFilter<Quotation>({
        module: 'quotations',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : quotationService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field as QuotationSortField);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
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
    useSaveFlash(ROUTES.QUOTATIONS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerQuotationId(flash.recordId);
    });

    // Row clicks only open the drawer; its eye button leads on to the detail page with the related modules.
    const closeDrawer = useCallback(() => setDrawerQuotationId(null), []);
    const goToFirstPage = useCallback(() => setPage(0), []);

    // ── Stage cards & counts ──────────────────────────────────────────────────
    // One card per quote stage with its count and Grand Total, until an admin sets up other cards (or switches them
    // off) under Admin › List Scorecards. The list counts them on the server, over the active pill.
    const resolution = useScorecardResolution('quotations');
    const groupBy = resolution.groupBy ?? 'quoteStage';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a stage count would be fetched, then replaced).
    const summaryQuery = useQuotationListSummary(
        { criteria, pill: activeTab, groupBy, sumBy },
        { enabled: !embeddedInSearch && !resolution.loading }
    );
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    // Search results: pill counts and the active pill's records from the matched records left by the Filter dialog.
    const searchPills = useQuotationsSearchPills({
        rows: tableFilter.filteredRows,
        enabled: embeddedInSearch,
        activeTab,
        username: currentUsername,
    });
    const scorecard = useModuleScorecard<Quotation>({
        module: 'quotations',
        rows: embeddedInSearch ? searchPills.tabRows : undefined,
        counts: embeddedInSearch ? undefined : scorecardCounts,
        onActiveChange: goToFirstPage,
    });
    const { configured: scorecardConfigured, activeId: scorecardActiveId, matches: matchesScorecard } = scorecard;

    // ── Quick View Pills ──────────────────────────────────────────────────────
    // The quote stage (All / Draft / ...) lives on the stage cards; the pills are other views and toggle off on
    // re-click, as on Opportunities.
    const pillCounts = embeddedInSearch ? searchPills.counts : summaryQuery.data?.pills;
    const filterItems: DataTableFilterItem<QuotationFilterTab>[] = useMemo(() => {
        return [
            {
                id: 'high_value',
                label: 'High Value (₹1L+)',
                icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pillCounts?.high_value ?? 0,
                activeColor: 'var(--crm-violet-600)',
            },
            {
                id: 'my_quotes',
                label: 'My Quotes',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (pillCounts?.my_quotes ?? 0) : 0,
            },
        ];
    }, [pillCounts, currentUsername]);

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<QuotationListView>(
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
    const pageQuery = useQuotationListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records of the active pill and card, searched, sorted and paged in the browser.
    const searchResults = useQuotationsSearchResults({
        rows: searchPills.tabRows,
        enabled: embeddedInSearch,
        matchesCard: matchesScorecard,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedQuotations = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the quotation from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched quotation is loaded, including ones the list API wouldn't return.)
    const drawerOnPage = drawerQuotationId
        ? (embeddedInSearch ? scopeRows : paginatedQuotations).find((q) => q.id === drawerQuotationId)
        : undefined;
    const drawerDetail = useQuotation(drawerQuotationId && !drawerOnPage ? drawerQuotationId : undefined);
    const selectedDrawerQuotation = drawerOnPage ?? (drawerQuotationId ? (drawerDetail.data ?? null) : null);

    const showNumber = useShowRecordNumber();
    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    const handleDelete = async (id: string) => {
        const quote = paginatedQuotations.find((q) => q.id === id) ?? (selectedDrawerQuotation?.id === id ? selectedDrawerQuotation : undefined);
        const label = showNumber('quotation') && quote?.quotationCode ? `"${quote.quotationCode}"` : 'this quotation';
        if (!window.confirm(`Are you sure you want to delete ${label}?`)) return;

        try {
            await deleteMutation.mutateAsync(id);
            if (drawerQuotationId === id) {
                closeDrawer();
            }
            setSelectedIds((prev) => prev.filter((i) => i !== id));
            setToast({
                open: true,
                message: 'Quotation deleted successfully.',
                severity: 'success',
            });
        } catch {
            setToast({ open: true, message: 'Failed to delete quotation.', severity: 'error' });
        }
    };

    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (!window.confirm(`Are you sure you want to delete ${count} selected quotation(s)?`)) return;

        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            if (drawerQuotationId && selectedIds.includes(drawerQuotationId)) {
                closeDrawer();
            }
            setSelectedIds([]);
            setToast({
                open: true,
                message: `${count} quotation(s) deleted successfully.`,
                severity: 'success',
            });
        } catch {
            setToast({ open: true, message: 'Failed to delete quotations.', severity: 'error' });
        }
    };

    const csvColumns = useMemo(
        () => buildQuotationCsvColumns(showNumber('quotation'), showNumber('opportunity')),
        [showNumber]
    );
    const exportConfig: MasterExportConfig<Quotation> = {
        fileName: 'quotations',
        noun: { singular: 'quotation', plural: 'quotations' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: quotationService.exportFieldSets, download: (file, signal) => quotationService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        // Selected rows if any, else every quotation matching the current view (all pages), in the table's order. The
        // list asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) return selectedOrAll(searchResults.sortedRows, selectedIds, scopeRows);
            const res = await quotationService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'quotations');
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
        setSortField(field as QuotationSortField);
    };

    return (
        <CommonMasterView<Quotation, QuotationFilterTab>
            loading={listLoading}
            breadcrumbItems={[
                { label: 'Sales' },
                { label: 'Quotations' },
            ]}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            filterConfig={{
                filters: filterItems,
                activeFilter: activeTab,
                onFilterChange: (tab) => {
                    setActiveTab((prev) => (prev === tab ? 'all' : tab));
                    setPage(0);
                },
            }}
            tableId="quotations"
            importEntity="quotations"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh quotations.', severity: 'error' }
                                : { open: true, message: 'Quotations refreshed.', severity: 'info' }
                        );
                    }}
                    exportConfig={exportConfig}
                >
                    <QuotationImportButton onClick={() => setImportOpen(true)} />
                </MasterHeaderActions>
            )}
            searchConfig={buildExtendedSearchConfig({
                searchQuery,
                onSearchChange: (q) => {
                    setSearchQuery(q);
                    setPage(0);
                },
                searchPlaceholder: 'Search by quote code, customer, subject...',
                pageIds: paginatedQuotations.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          quotationService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching quotations (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching quotations.', severity: 'error' }));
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
            data={paginatedQuotations}
            keyExtractor={(item) => item.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => {
                setSelectedIds((prev) =>
                    prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
                );
            }}
            onToggleSelectAll={(checked) => {
                if (checked) {
                    setSelectedIds(paginatedQuotations.map((q) => q.id));
                } else {
                    setSelectedIds([]);
                }
            }}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(quote) => setDrawerQuotationId(quote.id)}
            // An older version stays as it was sent (CRM-237): no Edit.
            getEditHref={(quote) => (revisionRules.isSuperseded(quote) ? undefined : ROUTES.QUOTATION_EDIT(quote.id))}
            onDelete={(quote) => handleDelete(quote.id)}
            getRowHref={(quote) => ROUTES.QUOTATION_DETAIL(quote.id)}
            onRowClick={(quote) => setDrawerQuotationId(quote.id)}
            activeRowId={selectedDrawerQuotation?.id}
            viewTooltip="View Quotation Details"
            editTooltip="Edit Quotation"
            deleteTooltip="Delete Quotation"
            // Strictly omit onEmptyAction and emptyActionLabel so no "+ New Quotation" button appears
            emptyTitle="No quotations found"
            emptyDescription="Quotations can be created directly from an Opportunity via the 'Create Quote' action."
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                entityLabel: 'Quotations',
                onPageChange: (newPage) => setPage(newPage),
                onRowsPerPageChange: (newRows) => {
                    setRowsPerPage(newRows);
                    setPage(0);
                },
            }}
            drawer={
                <QuotationDetailDrawer
                    preloadWhenIdle
                    quotation={selectedDrawerQuotation}
                    open={Boolean(selectedDrawerQuotation)}
                    onClose={closeDrawer}
                    onEdit={(id) => router.push(ROUTES.QUOTATION_EDIT(id))}
                    onShowToast={(message, severity = 'success') => {
                        setToast({ open: true, message, severity });
                    }}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerQuotation)}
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
                entity="quotations"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="quotations" open={setDrawerQuotationId} />}
        </CommonMasterView>
    );
}
