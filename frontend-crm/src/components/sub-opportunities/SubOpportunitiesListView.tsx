'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';

import { CommonMasterView } from '@/components/common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { MasterHeaderActions, type MasterExportConfig } from '@/components/common/MasterHeaderActions';
import { buildExtendedSearchConfig } from '@/components/common/buildExtendedSearchConfig';
import { StatusSummaryCards, type StatusSummaryItem } from '@/components/common/StatusSummaryCards';
import { AppToast } from '@/components/common/AppToast';
import { DataImportModal } from '@/components/common/import/DataImportModal';
import { ROUTES } from '@/config/constants';
import { useSubOpportunityList } from '@/hooks/queries/useSubOpportunities';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { subOpportunityService } from '@/services/subOpportunity.service';
import { moduleTableTintVars } from '@/theme/moduleColors';
import type { PaginationParams } from '@/types/api.types';
import { CLOSED_WON, IN_PROCESS, type SubOpportunityListRow, type SubOpportunityStatus } from '@/types/subOpportunity.types';
import { useSaveFlash } from '@/utils/saveFlash';
import { deleteSubOpportunity } from './SubOpportunityActions';
import { subOpportunityOwner } from './subOpportunityUi';
import { SUB_OPPORTUNITY_CSV_COLUMNS, useSubOpportunityColumns } from './subOpportunityColumns';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const SubOpportunityDetailDrawer = lazyOnOpen(() => import('./SubOpportunityDetailDrawer').then((m) => m.SubOpportunityDetailDrawer));

type StatusCard = 'all' | SubOpportunityStatus;

/** Stable empty list while the first page loads. */
const NO_ROWS: SubOpportunityListRow[] = [];
/** The API's largest page; reading every matching row (export, Select all matching) asks at most this many pages. */
const FETCH_PAGE_SIZE = 100;
const FETCH_MAX_PAGES = 100;

/** Every row matching the list's search and Status, page by page. */
async function allRows(params: PaginationParams): Promise<SubOpportunityListRow[]> {
    const rows: SubOpportunityListRow[] = [];
    for (let page = 1; page <= FETCH_MAX_PAGES; page++) {
        const res = await subOpportunityService.list({ ...params, page, limit: FETCH_PAGE_SIZE });
        rows.push(...res.data);
        if (res.data.length < FETCH_PAGE_SIZE || rows.length >= res.total) break;
    }
    return rows;
}

/** One status card's count: the matching total under the current search (one row asked for). */
function useStatusCount(search: string, status?: SubOpportunityStatus) {
    const query = useSubOpportunityList({ page: 1, limit: 1, ...(search ? { search } : {}), ...(status ? { status } : {}) });
    return query.data?.total;
}

/**
 * The Sub-opportunities list (CRM-473), under Opportunities in the menu: every invoice raised against part of an
 * opportunity the user can see (never in the Opportunities list itself). Built on the shared list engine
 * (`CommonMasterView` + `DataTable`, CRM-560) so its cards, toolbar, table, pagination and drawer look and work like
 * every other list. Status cards (All / In Process / Closed Won); search by its number, Invoice No, or the
 * opportunity's number, name and organization. Sub-opportunities are made from an opportunity, so there is no New; Import
 * makes many, Delete and Bulk action › Delete Selected move them to the recycle bin (CRM-693).
 */
