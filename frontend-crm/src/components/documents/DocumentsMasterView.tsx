'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';

import { CommonMasterView } from '../common/CommonMasterView';
import { MasterHeaderActions, type MasterExportConfig } from '../common/MasterHeaderActions';
import { buildExtendedSearchConfig } from '../common/buildExtendedSearchConfig';
import { AppToast } from '../common/AppToast';
import { type DataTableFilterItem } from '../common/DataTable';
import { useFilterController, userLabelOf, type FilterFieldDef, type FilterOption, type ModuleFilterFields } from '../common/TableFilter';
import { useResetTab } from '@/hooks/useResetTab';
import { useAuth } from '@/context/AuthContext';
import { useDocument, useDocumentListPage, useDocumentListSummary } from '@/hooks/queries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { ROUTES } from '@/config/constants';
import { findCrmUser, isListedUser } from '@/services/masterData.store';
import { recordFileService } from '@/services/recordFile.service';
import { fetchWithSession } from '@/services/apiClient';
import { documentService, type DocumentListView } from '@/services/document.service';
import type { Document } from '@/types/document.types';
import { activeOptionValues, findCategory, optionLabelMap } from '@/utils/formConfig';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDate, exportDateTime, exportUser } from '@/utils/exportCells';
import { useDocumentColumns } from './documentColumns';
import { DocumentDetailDrawer } from './DocumentDetailDrawer';
import { DOCUMENT_LABELS as L, FILE_KIND_LABELS, fileKind, type FileKind } from './documentDisplay';

/** Quick-view pills ('all' = none picked); they toggle off on re-click, as on the other lists. */
export type DocumentFilterTab = 'all' | 'my_documents' | 'recent';

/** Days the "Added in 7 Days" pill looks back (a rolling 7 × 24 hours, counted on the server). */
const RECENT_DAYS = 7;

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Document[] = [];

const row = (r: unknown) => r as Document;

/** Stored user values compare as the username. */
const normalizeUser = (value: string) => findCrmUser(value)?.username ?? value.trim();

/** The Filter dialog's fields: the Documentation fields plus the opportunity's, by the labels the forms use. */
function useDocumentFilterFields(): ModuleFilterFields {
    const configs = useFormConfigs();
    const { users } = useMasterData();
    return useMemo(() => {
        const people: FilterOption[] = users
            .filter((u) => !u.isGroupUser && isListedUser(u))
            .map((u) => ({ value: u.username, label: u.status === 'Active' ? u.name || u.username : `${u.name || u.username} (inactive)` }))
            .sort((a, b) => a.label.localeCompare(b.label));
        const stages = findCategory(configs, 'opportunity_sales_stage');
        const stageLabels = optionLabelMap(stages) ?? {};
        const kinds = Object.keys(FILE_KIND_LABELS) as FileKind[];
        const fields: FilterFieldDef[] = [
            { key: 'documentDate', label: L.documentDate, kind: 'date', getValue: (r) => row(r).documentDate },
            { key: 'createdAt', label: L.createdAt, kind: 'date', getValue: (r) => row(r).createdAt },
            { key: 'documentNo', label: L.documentNo, kind: 'text', getValue: (r) => row(r).documentNo },
            { key: 'documentFile', label: `${L.documentFile} (file name)`, kind: 'text', getValue: (r) => row(r).documentFile?.fileName ?? '' },
            {
                key: 'fileType',
                label: 'File Type',
                kind: 'options',
                options: kinds.map((k) => ({ value: k, label: FILE_KIND_LABELS[k] })),
                getValue: (r) => (row(r).documentFile ? fileKind(row(r).documentFile) : ''),
            },
            {
                key: 'salesStage',
                label: L.salesStage,
                kind: 'options',
                options: activeOptionValues(stages).map((value) => ({ value, label: stageLabels[value] ?? value })),
                getValue: (r) => row(r).salesStage,
            },
            { key: 'organizationName', label: L.organizationName, kind: 'text', getValue: (r) => row(r).organizationName },
            { key: 'opportunity', label: L.opportunity, kind: 'text', getValue: (r) => `${row(r).opportunity} ${row(r).opportunityCode}` },
            { key: 'assignedTo', label: L.assignedTo, kind: 'options', options: people, labelOf: userLabelOf, getValue: (r) => row(r).assignedTo, normalizeValue: normalizeUser },
            { key: 'createdBy', label: L.createdBy, kind: 'options', options: people, labelOf: userLabelOf, getValue: (r) => row(r).createdBy, normalizeValue: normalizeUser },
            { key: 'updatedAt', label: L.updatedAt, kind: 'date', getValue: (r) => row(r).updatedAt },
        ];
        const defaultKeys = ['documentDate', 'createdAt', 'salesStage', 'assignedTo', 'createdBy', 'organizationName', 'fileType'];
        return { fields, byKey: new Map(fields.map((f) => [f.key, f])), defaultKeys };
    }, [configs, users]);
}

/**
 * The header Export's CSV columns: the table's columns in its order (headers as the table shows them, by the
 * Documentation field labels), plus the record's other plain fields. Metadata only: the uploaded file is written as
 * its file name, never its contents.
 */
