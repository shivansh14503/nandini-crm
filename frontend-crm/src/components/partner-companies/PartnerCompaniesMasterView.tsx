'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import { Box, Chip, Typography } from '@mui/material';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import ScheduleIcon from '@mui/icons-material/Schedule';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import EmailOutlinedIcon from '@mui/icons-material/EmailOutlined';

import { RecordLink } from '../common/RecordLink';
import { CommonMasterView } from '../common/CommonMasterView';
import { useTableFilter } from '../common/TableFilter';
import { MasterHeaderActions, type MasterExportConfig } from '../common/MasterHeaderActions';
import { buildExtendedSearchConfig } from '../common/buildExtendedSearchConfig';
import { AppToast } from '../common/AppToast';
import { useSaveFlash } from '@/utils/saveFlash';
import { DataImportModal } from '../common/import';
import type { DataTableColumn, DataTableFilterItem } from '../common/DataTable';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useBulkDeletePartnerCompanies, useMasterData, usePartnerCompany, usePartnerCompanyListPage, usePartnerCompanyListSummary } from '@/hooks/queries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { partnerCompanyService, type PartnerCompanyListQuery } from '@/services/partnerCompany.service';
import type { ExtendedPartnerCompany } from '@/types/partner.types';
import { telHref } from '@/utils/contactLinks';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDateTime } from '@/utils/exportCells';
import { formatDateTime } from '@/utils/date';
import { PartnerCompanyDetailDrawer } from './PartnerCompanyDetailDrawer';
import { assigneeOf, cityOf, countryOf, primaryEmail } from './master/partnerCompanyDisplay';
import { partnerCompaniesInTab, partnerCompanyTabCounts, usePartnerCompaniesSearchResults } from './master/usePartnerCompaniesSearchResults';
import { useSearchScope } from '../search/SearchScope';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../common/scorecard/useModuleScorecard';

export type PartnerCompanyFilterTab = 'all' | 'mine' | 'recently_added';

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: ExtendedPartnerCompany[] = [];

const CSV_COLUMNS: CsvColumn<ExtendedPartnerCompany>[] = [
    { header: 'Company Name', value: (p) => p.partnerName },
    { header: 'Nature of Partner', value: (p) => p.natureOfPartner },
    { header: 'Phone', value: (p) => p.officePhone },
    { header: 'Email Address', value: primaryEmail },
    { header: 'City', value: cityOf },
    { header: 'Billing Country', value: countryOf },
    { header: 'Assigned to', value: assigneeOf },
    // Export cells keep one fixed format whatever the company display formats.
    { header: 'Date Created', value: (p) => exportDateTime(p.createdAt) },
];

const cellTextSx = { fontSize: '0.8rem', color: 'var(--crm-slate-600)' } as const;