export function SubOpportunitiesListView() {
    const router = useRouter();
    const [status, setStatus] = useState<StatusCard>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('sub-opportunities');
    const [sortField, setSortField] = useState('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    // The row whose drawer is open. Cleared on close, as on the other lists: the list's docked (persistent) drawer
    // closes by leaving the page, it doesn't slide out on `open={false}` (CRM-626).
    const [drawerRow, setDrawerRow] = useState<SubOpportunityListRow | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    const [importOpen, setImportOpen] = useState(false);
    const notify = useCallback((message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'error') => setToast({ open: true, message, severity }), []);
    useSaveFlash(ROUTES.SUB_OPPORTUNITIES, (flash) => notify(flash.message, flash.severity ?? 'success'));

    const openDrawer = useCallback((row: SubOpportunityListRow) => setDrawerRow(row), []);
    const closeDrawer = useCallback(() => setDrawerRow(null), []);
    const columns = useSubOpportunityColumns(openDrawer);

    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<PaginationParams>(
        () => ({ sortBy: sortField, sortOrder, ...(search ? { search } : {}), ...(status !== 'all' ? { status } : {}) }),
        [sortField, sortOrder, search, status]
    );
    const list = useSubOpportunityList({ ...view, page: page + 1, limit: rowsPerPage });
    const rows = list.data?.data ?? NO_ROWS;
    const totalCount = list.data?.total ?? 0;

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (list.isPlaceholderData || !list.data) return;
        const lastPage = Math.max(0, Math.ceil(list.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [list.data, list.isPlaceholderData, page, rowsPerPage]);

    // ── Status cards ──────────────────────────────────────────────────────────
    const allCount = useStatusCount(search);
    const inProcessCount = useStatusCount(search, IN_PROCESS);
    const closedWonCount = useStatusCount(search, CLOSED_WON);
    const cards = useMemo<StatusSummaryItem<StatusCard>[]>(
        () => [
            { id: 'all', label: 'All Sub-opportunities', count: allCount ?? 0, tone: 'brand', icon: <ReceiptLongOutlinedIcon />, hint: 'Every status' },
            { id: IN_PROCESS, label: IN_PROCESS, count: inProcessCount ?? 0, tone: 'warning', icon: <EditNoteOutlinedIcon />, hint: 'Not Closed Won yet' },
            { id: CLOSED_WON, label: CLOSED_WON, count: closedWonCount ?? 0, tone: 'success', icon: <TaskAltOutlinedIcon />, hint: 'Invoice raised' },
        ],
        [allCount, inProcessCount, closedWonCount]
    );

    // ── Export ────────────────────────────────────────────────────────────────
    // The selected rows, else every row in the current card / search view (all pages), in the table's order.
    const exportConfig: MasterExportConfig<SubOpportunityListRow> = {
        fileName: 'sub-opportunities',
        noun: { singular: 'sub-opportunity', plural: 'sub-opportunities' },
        rows: async () => {
            const matching = await allRows(view);
            if (!selectedIds.length) return matching;
            const picked = new Set(selectedIds);
            return matching.filter((r) => picked.has(r.id));
        },
        columns: SUB_OPPORTUNITY_CSV_COLUMNS,
        onNotify: (message, severity) => setToast({ open: true, message, severity }),
    };

    // ── Delete ────────────────────────────────────────────────────────────────
    const handleDelete = async (row: SubOpportunityListRow) => {
        if (!(await deleteSubOpportunity(row, notify))) return;
        setSelectedIds((prev) => prev.filter((id) => id !== row.id));
        if (drawerRow?.id === row.id) closeDrawer();
    };
    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (!window.confirm(`Delete ${count} selected sub-${count === 1 ? 'opportunity' : 'opportunities'}? What they bill can be billed again on their opportunities.`)) return;
        try {
            const { deleted } = await subOpportunityService.deleteSelected(selectedIds);
            setSelectedIds([]);
            closeDrawer();
            notify(`${deleted} sub-${deleted === 1 ? 'opportunity' : 'opportunities'} deleted.`, 'success');
        } catch (err) {
            notify(err instanceof Error && err.message ? err.message : 'Failed to delete the sub-opportunities.');
        }
    };

    const handleSort = (field: string) => {
        const isAsc = sortField === field && sortOrder === 'asc';
        setSortOrder(isAsc ? 'desc' : 'asc');
        setSortField(field);
        setPage(0);
    };

    return (
        <CommonMasterView<SubOpportunityListRow>
            loading={list.isPending}
            breadcrumbItems={[{ label: 'Sales' }, { label: 'Sub-opportunities' }]}
            summary={
                <StatusSummaryCards<StatusCard>
                    items={cards}
                    activeId={status}
                    onChange={(next) => {
                        setStatus(next);
                        setPage(0);
                    }}
                />
            }
            tableId="sub-opportunities"
            importEntity="sub-opportunities"
            // Their own permissions (Admin › Roles › Sub-opportunities, CRM-639) at the parent's owner; no form of their
            // own in the Form Builder; the table wears the Opportunities tint.
            permissionModule="sub-opportunities"
            rowOwner={subOpportunityOwner}
            formModule={null}
            paperSx={moduleTableTintVars('opportunities')}
            headerActions={() => (
                <MasterHeaderActions<SubOpportunityListRow>
                    onRefresh={async () => {
                        const { isError } = await list.refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh sub-opportunities.', severity: 'error' }
                                : { open: true, message: 'Sub-opportunities refreshed.', severity: 'info' }
                        );
                    }}
                    exportConfig={exportConfig}
                    onImportClick={() => setImportOpen(true)}
                />
            )}
            searchConfig={buildExtendedSearchConfig({
                searchQuery,
                onSearchChange: (q) => {
                    setSearchQuery(q);
                    setPage(0);
                },
                searchPlaceholder: 'Search by number, invoice no, opportunity, organization...',
                pageIds: rows.map((r) => r.id),
                allIds: [],
                onSelectAllMatching: () => {
                    allRows(view)
                        .then((all) => setSelectedIds(all.map((r) => r.id)))
                        .catch(() => setToast({ open: true, message: 'Failed to select the matching sub-opportunities.', severity: 'error' }));
                },
                selectedIds,
                onSelectedIdsChange: setSelectedIds,
                page,
                rowsPerPage,
                totalRecords: totalCount,
                onPageChange: setPage,
                onBulkDelete: () => void handleBulkDelete(),
            })}
            columns={columns}
            data={rows}
            keyExtractor={(r) => r.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]))}
            onToggleSelectAll={(checked) => setSelectedIds(checked ? rows.map((r) => r.id) : [])}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(r) => router.push(ROUTES.SUB_OPPORTUNITY_DETAIL(r.id))}
            // Only an In Process one can be edited (and only where the role's Edit reaches it: rowOwner).
            getEditHref={(r) => (r.status === IN_PROCESS ? ROUTES.SUB_OPPORTUNITY_EDIT(r.id) : undefined)}
            getRowHref={(r) => ROUTES.SUB_OPPORTUNITY_DETAIL(r.id)}
            onRowClick={openDrawer}
            activeRowId={drawerRow?.id ?? null}
            onDelete={(r) => void handleDelete(r)}
            deleteTooltip="Delete Sub-opportunity"
            viewTooltip="View Sub-opportunity"
            editTooltip="Edit Sub-opportunity"
            emptyTitle={search || status !== 'all' ? 'No sub-opportunities match' : 'No sub-opportunities yet'}
            emptyDescription="Open an opportunity at PO or Advance Received and use Create Sub-opportunity to bill part of it."
            emptyIcon={<ReceiptLongOutlinedIcon sx={{ fontSize: 48, color: 'var(--mui-palette-text-muted)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                entityLabel: 'Sub-opportunities',
                onPageChange: setPage,
                onRowsPerPageChange: (n) => {
                    setRowsPerPage(n);
                    setPage(0);
                },
            }}
            drawer={<SubOpportunityDetailDrawer preloadWhenIdle subOpportunity={drawerRow} open={Boolean(drawerRow)} onClose={closeDrawer} onDeleted={(id) => setSelectedIds((prev) => prev.filter((i) => i !== id))} />}
            isDrawerOpen={Boolean(drawerRow)}
            toast={
                <>
                    <AppToast
                        open={toast.open}
                        message={toast.message}
                        severity={toast.severity}
                        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
                    />
                    <DataImportModal open={importOpen} entity="sub-opportunities" onClose={() => setImportOpen(false)} />
                </>
            }
        />
    );
}
