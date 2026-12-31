'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import LocalFireDepartmentOutlinedIcon from '@mui/icons-material/LocalFireDepartmentOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import { StatusSummaryCards, type StatusSummaryItem } from '../common/StatusSummaryCards';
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
import type { Lead } from '@/types/lead.types';
import { useBulkDeleteLeads, useDropdownOptionLabel, useLead, useLeadListPage, useLeadListSummary, useMasterData } from '@/hooks/queries';
import { leadService, type LeadListQuery } from '@/services/lead.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDate, exportDateTime, exportList, exportUser } from '@/utils/exportCells';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { type LeadFilterTab, type LeadStatusBucket } from './master';
import { leadStatusSummaryItemsFromCounts } from './master/leadStatusCards';
import { useLeadsSearchResults } from './master/useLeadsSearchResults';
import { useSearchScope } from '../search/SearchScope';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../common/scorecard/useModuleScorecard';
import { useLeadColumns } from './leadColumns';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const LeadDetailDrawer = lazyOnOpen(() => import('./LeadDetailDrawer').then((m) => m.LeadDetailDrawer));

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Lead[] = [];

/** The lead's email addresses for the CSV, primary first, joined with ', '. */
function leadEmails(l: Lead): string {
    const emails = [...(l.emailAddress ?? [])].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
    return exportList(emails.map((e) => e.email), ', ');
}

/** The lead's assignee(s) by display name; several (comma-separated) are joined with ', '. */
function leadAssignees(l: Lead): string {
    return exportList((l.assignedTo || '').split(',').map((u) => exportUser(u.trim())), ', ');
}

