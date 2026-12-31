'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { hasAdminArea } from '@/utils/adminRoles';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import HistoryIcon from '@mui/icons-material/History';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';

import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { CommonMasterView } from '../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../common/TableFilter';
import { AppToast } from '../common/AppToast';
import { RecordDrawerLink } from '@/components/common/RecordDrawerLink';
import { useSaveFlash } from '@/utils/saveFlash';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { MasterHeaderActions, type MasterExportConfig } from '../common/MasterHeaderActions';
import { DataImportModal } from '../common/import/DataImportModal';
import { type DataTableFilterItem } from '../common/DataTable';
import { organizationService, type OrganizationListQuery } from '@/services/organization.service';
import {
    useBulkDeleteOrganizations,
    useDropdownOptionLabel,
    useMasterData,
    useOrganization,
    useOrganizationListPage,
    useOrganizationListSummary,
} from '@/hooks/queries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { getCountryNameByCode } from '@/data/countryMaster';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDateTime, exportUser, exportYesNo } from '@/utils/exportCells';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { FilterTab, SortField } from './master';
import { matchesOrganizationPill, useOrganizationsSearchResults } from './master/useOrganizationsSearchResults';
import { useSearchScope } from '../search/SearchScope';
import { useOrganizationColumns } from './organizationColumns';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../common/scorecard/useModuleScorecard';
import { useDropdownPillOptions } from '../common/filterPills/useDropdownPillOptions';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const OrganizationDetailDrawer = lazyOnOpen(() => import('./OrganizationDetailDrawer').then((m) => m.OrganizationDetailDrawer));

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: ExtendedOrganization[] = [];

/**
 * The Export CSV columns after the optional Organization No.: the table's columns first (same headers and text as the
 * cells, with full user names), then the other scalar fields a user expects in a spreadsheet. Dropdown values are
 * written as their labels (`leadSourceLabel` maps the stored Lead Source to the admin's label).
 */
function buildCsvColumns(leadSourceLabel: (value: string | null | undefined) => string): CsvColumn<ExtendedOrganization>[] {
    return [
        { header: 'Name', value: (o) => o.organizationName },
        { header: 'Nature of Business', value: (o) => o.natureOfBusiness },
        { header: 'Customer Type', value: (o) => o.customerType },
        { header: 'Status', value: (o) => o.accountStatus },
        { header: 'Billing Street', value: (o) => o.billingAddress || '' },
        { header: 'Billing City', value: (o) => o.billingCity || '' },
        { header: 'Billing State', value: (o) => o.billingState || '' },
        { header: 'GST Number', value: (o) => o.gstNumber || '' },
        { header: 'No. of Employees', value: (o) => o.numberOfEmployees },
        { header: 'Turnover', value: (o) => o.annualTurnover },
        { header: 'Assigned to', value: (o) => exportUser(o.assignedTo) },
        // Export cells keep one fixed format whatever the company display formats.
        { header: 'Date Created', value: (o) => exportDateTime(o.createdAt) },
        { header: 'Trade Name', value: (o) => o.tradeName || '' },
        { header: 'Type of Entity', value: (o) => o.typeOfEntity },
        { header: 'Lead Source', value: (o) => leadSourceLabel(o.leadSource) },
        { header: 'Referred By', value: (o) => o.referredBy || '' },
        { header: 'Partner Company', value: (o) => o.partnerCompany || '' },
        { header: 'Verified', value: (o) => exportYesNo(o.accountVerified) },
        { header: 'Billing Postal Code', value: (o) => o.billingPostalCode || '' },
        { header: 'Billing Country', value: (o) => getCountryNameByCode(o.billingCountry) },
        { header: 'Shipping City', value: (o) => o.shippingCity || '' },
        { header: 'Shipping State', value: (o) => o.shippingState || '' },
        { header: 'PAN Number', value: (o) => o.panNumber || '' },
        { header: 'Date Modified', value: (o) => exportDateTime(o.updatedAt) },
    ];
}

/** The Organization No. column, exported only while the table offers it (document series numbers switched on). */
const CSV_NUMBER_COLUMN: CsvColumn<ExtendedOrganization> = { header: 'Organization No.', value: (o) => o.accountCode || '' };

