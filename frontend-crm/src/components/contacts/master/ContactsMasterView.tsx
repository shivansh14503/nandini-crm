'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import ScheduleIcon from '@mui/icons-material/Schedule';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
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
import { useBulkDeleteContacts, useContact, useContactListPage, useContactListSummary, useMasterData } from '@/hooks/queries';
import { contactService, type ContactListQuery } from '@/services/contact.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import type { Contact } from '@/types/contact.types';
import type { ContactFilterTab } from './types';
import { useSearchScope } from '../../search/SearchScope';
import { useContactsSearchResults } from './useContactsSearchResults';
import { contactLocation, contactPhoneText, contactPrimaryEmail, useContactColumns } from './contactColumns';
import { wasModified } from '../../common/Drawer/RecordAuditFooter';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDateTime, exportList, exportUser, exportYesNo } from '@/utils/exportCells';
import { scorecardCountsFromSummary } from '../../common/scorecard/scorecardItems';
import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../../common/scorecard/useModuleScorecard';
import { useMergedRecordRedirect } from '@/hooks/useMergedRecordRedirect';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const ContactDetailDrawer = lazyOnOpen(() => import('../ContactDetailDrawer').then((m) => m.ContactDetailDrawer));

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Contact[] = [];

/**
 * The header Export's CSV columns: the table's columns first (same headers, same text as the cells), then the other
 * contact fields under their form labels. `locationOf` is the table's Location reader (organization billing City, State).
 */
function contactCsvColumns(locationOf: (c: Contact) => string): CsvColumn<Contact>[] {
    return [
        { header: 'Contact No.', value: (c) => c.contactCode },
        { header: 'Name', value: (c) => c.name },
        { header: 'Designation', value: (c) => c.designation },
        { header: 'Organization Name', value: (c) => c.organizationName },
        { header: 'Mobile', value: (c) => contactPhoneText(c.mobile) },
        { header: 'Office Phone', value: (c) => contactPhoneText(c.officePhone) },
        { header: 'Email', value: contactPrimaryEmail },
        { header: 'Location', value: locationOf },
        // Blank when never edited after creation, as the table's "- - -".
        { header: 'Date Modified', value: (c) => (wasModified(c) ? exportDateTime(c.updatedAt) : '') },
        { header: 'Date Created', value: (c) => exportDateTime(c.createdAt) },
        // Fields the table doesn't show, under the form's labels.
        {
            header: 'Other Emails',
            value: (c) => {
                const primary = contactPrimaryEmail(c);
                return exportList((c.emailAddress ?? []).map((e) => e.email).filter((e) => e !== primary), ', ');
            },
        },
        { header: 'Phone 3', value: (c) => contactPhoneText(c.phone3) },
        { header: 'Phone 4', value: (c) => contactPhoneText(c.phone4) },
        { header: 'Phone 5', value: (c) => contactPhoneText(c.phone5) },
        { header: 'Department', value: (c) => c.department },
        { header: 'Assigned to', value: (c) => exportUser(c.assignedTo) },
        { header: 'Is Primary Contact', value: (c) => exportYesNo(c.isPrimaryContact) },
        { header: 'Left Job', value: (c) => c.leftJob },
        { header: 'Communication Type', value: (c) => exportList(c.communicationType, ', ') },
        { header: 'Do Not Call (DND)', value: (c) => exportYesNo(c.doNotCall) },
        { header: 'Created By', value: (c) => exportUser(c.createdBy) },
    ];
}