export function LeadsMasterView() {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    const leadSourceLabel = useDropdownOptionLabel('shared_lead_source');
    const customerResponseLabel = useDropdownOptionLabel('lead_customer_response');
    // Re-renders once the user directory loads, so the export's User column shows full names.
    useMasterData();

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, sorted and paged here (LeadsSearchResults below). The list itself pages,
    // filters and counts on the server (POST /api/leads/query and /summary), so it never downloads every lead.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Lead[];
    const bulkDeleteMutation = useBulkDeleteLeads();
    const [activeTab, setActiveTab] = useResetTab<LeadFilterTab>('all');
    const [statusBucket, setStatusBucket] = useState<LeadStatusBucket>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('leads');
    // Newest leads first by default.
    const [sortField, setSortField] = useState<string>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Tracked by id so the drawer always shows the cached copy and closes if the lead is deleted.
    const [drawerLeadId, setDrawerLeadId] = useState<string | null>(null);
    // ── Declarative Column Definitions ────────────────────────────────────────
    const openDrawerRecord = useCallback((record: Lead) => setDrawerLeadId(record.id), []);
    const columns = useLeadColumns(openDrawerRecord);
    const tableFilter = useTableFilter<Lead>({
        module: 'leads',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : leadService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field);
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
    useSaveFlash(ROUTES.LEADS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerLeadId(flash.recordId);
    });

    const [importOpen, setImportOpen] = useState(false);
    const goToFirstPage = useCallback(() => setPage(0), []);

    // ── Scorecard & counts ────────────────────────────────────────────────────
    // A scorecard set up under Admin › List Scorecards replaces the built-in status cards (or, switched off, hides
    // both). The cards count by its field (else by status), on the server, over the active pill.
    const resolution = useScorecardResolution('leads');
    const groupBy = resolution.groupBy ?? 'status';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a status count would be fetched, then replaced).
    const summaryQuery = useLeadListSummary({ criteria, pill: activeTab, groupBy, sumBy }, { enabled: !embeddedInSearch && !resolution.loading });
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillCounts = summaryQuery.data?.pills;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    const scorecard = useModuleScorecard<Lead>({ module: 'leads', counts: scorecardCounts, onActiveChange: goToFirstPage });
    const { configured: scorecardConfigured, hidden: scorecardHidden, activeId: scorecardActiveId } = scorecard;

    // ── Status Summary Cards (built-in, until a scorecard is configured) ───────
    const statusSummaryItems: StatusSummaryItem<LeadStatusBucket>[] = useMemo(
        () => leadStatusSummaryItemsFromCounts(summary && !resolution.scorecard ? summary.groups : []),
        [summary, resolution.scorecard]
    );

    // ── Quick View Pills ──────────────────────────────────────────────────────
    // Status (All / New / ...) lives on the summary cards; the pills are non-status views and toggle off on re-click.
    const filterItems: DataTableFilterItem<LeadFilterTab>[] = useMemo(() => {
        const pills = pillCounts;
        return [
            {
                id: 'hot',
                label: 'Hot Leads',
                icon: <LocalFireDepartmentOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pills?.hot ?? 0,
                activeColor: 'var(--mui-palette-error-main)',
                activeBgColor: 'var(--mui-palette-error-soft)',
                activeBadgeBgColor: 'var(--crm-red-100)',
            },
            {
                id: 'followup_today',
                label: 'Followup Today',
                icon: <TodayOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pills?.followup_today ?? 0,
                activeColor: 'var(--mui-palette-warning-main)',
            },
            {
                id: 'overdue',
                label: 'Overdue',
                icon: <EventBusyOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pills?.overdue ?? 0,
                activeColor: 'var(--mui-palette-error-main)',
                activeBgColor: 'var(--mui-palette-error-soft)',
                activeBadgeBgColor: 'var(--crm-red-100)',
            },
            {
                id: 'my_leads',
                label: 'My Leads',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (pills?.my_leads ?? 0) : 0,
            },
        ];
    }, [pillCounts, currentUsername]);

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<LeadListQuery, 'page' | 'limit'>>(
        () => ({
            search: search || undefined,
            sortBy: sortField,
            sortOrder,
            criteria,
            pill: activeTab,
            bucket: scorecardConfigured || scorecardHidden ? 'all' : statusBucket,
            card: scorecardConfigured && scorecardActiveId !== SCORECARD_ALL_ID ? { fieldKey: groupBy, value: scorecardActiveId } : null,
        }),
        [search, sortField, sortOrder, criteria, activeTab, scorecardConfigured, scorecardHidden, statusBucket, scorecardActiveId, groupBy]
    );
    const pageQuery = useLeadListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records filtered, searched, sorted and paged in the browser.
    const searchResults = useLeadsSearchResults({
        rows: tableFilter.filteredRows,
        enabled: embeddedInSearch,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
        leadSourceLabel,
    });

    const leadsLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedLeads = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the lead from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched lead is loaded, including ones the user can't open through the list API.)
    const drawerOnPage = drawerLeadId ? (embeddedInSearch ? scopeRows : paginatedLeads).find((l) => l.id === drawerLeadId) : undefined;
    const drawerDetail = useLead(drawerLeadId && !drawerOnPage ? drawerLeadId : undefined);
    const selectedDrawerLead = drawerOnPage ?? (drawerLeadId ? (drawerDetail.data ?? null) : null);
    // A merged-away lead opened by id (a save flash, a recent view, an old link) shows its surviving lead instead (DAT-02).
    const mergedToast = useMergedRecordRedirect('leads', drawerDetail.error, setDrawerLeadId);

    const showNumber = useShowRecordNumber();
    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    // ── CSV Export ────────────────────────────────────────────────────────────
    // The table's columns first (same headers, display text), then the other scalar fields of the lead.
    const csvColumns: CsvColumn<Lead>[] = useMemo(
        () => [
            ...(showNumber('lead') ? [{ header: 'Lead Number', value: (l: Lead) => l.leadCode }] : []),
            { header: 'Name', value: (l) => l.name },
            { header: 'Rating', value: (l) => l.rating },
            { header: 'Lead Source', value: (l) => leadSourceLabel(l.leadSource) },
            { header: 'Product Category', value: (l) => exportList(l.productCategory, ', ') },
            { header: 'Organization Name', value: (l) => l.organizationName },
            { header: 'Status', value: (l) => l.status },
            { header: 'Email', value: leadEmails },
            { header: 'Mobile', value: (l) => l.mobile },
            { header: 'Latest Remarks', value: (l) => l.remarks },
            { header: 'Next Followup Date', value: (l) => exportDate(l.nextFollowupDate) },
            { header: 'Assigned to', value: leadAssignees },
            // Export cells keep one fixed format whatever the company display formats.
            { header: 'Date Created', value: (l) => exportDateTime(l.createdAt) },
            { header: 'Next Followup Time', value: (l) => l.nextFollowupTime },
            { header: 'Followup Type', value: (l) => l.followupType },
            { header: 'Customer Response', value: (l) => customerResponseLabel(l.customerResponse) },
            { header: 'Lead Type', value: (l) => l.leadType },
            { header: 'Designation', value: (l) => l.designation },
            { header: 'Department', value: (l) => l.department },
            { header: 'Other Phone', value: (l) => l.otherPhone },
            { header: 'Mailing Name', value: (l) => l.mailingName },
            { header: 'Trade Name', value: (l) => l.tradeName },
            { header: 'Registration Type', value: (l) => l.registrationType },
            { header: 'GST Number', value: (l) => l.gstNumber },
            { header: 'Turnover', value: (l) => l.turnover },
            { header: 'No of Employee', value: (l) => l.noOfEmployee },
            { header: 'Referred By', value: (l) => l.referredBy },
            { header: 'Partner Company', value: (l) => l.partnerCompany },
            { header: 'City', value: (l) => l.primaryCity },
            { header: 'State', value: (l) => l.primaryState },
            { header: 'Postal Code', value: (l) => l.primaryPostalCode },
            { header: 'Country', value: (l) => l.primaryCountry },
            { header: 'Created By', value: (l) => exportUser(l.createdBy) },
        ],
        [showNumber, leadSourceLabel, customerResponseLabel]
    );
    const exportConfig: MasterExportConfig<Lead> = {
        fileName: 'leads',
        noun: { singular: 'lead', plural: 'leads' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: leadService.exportFieldSets, download: (file, signal) => leadService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        // Selected rows if any, else every lead matching the current view (all pages), in the table's order. The list
        // asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((l) => selected.has(l.id)) : searchResults.sortedRows;
            }
            const res = await leadService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'leads');
            return res.data;
        },
        columns: csvColumns,
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };

    const handleToggleSelectAll = (checked?: boolean) => {
        if (checked) {
            setSelectedIds(paginatedLeads.map((l) => l.id));
        } else {
            setSelectedIds([]);
        }
    };

    const handleToggleSelectRow = (id: string) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
    };

    const handleSort = (field: string) => {
        if (sortField === field) {
            setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (!confirm(`Are you sure you want to delete ${count} selected lead(s)?`)) return;

        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            setSelectedIds([]);
            setToast({
                open: true,
                message: `${count} lead(s) deleted successfully.`,
                severity: 'success',
            });
        } catch {
            setToast({ open: true, message: 'Failed to delete leads.', severity: 'error' });
        }
    };

    // Row clicks only open the drawer; its eye button leads on to the detail page with the related modules.
    const closeDrawer = useCallback(() => setDrawerLeadId(null), []);

    return (
        <CommonMasterView<Lead, LeadFilterTab>
            importEntity="leads"
            breadcrumbItems={[
                { label: 'Sales' },
                { label: 'Leads' },
            ]}
            loading={leadsLoading}
            summary={
                <ModuleScorecardSummary
                    state={scorecard}
                    loading={!embeddedInSearch && !summary}
                    fallbackCount={statusSummaryItems.length}
                    fallback={
                        <StatusSummaryCards<LeadStatusBucket>
                            items={statusSummaryItems}
                            activeId={statusBucket}
                            onChange={(bucket) => {
                                setStatusBucket(bucket);
                                setPage(0);
                            }}
                            settingsHref={scorecard.settingsHref}
                        />
                    }
                />
            }
            filterConfig={{
                filters: filterItems,
                activeFilter: activeTab,
                onFilterChange: (tab) => {
                    setActiveTab((prev) => (prev === tab ? 'all' : tab));
                    setPage(0);
                },
            }}
            tableId="leads"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh leads.', severity: 'error' }
                                : { open: true, message: 'Leads refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.LEAD_NEW)}
                    newButtonLabel="New Lead"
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
                searchPlaceholder: 'Search by name, company, phone, product, status...',
                pageIds: paginatedLeads.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          leadService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching leads (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching leads.', severity: 'error' }));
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
            data={paginatedLeads}
            keyExtractor={(l) => l.id}
            selectedIds={selectedIds}
            onToggleSelectRow={handleToggleSelectRow}
            onToggleSelectAll={handleToggleSelectAll}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(l) => setDrawerLeadId(l.id)}
            getEditHref={(l) => ROUTES.LEAD_EDIT(l.id)}
            getRowHref={(lead) => ROUTES.LEAD_DETAIL(lead.id)}
            onRowClick={(lead) => setDrawerLeadId(lead.id)}
            activeRowId={selectedDrawerLead?.id}
            viewTooltip="View Lead Details"
            editTooltip="Edit Lead"
            emptyTitle="No leads in pipeline"
            emptyDescription="Record new prospective clients, followups, and product interests to begin converting sales."
            emptyActionLabel="Create Lead"
            onEmptyAction={() => router.push(ROUTES.LEAD_NEW)}
            emptyIcon={<PersonOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
            minHeight={300}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                onPageChange: (newPage) => setPage(newPage),
                onRowsPerPageChange: (newRows) => {
                    setRowsPerPage(newRows);
                    setPage(0);
                },
            }}
            drawer={
                <LeadDetailDrawer
                    preloadWhenIdle
                    lead={selectedDrawerLead}
                    open={Boolean(selectedDrawerLead)}
                    onClose={closeDrawer}
                    onEdit={(id) => router.push(ROUTES.LEAD_EDIT(id))}
                    onShowToast={(message, severity = 'success') => {
                        setToast({ open: true, message, severity });
                    }}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerLead)}
            toast={
                <>
                    <AppToast
                        open={toast.open}
                        message={toast.message}
                        severity={toast.severity}
                        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
                    />
                    {mergedToast}
                </>
            }
        >
            <DataImportModal
                open={importOpen}
                entity="leads"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="leads" open={setDrawerLeadId} />}
        </CommonMasterView>
    );
}