const CSV_COLUMNS: CsvColumn<Document>[] = [
    { header: L.documentNo, value: (d) => d.documentNo },
    { header: L.documentFile, value: (d) => d.documentFile?.fileName ?? '' },
    { header: 'File Type', value: (d) => (d.documentFile ? FILE_KIND_LABELS[fileKind(d.documentFile)] : '') },
    // Export cells keep one fixed format whatever the company display formats.
    { header: L.documentDate, value: (d) => exportDate(d.documentDate) },
    { header: 'Opportunity Code', value: (d) => d.opportunityCode },
    { header: L.opportunity, value: (d) => d.opportunity },
    { header: L.salesStage, value: (d) => d.salesStage },
    { header: L.organizationName, value: (d) => d.organizationName },
    { header: L.contact, value: (d) => d.contact },
    { header: L.assignedTo, value: (d) => exportUser(d.assignedTo) },
    { header: L.createdBy, value: (d) => exportUser(d.createdBy) },
    { header: L.createdAt, value: (d) => exportDateTime(d.createdAt) },
    { header: 'Last Modified By', value: (d) => exportUser(d.updatedBy) },
    { header: L.updatedAt, value: (d) => exportDateTime(d.updatedAt) },
];

function downloadBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = fileName;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Activities › Documents: the documents added on opportunities (Documentation section), as a table with search,
 * the Filter dialog, quick pills, CSV export, bulk file download and pagination. A row opens the side drawer; the eye
 * button opens the detail page. There is no create form: documents are added from the opportunity form.
 *
 * The list pages, filters, searches, sorts and counts on the server (POST /api/documents/query and /summary), so it
 * never downloads every document.
 */