export function ContactsMasterView() {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    // Re-renders once the user directory loads, so the export's "Assigned to" / "Created By" show full names.
    useMasterData();

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, sorted and paged here (useContactsSearchResults). The list itself pages, filters
    // and counts on the server (POST /api/contacts/query and /summary), so it never downloads every contact.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Contact[];
    const bulkDeleteMutation = useBulkDeleteContacts();
    const [activeTab, setActiveTab] = useResetTab<ContactFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('contacts');
    const [sortField, setSortField] = useState<string>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Tracked by id so the drawer always shows the cached copy and closes if the contact is deleted.
    const [drawerContactId, setDrawerContactId] = useState<string | null>(null);
    // ── Declarative Column Definitions ──────────────────────────────────────
    const openDrawerRecord = useCallback((record: Contact) => setDrawerContactId(record.id), []);
    // Every row (the list's and global search's) carries its Location from the server.
    const columns = useContactColumns(openDrawerRecord);
    const csvColumns = useMemo(() => contactCsvColumns(contactLocation), []);
    const tableFilter = useTableFilter<Contact>({
        module: 'contacts',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : contactService.count,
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
    useSaveFlash(ROUTES.CONTACTS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerContactId(flash.recordId);
    });

    const [importOpen, setImportOpen] = useState(false);
    const goToFirstPage = useCallback(() => setPage(0), []);

    // ── Scorecard & counts ────────────────────────────────────────────────────
    // Contacts have no built-in cards: the cards appear once an admin saves a scorecard (Admin › List Scorecards),
    // counted on the server by its field over the active pill. The summary also carries the pill counts.
    const resolution = useScorecardResolution('contacts');
    const groupBy = resolution.groupBy ?? 'designation';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else one grouping would be fetched, then replaced).
    const summaryQuery = useContactListSummary({ criteria, pill: activeTab, groupBy, sumBy }, { enabled: !embeddedInSearch && !resolution.loading });
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillCounts = summaryQuery.data?.pills;
    const pillTotal = summaryQuery.data?.total;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    const scorecard = useModuleScorecard<Contact>({ module: 'contacts', counts: scorecardCounts, onActiveChange: goToFirstPage });
    const { configured: scorecardConfigured, activeId: scorecardActiveId } = scorecard;

    // ── Filter Tabs Configuration ────────────────────────────────────────────
    // Counted over the records left by the Filter dialog (not the pill, card or search), on the server.
    const filterItems: DataTableFilterItem<ContactFilterTab>[] = useMemo(
        () => [
            {
                id: 'all',
                label: 'All Contacts',
                icon: <PersonOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pillTotal ?? 0,
            },
            {
                id: 'primary',
                label: 'Primary Contacts',
                icon: <StarBorderIcon sx={{ fontSize: 16 }} />,
                count: pillCounts?.primary ?? 0,
            },
            {
                id: 'my_contacts',
                label: 'My Contacts',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (pillCounts?.my_contacts ?? 0) : 0,
            },
            {
                id: 'recently_added',
                label: 'Recently Added',
                icon: <ScheduleIcon sx={{ fontSize: 16 }} />,
                count: pillCounts?.recently_added ?? 0,
            },
        ],
        [pillCounts, pillTotal, currentUsername]
    );

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<ContactListQuery, 'page' | 'limit'>>(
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
    const pageQuery = useContactListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records filtered, searched, sorted and paged in the browser.
    const searchResults = useContactsSearchResults({
        rows: tableFilter.filteredRows,
        enabled: embeddedInSearch,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedContacts = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the contact from the page, else (opened from a save, or paged away) loads it by id.
    // (In the search results every matched contact is loaded, including ones the user can't open through the list API.)
    const drawerOnPage = drawerContactId ? (embeddedInSearch ? scopeRows : paginatedContacts).find((c) => c.id === drawerContactId) : undefined;
    const drawerDetail = useContact(drawerContactId && !drawerOnPage ? drawerContactId : undefined);
    const selectedDrawerContact = drawerOnPage ?? (drawerContactId ? (drawerDetail.data ?? null) : null);
    // A merged-away contact opened by id (a save flash, a recent view, an old link) shows its surviving contact instead (DAT-02).
    const mergedToast = useMergedRecordRedirect('contacts', drawerDetail.error, setDrawerContactId);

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

    const handleToggleSelectRow = (id: string) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const handleToggleSelectAll = (checked?: boolean) => {
        if (checked) {
            setSelectedIds(paginatedContacts.map((c) => c.id));
        } else {
            setSelectedIds([]);
        }
    };

    const handleBulkDelete = async () => {
        if (!window.confirm(`Delete ${selectedIds.length} selected contact(s)?`)) return;
        const count = selectedIds.length;
        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            setSelectedIds([]);
            setToast({
                open: true,
                message: `${count} contact(s) deleted successfully.`,
                severity: 'success',
            });
        } catch {
            setToast({ open: true, message: 'Failed to delete contacts.', severity: 'error' });
        }
    };

    // Header Export (Admin › Roles: Contacts › Export): selected rows, else everything matching the tab / card /
    // filter / search (all pages), in the table's order. The list asks the server; the search results hold theirs.
    const exportConfig: MasterExportConfig<Contact> = {
        fileName: 'contacts',
        noun: { singular: 'contact', plural: 'contacts' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: contactService.exportFieldSets, download: (file, signal) => contactService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((c) => selected.has(c.id)) : searchResults.sortedRows;
            }
            const res = await contactService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'contacts');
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
    const closeDrawer = useCallback(() => setDrawerContactId(null), []);

    return (
        <CommonMasterView<Contact, ContactFilterTab>
            importEntity="contacts"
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
            tableId="contacts"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh contacts.', severity: 'error' }
                                : { open: true, message: 'Contacts refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.CONTACT_NEW)}
                    newButtonLabel="New Contact"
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
                searchPlaceholder: 'Search by name, organization, phone, email...',
                pageIds: paginatedContacts.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          contactService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching contacts (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching contacts.', severity: 'error' }));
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
            data={paginatedContacts}
            keyExtractor={(c) => c.id}
            selectedIds={selectedIds}
            onToggleSelectRow={handleToggleSelectRow}
            onToggleSelectAll={handleToggleSelectAll}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(c) => router.push(ROUTES.CONTACT_DETAIL(c.id))}
            getEditHref={(c) => ROUTES.CONTACT_EDIT(c.id)}
            getRowHref={(c) => ROUTES.CONTACT_DETAIL(c.id)}
            onRowClick={(c) => setDrawerContactId(c.id)}
            activeRowId={selectedDrawerContact?.id}
            viewTooltip="View Contact"
            editTooltip="Edit Contact"
            emptyTitle="No contacts recorded yet"
            emptyDescription="Create your first contact person and link them to an active organization account."
            emptyActionLabel="Create Contact"
            onEmptyAction={() => router.push(ROUTES.CONTACT_NEW)}
            emptyIcon={<PersonOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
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
            drawer={
                <ContactDetailDrawer
                    preloadWhenIdle
                    contact={selectedDrawerContact}
                    open={Boolean(selectedDrawerContact)}
                    onClose={closeDrawer}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerContact)}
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
                entity="contacts"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="contacts" open={setDrawerContactId} />}
        </CommonMasterView>
    );
}