export function OrganizationsMasterView() {
    const router = useRouter();
    const { user } = useAuth();
    // Admins holding the Data area (Admin › Roles, SEC-10) may open and edit an inactive account, as the API's lock does.
    const isAdmin = hasAdminArea(user, 'data');
    // The record totals below follow the company number grouping (Indian until it is changed).
    useDisplayFormats();
    // Re-renders once the user directory loads, so the export's User column shows full names.
    useMasterData();
    const leadSourceLabel = useDropdownOptionLabel('shared_lead_source');
    const csvColumns = useMemo(() => buildCsvColumns(leadSourceLabel), [leadSourceLabel]);
    const showNumber = useShowRecordNumber();

    // ── State ─────────────────────────────────────────────────────────────────
    // On the global search results page the table shows the matched records (any owner) instead of this list: those
    // few rows are filtered, sorted and paged here (useOrganizationsSearchResults). The list itself pages, filters
    // and counts on the server (POST /api/organizations/query and /summary), so it never downloads every organization.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as ExtendedOrganization[];
    const bulkDeleteMutation = useBulkDeleteOrganizations();
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [activeTab, setActiveTab] = useResetTab<FilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('organizations');
    const [currentPage, setCurrentPage] = useState<number>(1);
    const [sortField, setSortField] = useState<SortField>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Detail View Side Drawer
    // Tracked by id so the drawer always shows the cached copy and closes if the organization is deleted.
    const [drawerOrgId, setDrawerOrgId] = useState<string | null>(null);
    // ── Declarative Column Definitions ────────────────────────────────────────
    const openDrawerRecord = useCallback((record: ExtendedOrganization) => setDrawerOrgId(record.id), []);
    const columns = useOrganizationColumns(openDrawerRecord);
    const tableFilter = useTableFilter<ExtendedOrganization>({
        module: 'organizations',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : organizationService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field as SortField);
            setSortOrder(s.order);
        },
        onChange: () => setCurrentPage(1),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    /** Search results left by the Filter dialog (the list asks the server instead). */
    const filteredScopeRows = embeddedInSearch ? tableFilter.filteredRows : NO_RECORDS;

    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'info' | 'error' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its "saved" toast here and open the saved record in the drawer.
    useSaveFlash(ROUTES.ORGANIZATIONS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerOrgId(flash.recordId);
    });

    // Row clicks only open the drawer; its eye button leads on to the detail page with the related modules.
    const closeDrawer = useCallback(() => setDrawerOrgId(null), []);

    const [importOpen, setImportOpen] = useState(false);

    // ── Pills ─────────────────────────────────────────────────────────────────
    // The Distributor and End User pills follow their dropdown options (Nature of Business / Customer Type): each
    // shows only while its option is active, under the option's label, and matches records by the option's value
    // (the server picks the same option from the same configuration).
    const natureOptions = useDropdownPillOptions('org_nature_of_business', 'organizations');
    const customerTypeOptions = useDropdownPillOptions('org_customer_type', 'organizations');
    const distributorOption = useMemo(() => natureOptions.options.find((o) => /distributor/i.test(o.value)), [natureOptions]);
    const endUserOption = customerTypeOptions.find('End User');
    const effectiveTab: FilterTab =
        (activeTab === 'distributor' && !distributorOption) || (activeTab === 'enduser' && !endUserOption) ? 'all' : activeTab;
    /** Search results in the active pill view: the scorecard counts these there. */
    const tabScopeRows = useMemo(
        () => (embeddedInSearch ? filteredScopeRows.filter((org) => matchesOrganizationPill(org, effectiveTab, distributorOption, endUserOption)) : NO_RECORDS),
        [embeddedInSearch, filteredScopeRows, effectiveTab, distributorOption, endUserOption]
    );

    // ── Scorecard & counts ────────────────────────────────────────────────────
    // Summary cards, once an admin switches them on under Admin › List Scorecards. The cards count by its field, on
    // the server, over the active pill (before the search box).
    const goToFirstPage = useCallback(() => setCurrentPage(1), []);
    const resolution = useScorecardResolution('organizations');
    const groupBy = resolution.groupBy ?? 'accountStatus';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else one grouping would be fetched, then replaced).
    const summaryQuery = useOrganizationListSummary(
        { criteria, pill: effectiveTab, groupBy, sumBy },
        { enabled: !embeddedInSearch && !resolution.loading }
    );
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillCounts = summaryQuery.data?.pills;
    const pillTotal = summaryQuery.data?.total;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    const scorecard = useModuleScorecard<ExtendedOrganization>({
        module: 'organizations',
        rows: embeddedInSearch ? tabScopeRows : undefined,
        counts: embeddedInSearch ? undefined : scorecardCounts,
        onActiveChange: goToFirstPage,
    });
    const { matches: matchesScorecard, configured: scorecardConfigured, activeId: scorecardActiveId } = scorecard;

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<OrganizationListQuery, 'page' | 'limit'>>(
        () => ({
            search: search || undefined,
            sortBy: sortField,
            sortOrder,
            criteria,
            pill: effectiveTab,
            card: scorecardConfigured && scorecardActiveId !== SCORECARD_ALL_ID ? { fieldKey: groupBy, value: scorecardActiveId } : null,
        }),
        [search, sortField, sortOrder, criteria, effectiveTab, scorecardConfigured, scorecardActiveId, groupBy]
    );
    const pageQuery = useOrganizationListPage({ ...view, page: currentPage, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records filtered, searched, sorted and paged in the browser.
    const searchResults = useOrganizationsSearchResults({
        tabRows: tabScopeRows,
        enabled: embeddedInSearch,
        matchesScorecard,
        searchQuery,
        sortField,
        sortOrder,
        page: currentPage - 1,
        rowsPerPage,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedOrganizations = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);

    // ── Pagination Logic ──────────────────────────────────────────────────────
    const totalRecords = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalRecords / rowsPerPage));

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(1, Math.ceil(pageQuery.data.total / rowsPerPage));
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (currentPage > lastPage) setCurrentPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, currentPage, rowsPerPage]);

    // The drawer shows the organization from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched organization is loaded, including ones the list API wouldn't return.)
    const drawerOnPage = drawerOrgId ? (embeddedInSearch ? scopeRows : paginatedOrganizations).find((o) => o.id === drawerOrgId) : undefined;
    const drawerDetail = useOrganization(drawerOrgId && !drawerOnPage ? drawerOrgId : undefined);
    const selectedDrawerOrg = drawerOnPage ?? (drawerOrgId ? (drawerDetail.data ?? null) : null);
    // A merged-away organization opened by id (a save flash, a recent view, an old link) shows its surviving organization instead (DAT-02).
    const mergedToast = useMergedRecordRedirect('organizations', drawerDetail.error, setDrawerOrgId);

    const handleSort = (field: SortField) => {
        if (sortField === field) {
            setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    // ── Selection Logic ───────────────────────────────────────────────────────
    const isAllPageSelected = paginatedOrganizations.length > 0 && paginatedOrganizations.every((o) => selectedIds.has(o.id));
    const isSomePageSelected = paginatedOrganizations.some((o) => selectedIds.has(o.id)) && !isAllPageSelected;

    const toggleSelectRow = (id: string) => {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedIds(next);
    };

    const toggleSelectAll = () => {
        const next = new Set(selectedIds);
        if (isAllPageSelected) {
            paginatedOrganizations.forEach((o) => next.delete(o.id));
        } else {
            paginatedOrganizations.forEach((o) => next.add(o.id));
        }
        setSelectedIds(next);
    };

    /** Every record matching the view (all pages): from the server for the list, from the matched rows in search. */
    const selectAllMatching = () => {
        if (embeddedInSearch) {
            setSelectedIds(new Set(searchResults.sortedRows.map((o) => o.id)));
            return;
        }
        organizationService
            .ids(view)
            .then((res) => {
                setSelectedIds(new Set(res.ids));
                if (res.truncated) {
                    setToast({
                        open: true,
                        message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching organizations (the limit for one selection).`,
                        severity: 'warning',
                    });
                }
            })
            .catch(() => setToast({ open: true, message: 'Failed to select the matching organizations.', severity: 'error' }));
    };

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    // ── Export CSV ────────────────────────────────────────────────────────────
    // The header's Export button (shown with the organizations Export permission) writes the selected rows, or else
    // every row matching the current pill, scorecard, search and Filter dialog, in the table's order.
    const exportConfig: MasterExportConfig<ExtendedOrganization> = {
        fileName: 'organizations',
        noun: { singular: 'organization', plural: 'organizations' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: organizationService.exportFieldSets, download: (file, signal) => organizationService.exportFile(selectedIds.size ? { ...view, ids: [...selectedIds] } : view, file, signal), selected: selectedIds.size },
        // Selected rows count even when the pill or search now hides them ("Select all matching" picks across pages).
        // The list asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) {
                return selectedIds.size ? scopeRows.filter((o) => selectedIds.has(o.id)) : searchResults.sortedRows;
            }
            const res = await organizationService.exportRows(selectedIds.size ? { ...view, ids: [...selectedIds] } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'organizations');
            return res.data;
        },
        columns: showNumber('organization') ? [CSV_NUMBER_COLUMN, ...csvColumns] : csvColumns,
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };

    // ── Bulk Actions ──────────────────────────────────────────────────────────
    const handleBulkAction = async (action: 'active' | 'inactive' | 'delete') => {
        if (selectedIds.size === 0) {
            setToast({ open: true, message: 'Please select records to perform bulk action.', severity: 'info' });
            return;
        }

        if (action === 'delete') {
            const count = selectedIds.size;
            if (!window.confirm(`Delete ${count} selected organization(s)?`)) return;
            try {
                await bulkDeleteMutation.mutateAsync(Array.from(selectedIds));
                if (drawerOrgId && selectedIds.has(drawerOrgId)) {
                    closeDrawer();
                }
                setSelectedIds(new Set());
                setToast({ open: true, message: `${count} organizations deleted.`, severity: 'success' });
            } catch {
                setToast({ open: true, message: 'Failed to delete organizations.', severity: 'error' });
            }
        } else if (action === 'active' || action === 'inactive') {
            const status = action === 'active' ? 'Active' : 'Inactive';
            try {
                // Saves through the service, whose sync notification refreshes the organizations cache.
                const updated = await organizationService.updateStatusBulk(selectedIds, status);
                setToast({ open: true, message: `${updated.length} organizations updated to ${status}.`, severity: 'success' });
            } catch (err) {
                setToast({
                    open: true,
                    message: err instanceof Error ? err.message : 'Failed to update organization status.',
                    severity: 'error',
                });
            }
        }
    };

    // ── Filter Pills Configuration ────────────────────────────────────────────
    const filterItems: DataTableFilterItem<FilterTab>[] = useMemo(
        () => [
            {
                id: 'all',
                label: 'All Organizations',
                count: embeddedInSearch ? filteredScopeRows.length : (pillTotal ?? 0),
            },
            {
                id: 'recent',
                label: 'Recently Viewed',
                icon: <HistoryIcon sx={{ fontSize: 15, color: 'var(--mui-palette-text-muted)' }} />,
                count: embeddedInSearch ? filteredScopeRows.filter((o) => o.isRecentlyViewed).length : (pillCounts?.recent ?? 0),
            },
            {
                id: 'my',
                label: 'My Accounts',
                icon: <PersonOutlinedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)' }} />,
            },
            ...(distributorOption
                ? [{ id: 'distributor' as const, label: distributorOption.label, dotColor: 'var(--mui-palette-primary-main)' }]
                : []),
            ...(endUserOption ? [{ id: 'enduser' as const, label: endUserOption.label, dotColor: 'var(--crm-emerald-500)' }] : []),
        ],
        [embeddedInSearch, filteredScopeRows, pillTotal, pillCounts, distributorOption, endUserOption]
    );


    const headerActions = (
        <MasterHeaderActions
            onRefresh={async () => {
                const { isError } = await refetch();
                setToast(
                    isError
                        ? { open: true, message: 'Failed to refresh organizations.', severity: 'error' }
                        : { open: true, message: 'Organizations refreshed.', severity: 'info' }
                );
            }}
            onNewClick={() => router.push(ROUTES.ORGANIZATION_NEW)}
            newButtonLabel="New Organization"
            onImportClick={() => setImportOpen(true)}
            exportConfig={exportConfig}
        />
    );

    return (
        <CommonMasterView<ExtendedOrganization, FilterTab>
            importEntity="organizations"
            loading={listLoading}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            filterConfig={{
                filters: filterItems,
                activeFilter: effectiveTab,
                onFilterChange: (tab) => {
                    setActiveTab(tab);
                    setCurrentPage(1);
                },
                variant: 'pill',
            }}
            tableId="organizations"
            tableFilter={tableFilter}
            headerActions={headerActions}
            searchConfig={{
                variant: 'extended',
                searchQuery,
                onSearchChange: (q) => {
                    setSearchQuery(q);
                    setCurrentPage(1);
                },
                searchPlaceholder: 'Search within table...',
                isAllPageSelected,
                isSomePageSelected,
                onToggleSelectAll: toggleSelectAll,
                onSelectAllMatching: selectAllMatching,
                onSelectVisible: () => {
                    const next = new Set(selectedIds);
                    paginatedOrganizations.forEach((o) => next.add(o.id));
                    setSelectedIds(next);
                },
                onDeselectAll: () => setSelectedIds(new Set()),
                totalRecords,
                displayTotalRecords: fmtCount(totalRecords),
                currentPage,
                rowsPerPage,
                totalPages,
                onPageChange: setCurrentPage,
                bulkActionItems: [
                    { id: 'markActive', label: 'Mark as Active', onClick: () => handleBulkAction('active') },
                    { id: 'markInactive', label: 'Mark as Inactive', onClick: () => handleBulkAction('inactive') },
                    { id: 'delete', label: 'Delete Selected', color: 'error', onClick: () => handleBulkAction('delete') },
                ],
            }}
            columns={columns}
            data={paginatedOrganizations}
            keyExtractor={(org) => org.id}
            selectedIds={selectedIds}
            onToggleSelectRow={toggleSelectRow}
            onToggleSelectAll={toggleSelectAll}
            isAllSelected={isAllPageSelected}
            isIndeterminate={isSomePageSelected}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={(field) => handleSort(field as SortField)}
            onView={(org) => router.push(ROUTES.ORGANIZATION_DETAIL(org.id))}
            getEditHref={(org) =>
                org.accountStatus === 'Inactive' && !isAdmin
                    ? ROUTES.ORGANIZATION_DETAIL(org.id)
                    : ROUTES.ORGANIZATION_EDIT(org.id)
            }
            onEdit={(org) => {
                if (org.accountStatus === 'Inactive' && !isAdmin) {
                    setToast({ open: true, message: 'This organization is inactive. Only an admin with Data access can edit it.', severity: 'info' });
                }
            }}
            getRowHref={(org) => ROUTES.ORGANIZATION_DETAIL(org.id)}
            onRowClick={(org) => setDrawerOrgId(org.id)}
            activeRowId={selectedDrawerOrg?.id}
            viewTooltip="View Details"
            editTooltip="Edit Organization"
            emptyTitle="No organizations found"
            emptyDescription="No organizations match your current search and filter criteria."
            emptyActionLabel="Create Organization"
            onEmptyAction={() => router.push(ROUTES.ORGANIZATION_NEW)}
            pagination={{
                variant: 'full',
                page: currentPage - 1,
                rowsPerPage,
                totalCount: totalRecords,
                displayTotalCount: fmtCount(totalRecords),
                entityLabel: 'Organizations',
                onPageChange: (pageZeroBased) => setCurrentPage(pageZeroBased + 1),
                onRowsPerPageChange: (rows) => {
                    setRowsPerPage(rows);
                    setCurrentPage(1);
                },
            }}
            drawer={
                <OrganizationDetailDrawer
                    preloadWhenIdle
                    organization={selectedDrawerOrg}
                    open={Boolean(selectedDrawerOrg)}
                    onClose={closeDrawer}
                    onEdit={(id) => router.push(ROUTES.ORGANIZATION_EDIT(id))}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerOrg)}
            toast={
                <>
                    <AppToast
                        open={toast.open}
                        message={toast.message}
                        severity={toast.severity}
                        onClose={() => setToast((t) => ({ ...t, open: false }))}
                    />
                    {mergedToast}
                </>
            }
        >
            <DataImportModal
                open={importOpen}
                entity="organizations"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="organizations" open={setDrawerOrgId} />}
        </CommonMasterView>
    );
}