export function DocumentsMasterView() {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';
    // Re-renders once the user directory loads, so the export's user columns show full names.
    useMasterData();

    const [activeTab, setActiveTab] = useResetTab<DocumentFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(10);
    const [sortField, setSortField] = useState('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    const filterFields = useDocumentFilterFields();
    // No `rows`: the filter runs on the server (the list sends `criteria`).
    const tableFilter = useFilterController<Document>({
        module: 'documents',
        title: 'Documents',
        fields: filterFields,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: documentService.count,
        onSortChange: (s) => {
            setSortField(s.field);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    // Tracked by id so the drawer always shows the cached copy and closes if the document goes away.
    const [drawerDocumentId, setDrawerDocumentId] = useState<string | null>(null);
    const closeDrawer = useCallback(() => setDrawerDocumentId(null), []);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // ── Counts (pills only: this list has no cards) ───────────────────────────
    const summaryQuery = useDocumentListSummary({ criteria, pill: activeTab, groupBy: 'salesStage' });
    const pillCounts = summaryQuery.data?.pills;

    // ── Quick View Pills ──────────────────────────────────────────────────────
    const filterItems: DataTableFilterItem<DocumentFilterTab>[] = useMemo(
        () => [
            {
                id: 'my_documents',
                label: 'My Documents',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (pillCounts?.my_documents ?? 0) : 0,
            },
            {
                id: 'recent',
                label: `Added in ${RECENT_DAYS} Days`,
                icon: <EventAvailableOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pillCounts?.recent ?? 0,
            },
        ],
        [pillCounts, currentUsername]
    );

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<DocumentListView>(
        () => ({ search: search || undefined, sortBy: sortField, sortOrder, criteria, pill: activeTab, bucket: 'all', card: null }),
        [search, sortField, sortOrder, criteria, activeTab]
    );
    const pageQuery = useDocumentListPage({ ...view, page: page + 1, limit: rowsPerPage });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    const paginatedDocuments = pageQuery.data?.data ?? NO_RECORDS;
    const totalCount = pageQuery.data?.total ?? 0;

    // A page past the end (records gone, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the document from the page, else (paged away, or hidden by the view) loads it by id.
    const drawerOnPage = drawerDocumentId ? paginatedDocuments.find((d) => d.id === drawerDocumentId) : undefined;
    const drawerDetail = useDocument(drawerDocumentId && !drawerOnPage ? drawerDocumentId : undefined);
    const selectedDrawerDocument = drawerOnPage ?? (drawerDocumentId ? (drawerDetail.data ?? null) : null);

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    // Header Export (Admin › Roles: Documents › Export): selected rows, else every document matching the view (all
    // pages), in the table's order, from the server.
    const exportConfig: MasterExportConfig<Document> = {
        fileName: 'documents',
        noun: { singular: 'document', plural: 'documents' },
        rows: async () => {
            const res = await documentService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = res.truncated
                ? `Only the first ${res.data.length.toLocaleString()} of ${res.total.toLocaleString()} matching documents fit in one export; narrow the filter to export the rest.`
                : null;
            return res.data;
        },
        columns: CSV_COLUMNS,
        onNotify: (message, severity) => {
            const note = exportNoteRef.current;
            exportNoteRef.current = null;
            setToast(note && severity === 'success' ? { open: true, message: `${message} ${note}`, severity: 'warning' } : { open: true, message, severity });
        },
    };

    // ── Bulk Actions ──────────────────────────────────────────────────────────
    const handleDownloadFiles = async () => {
        // The selection may span pages (or come from "Select all matching"): the files are looked up by id.
        let files: NonNullable<Document['documentFile']>[];
        try {
            const onPage = new Map(paginatedDocuments.map((d) => [d.id, d]));
            const allOnPage = selectedIds.every((id) => onPage.has(id));
            const rows = allOnPage ? selectedIds.map((id) => onPage.get(id)!) : await documentService.files(selectedIds);
            files = rows.flatMap((d) => (d.documentFile ? [d.documentFile] : []));
        } catch {
            setToast({ open: true, message: "Couldn't load the selected documents' files.", severity: 'error' });
            return;
        }
        if (files.length === 0) {
            setToast({ open: true, message: 'The selected documents have no files to download.', severity: 'info' });
            return;
        }
        let failed = 0;
        for (const file of files) {
            try {
                const res = await fetchWithSession(recordFileService.fileUrl(file));
                if (!res.ok) throw new Error(String(res.status));
                downloadBlob(await res.blob(), file.fileName);
            } catch {
                failed += 1;
            }
        }
        setToast(
            failed
                ? { open: true, message: `${failed} of ${files.length} file(s) couldn't be downloaded.`, severity: 'error' }
                : { open: true, message: `Downloading ${files.length} file(s).`, severity: 'success' }
        );
    };

    // ── Columns ───────────────────────────────────────────────────────────────
    const openDrawerRecord = useCallback((record: Document) => setDrawerDocumentId(record.id), []);
    const columns = useDocumentColumns(openDrawerRecord);

    const handleSort = (field: string) => {
        const isAsc = sortField === field && sortOrder === 'asc';
        setSortOrder(isAsc ? 'desc' : 'asc');
        setSortField(field);
    };

    const searchConfig = {
        ...buildExtendedSearchConfig({
            searchQuery,
            onSearchChange: (q) => {
                setSearchQuery(q);
                setPage(0);
            },
            searchPlaceholder: 'Search by document no, file, opportunity, organization...',
            pageIds: paginatedDocuments.map((r) => r.id),
            allIds: [],
            onSelectAllMatching: () => {
                documentService
                    .ids(view)
                    .then((res) => {
                        setSelectedIds(res.ids);
                        if (res.truncated) {
                            setToast({
                                open: true,
                                message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching documents (the limit for one selection).`,
                                severity: 'warning',
                            });
                        }
                    })
                    .catch(() => setToast({ open: true, message: 'Failed to select the matching documents.', severity: 'error' }));
            },
            selectedIds,
            onSelectedIdsChange: setSelectedIds,
            page,
            rowsPerPage,
            totalRecords: totalCount,
            onPageChange: setPage,
        }),
        // Read-only module: no delete (a document is removed by setting Add Document to No on its opportunity).
        // CSV export is the header's Export button (selected rows, else the filtered list), gated by the Export permission.
        bulkActionItems: [
            { id: 'download', label: 'Download Selected Files', onClick: () => void handleDownloadFiles() },
        ],
    };

    return (
        <CommonMasterView<Document, DocumentFilterTab>
            loading={pageQuery.isPending}
            breadcrumbItems={[{ label: 'Activities' }, { label: 'Documents' }]}
            filterConfig={{
                filters: filterItems,
                activeFilter: activeTab,
                onFilterChange: (tab) => {
                    setActiveTab((prev) => (prev === tab ? 'all' : tab));
                    setPage(0);
                },
            }}
            tableId="documents"
            formModule={null}
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh documents.', severity: 'error' }
                                : { open: true, message: 'Documents refreshed.', severity: 'info' }
                        );
                    }}
                    exportConfig={exportConfig}
                />
            )}
            searchConfig={searchConfig}
            columns={columns}
            data={paginatedDocuments}
            keyExtractor={(d) => d.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]))}
            onToggleSelectAll={(checked) => setSelectedIds(checked ? paginatedDocuments.map((d) => d.id) : [])}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(d) => router.push(ROUTES.DOCUMENT_DETAIL(d.id))}
            getRowHref={(d) => ROUTES.DOCUMENT_DETAIL(d.id)}
            onRowClick={(d) => setDrawerDocumentId(d.id)}
            activeRowId={selectedDrawerDocument?.id}
            viewTooltip="View Document"
            emptyTitle="No documents found"
            emptyDescription="Documents added on opportunities (Documentation section) show up here."
            emptyIcon={<FolderOpenOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                entityLabel: 'Documents',
                pageSizeOptions: [10, 25, 50],
                onPageChange: setPage,
                onRowsPerPageChange: (n) => {
                    setRowsPerPage(n);
                    setPage(0);
                },
            }}
            drawer={<DocumentDetailDrawer document={selectedDrawerDocument} open={Boolean(selectedDrawerDocument)} onClose={closeDrawer} />}
            isDrawerOpen={Boolean(selectedDrawerDocument)}
            toast={
                <AppToast
                    open={toast.open}
                    message={toast.message}
                    severity={toast.severity}
                    onClose={() => setToast((prev) => ({ ...prev, open: false }))}
                />
            }
        />
    );
}