export function PartnerCompaniesMasterView() {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    // Re-renders once the user directory loads, so "Assigned to" shows full names.
    useMasterData();

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, sorted and paged here (usePartnerCompaniesSearchResults). The list itself pages,
    // filters and counts on the server (POST /api/partner-companies/query and /summary), so it never downloads
    // every partner company.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as ExtendedPartnerCompany[];
    const bulkDeleteMutation = useBulkDeletePartnerCompanies();
    const [activeTab, setActiveTab] = useResetTab<PartnerCompanyFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(10);
    const [sortField, setSortField] = useState<string>('partnerName');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
    // Tracked by id so the drawer always shows the cached copy and closes if the record is deleted.
    const [drawerId, setDrawerId] = useState<string | null>(null);

    // ── Columns ──────────────────────────────────────────────────────────────
    const columns: DataTableColumn<ExtendedPartnerCompany>[] = useMemo(
        () => [
            {
                id: 'partnerName',
                label: 'COMPANY NAME',
                sortable: true,
                locked: true,
                minWidth: 220,
                render: (p) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <HandshakeOutlinedIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />
                        <RecordLink
                            href={ROUTES.PARTNER_COMPANY_DETAIL(p.id)}
                            onOpen={() => setDrawerId(p.id)}
                            sx={{ fontWeight: 700, color: 'var(--crm-blue-700)', fontSize: '0.82rem', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
                        >
                            {p.partnerName}
                        </RecordLink>
                    </Box>
                ),
            },
            {
                id: 'natureOfPartner',
                label: 'NATURE OF PARTNER',
                sortable: true,
                minWidth: 170,
                render: (p) =>
                    p.natureOfPartner ? (
                        <Chip
                            label={p.natureOfPartner}
                            size="small"
                            sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700, backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', border: '1px solid var(--mui-palette-primary-softBorder)' }}
                        />
                    ) : (
                        <Typography sx={cellTextSx}>-</Typography>
                    ),
            },
            {
                id: 'officePhone',
                label: 'PHONE',
                sortable: true,
                minWidth: 150,
                // A tel: link of its own.
                interactive: true,
                render: (p) =>
                    p.officePhone ? (
                        <Box
                            component="a"
                            href={telHref(p.officePhone)}
                            onClick={(e: React.MouseEvent) => e.stopPropagation()}
                            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, ...cellTextSx, textDecoration: 'none', '&:hover': { color: 'var(--crm-blue-700)' } }}
                        >
                            <PhoneOutlinedIcon sx={{ fontSize: 14, color: 'var(--mui-palette-text-muted)' }} />
                            {p.officePhone}
                        </Box>
                    ) : (
                        <Typography sx={cellTextSx}>-</Typography>
                    ),
            },
            {
                id: 'email',
                fieldKey: 'emailAddress',
                label: 'EMAIL ADDRESS',
                sortable: true,
                minWidth: 200,
                render: (p) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
                        <EmailOutlinedIcon sx={{ fontSize: 14, color: 'var(--mui-palette-text-muted)' }} />
                        <Typography sx={cellTextSx}>{primaryEmail(p) || '-'}</Typography>
                    </Box>
                ),
            },
            // The Billing City (older records: their City); filtered as the form's Billing City.
            { id: 'city', fieldKey: 'billingCity', label: 'CITY', sortable: true, minWidth: 120, render: (p) => <Typography sx={cellTextSx}>{cityOf(p) || '-'}</Typography> },
            {
                id: 'billingCountry',
                label: 'BILLING COUNTRY',
                sortable: true,
                minWidth: 130,
                render: (p) => <Typography sx={cellTextSx}>{countryOf(p) || '-'}</Typography>,
            },
            {
                id: 'assignedTo',
                label: 'ASSIGNED TO',
                sortable: true,
                minWidth: 140,
                render: (p) => <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>{assigneeOf(p) || '-'}</Typography>,
            },
            {
                id: 'createdAt',
                label: 'DATE CREATED',
                sortable: true,
                minWidth: 150,
                render: (p) => <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>{p.createdAt ? formatDateTime(p.createdAt) : '-'}</Typography>,
            },
        ],
        []
    );
    const tableFilter = useTableFilter<ExtendedPartnerCompany>({
        module: 'partner-companies',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : partnerCompanyService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    const [importOpen, setImportOpen] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its "saved" toast here and open the saved record in the drawer.
    useSaveFlash(ROUTES.PARTNER_COMPANIES, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerId(flash.recordId);
    });

    // ── Scorecard & counts ───────────────────────────────────────────────────
    // Summary cards, once an admin switches them on under Admin › List Scorecards. They count by the scorecard's
    // field, on the server, over the active tab (the search results count their own rows).
    const goToFirstPage = useCallback(() => setPage(0), []);
    const resolution = useScorecardResolution('partner-companies');
    const groupBy = resolution.groupBy ?? 'natureOfPartner';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by.
    const summaryQuery = usePartnerCompanyListSummary(
        { criteria, pill: activeTab, groupBy, sumBy },
        { enabled: !embeddedInSearch && !resolution.loading }
    );
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    /** Search results only: the matched records left by the Filter dialog, in the active tab. */
    const searchTabRows = useMemo(
        () => (embeddedInSearch ? partnerCompaniesInTab(tableFilter.filteredRows, activeTab, currentUsername) : NO_RECORDS),
        [embeddedInSearch, tableFilter.filteredRows, activeTab, currentUsername]
    );
    const scorecard = useModuleScorecard<ExtendedPartnerCompany>({
        module: 'partner-companies',
        rows: embeddedInSearch ? searchTabRows : undefined,
        counts: embeddedInSearch ? undefined : scorecardCounts,
        onActiveChange: goToFirstPage,
    });
    const { configured: scorecardConfigured, activeId: scorecardActiveId, matches: matchesScorecard } = scorecard;

    // ── Filter tabs ──────────────────────────────────────────────────────────
    const searchTabCounts = useMemo(
        () => (embeddedInSearch ? partnerCompanyTabCounts(tableFilter.filteredRows, currentUsername) : null),
        [embeddedInSearch, tableFilter.filteredRows, currentUsername]
    );
    const allCount = embeddedInSearch ? tableFilter.filteredRows.length : (summaryQuery.data?.total ?? 0);
    const tabCounts = searchTabCounts ?? summaryQuery.data?.pills;
    const filterItems: DataTableFilterItem<PartnerCompanyFilterTab>[] = useMemo(
        () => [
            { id: 'all', label: 'All Partner Companies', icon: <HandshakeOutlinedIcon sx={{ fontSize: 16 }} />, count: allCount },
            {
                id: 'mine',
                label: 'My Partners',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (tabCounts?.mine ?? 0) : 0,
            },
            { id: 'recently_added', label: 'Recently Added', icon: <ScheduleIcon sx={{ fontSize: 16 }} />, count: tabCounts?.recently_added ?? 0 },
        ],
        [allCount, tabCounts, currentUsername]
    );

    // ── The page from the server ─────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<PartnerCompanyListQuery, 'page' | 'limit'>>(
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
    const pageQuery = usePartnerCompanyListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records filtered, searched, sorted and paged in the browser.
    const searchResults = usePartnerCompaniesSearchResults({
        tabRows: searchTabRows,
        enabled: embeddedInSearch,
        matchesCard: matchesScorecard,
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

    // The drawer shows the record from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched record is loaded already.)
    const drawerOnPage = drawerId ? (embeddedInSearch ? scopeRows : paginated).find((p) => p.id === drawerId) : undefined;
    const drawerDetail = usePartnerCompany(drawerId && !drawerOnPage && !embeddedInSearch ? drawerId : undefined);
    const drawerRecord = drawerOnPage ?? (drawerId && !embeddedInSearch ? (drawerDetail.data ?? null) : null);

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
        if (!window.confirm(`Delete ${selectedIds.length} selected partner compan${selectedIds.length === 1 ? 'y' : 'ies'}?`)) return;
        const count = selectedIds.length;
        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            setSelectedIds([]);
            setToast({ open: true, message: `${count} partner compan${count === 1 ? 'y' : 'ies'} deleted successfully.`, severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete partner companies.', severity: 'error' });
        }
    };

    // Header Export (Admin › Roles: Partner Companies › Export): selected rows, else everything matching the filter / search.
    const exportConfig: MasterExportConfig<ExtendedPartnerCompany> = {
        fileName: 'partner-companies',
        noun: { singular: 'partner company', plural: 'partner companies' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: partnerCompanyService.exportFieldSets, download: (file, signal) => partnerCompanyService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        // Selected rows if any, else every record matching the current view (all pages), in the table's order. The
        // list asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((p) => selected.has(p.id)) : searchResults.sortedRows;
            }
            const res = await partnerCompanyService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'partner companies');
            return res.data;
        },
        columns: CSV_COLUMNS,
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };

    const closeDrawer = useCallback(() => setDrawerId(null), []);

    return (
        <CommonMasterView<ExtendedPartnerCompany, PartnerCompanyFilterTab>
            importEntity="partner-companies"
            loading={listLoading}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            breadcrumbItems={[{ label: 'All' }, { label: 'Partner Companies' }]}
            filterConfig={{
                filters: filterItems,
                activeFilter: activeTab,
                onFilterChange: (tab) => {
                    setActiveTab(tab);
                    setPage(0);
                },
            }}
            tableId="partner-companies"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh partner companies.', severity: 'error' }
                                : { open: true, message: 'Partner companies refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.PARTNER_COMPANY_NEW)}
                    newButtonLabel="New Partner Company"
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
                searchPlaceholder: 'Search by name, nature, phone, email, city...',
                pageIds: paginated.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          partnerCompanyService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching partner companies (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching partner companies.', severity: 'error' }));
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
            keyExtractor={(p) => p.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
            onToggleSelectAll={(checked) => setSelectedIds(checked ? paginated.map((p) => p.id) : [])}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(p) => router.push(ROUTES.PARTNER_COMPANY_DETAIL(p.id))}
            getEditHref={(p) => ROUTES.PARTNER_COMPANY_EDIT(p.id)}
            getRowHref={(p) => ROUTES.PARTNER_COMPANY_DETAIL(p.id)}
            onRowClick={(p) => setDrawerId(p.id)}
            activeRowId={drawerRecord?.id}
            viewTooltip="View Partner Company"
            editTooltip="Edit Partner Company"
            emptyTitle="No partner companies yet"
            emptyDescription="Add the channel and referral partners you work with to track them across tickets and organizations."
            emptyActionLabel="Create Partner Company"
            onEmptyAction={() => router.push(ROUTES.PARTNER_COMPANY_NEW)}
            emptyIcon={<HandshakeOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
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
            drawer={<PartnerCompanyDetailDrawer partnerCompany={drawerRecord} open={Boolean(drawerRecord)} onClose={closeDrawer} />}
            isDrawerOpen={Boolean(drawerRecord)}
            toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((prev) => ({ ...prev, open: false }))} />}
        >
            <DataImportModal
                open={importOpen}
                entity="partner-companies"
                onClose={() => setImportOpen(false)}
            />
        </CommonMasterView>
    );
}
