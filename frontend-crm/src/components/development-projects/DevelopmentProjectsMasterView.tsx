'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import IntegrationInstructionsOutlinedIcon from '@mui/icons-material/IntegrationInstructionsOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';

import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import {
    ModuleScorecardSummary,
    SCORECARD_ALL_ID,
    useModuleScorecard,
    useScorecardResolution,
    type ScorecardCounts,
} from '../common/scorecard/useModuleScorecard';
import { scorecardCountsFromSummary } from '../common/scorecard/scorecardItems';
import { StatusSummaryCards } from '../common/StatusSummaryCards';
import { CommonMasterView } from '../common/CommonMasterView';
import { useListPageSize } from '@/components/common/DataTable/useAutoPageSize';
import { useTableFilter } from '../common/TableFilter';
import { MasterHeaderActions, type MasterExportConfig } from '../common/MasterHeaderActions';
import { buildExtendedSearchConfig } from '../common/buildExtendedSearchConfig';
import { AppToast } from '../common/AppToast';
import { type DataTableFilterItem } from '../common/DataTable';
import { RecordDrawerLink } from '@/components/common/RecordDrawerLink';
import { useSaveFlash } from '@/utils/saveFlash';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import type { DevelopmentProject } from '@/types/developmentProject.types';
import {
    useBulkDeleteDevelopmentProjects,
    useDeleteDevelopmentProject,
    useDevelopmentProject,
    useDevelopmentProjectListPage,
    useDevelopmentProjectListSummary,
} from '@/hooks/queries/useDevelopmentProjects';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { developmentProjectService, type DevelopmentProjectListQuery } from '@/services/developmentProject.service';
import { developmentProjectCsvColumns, useDevelopmentProjectColumns } from './developmentProjectColumns';
import { devProjectSummaryItemsFromCounts, type DevProjectBucket } from './devProjectBadges';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const DevelopmentProjectDetailDrawer = lazyOnOpen(() => import('./DevelopmentProjectDetailDrawer').then((m) => m.DevelopmentProjectDetailDrawer));

/** Quick-view pills ('all' = none picked); the status lives on the cards. */
export type DevelopmentProjectFilterTab = 'all' | 'my_projects' | 'overdue';
const FILTER_TABS: readonly DevelopmentProjectFilterTab[] = ['all', 'my_projects', 'overdue'];
const isFilterTab = (value: string | undefined): value is DevelopmentProjectFilterTab => (FILTER_TABS as readonly string[]).includes(value ?? '');
const BUCKETS: readonly DevProjectBucket[] = ['all', 'running', 'pending_testing', 'pending_developer', 'closed'];
const isBucket = (value: string | undefined): value is DevProjectBucket => (BUCKETS as readonly string[]).includes(value ?? '');

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: DevelopmentProject[] = [];

export interface DevelopmentProjectsMasterViewProps {
    /** `?view=my_projects` / `?view=overdue` starts on that pill; `?view=pending_testing` (any card id) on that card. */
    view?: string;
}

export function DevelopmentProjectsMasterView({ view: initialView }: DevelopmentProjectsMasterViewProps) {
    const router = useRouter();
    const { user } = useAuth();
    const currentUsername = user?.username || '';

    // The list pages, filters and counts on the server (POST /api/development-projects/query and /summary).
    const deleteMutation = useDeleteDevelopmentProject();
    const bulkDeleteMutation = useBulkDeleteDevelopmentProjects();
    const [activeTab, setActiveTab] = useResetTab<DevelopmentProjectFilterTab>(isFilterTab(initialView) ? initialView : 'all');
    const [bucket, setBucket] = useState<DevProjectBucket>(isBucket(initialView) ? initialView : 'all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('development-projects');
    const [sortField, setSortField] = useState<string>('createdAt');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    // Tracked by id so the drawer always shows the cached copy and closes if the project is deleted.
    const [drawerId, setDrawerId] = useState<string | null>(null);

    // ── Columns ───────────────────────────────────────────────────────────────
    const openDrawerRecord = useCallback((record: DevelopmentProject) => setDrawerId(record.id), []);
    const columns = useDevelopmentProjectColumns(openDrawerRecord);
    const tableFilter = useTableFilter<DevelopmentProject>({
        module: 'development-projects',
        serverCount: developmentProjectService.count,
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

    // Back from the create / edit form: show its "saved" toast here and open the saved project in the drawer.
    useSaveFlash(ROUTES.DEVELOPMENT_PROJECTS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerId(flash.recordId);
    });

    const closeDrawer = useCallback(() => setDrawerId(null), []);
    const notify = useCallback((message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity }), []);
    const goToFirstPage = useCallback(() => setPage(0), []);

    // ── Cards & counts ────────────────────────────────────────────────────────
    // Built-in cards (All / Running / Pending Testing / Pending Developer Reply / Closed) until an admin sets up a
    // scorecard under Admin › List Scorecards (or switches the cards off). They count on the server, over the pill.
    const resolution = useScorecardResolution('development-projects');
    const groupBy = resolution.groupBy ?? 'status';
    const sumBy = resolution.sumBy;
    const summaryQuery = useDevelopmentProjectListSummary({ criteria, pill: activeTab, groupBy, sumBy }, { enabled: !resolution.loading });
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillCounts = summaryQuery.data?.pills;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    const scorecard = useModuleScorecard<DevelopmentProject>({ module: 'development-projects', counts: scorecardCounts, onActiveChange: goToFirstPage });
    const { configured: scorecardConfigured, hidden: scorecardHidden, activeId: scorecardActiveId } = scorecard;
    const bucketItems = useMemo(
        () => devProjectSummaryItemsFromCounts(summary && !resolution.scorecard ? summary.groups : []),
        [summary, resolution.scorecard]
    );

    // ── Quick View Pills ──────────────────────────────────────────────────────
    // Toggle off on re-click. Overdue: past the Expected Close Date and still running ("today" on the server).
    const filterItems: DataTableFilterItem<DevelopmentProjectFilterTab>[] = useMemo(
        () => [
            {
                id: 'my_projects',
                label: 'My Projects',
                icon: <AccountCircleOutlinedIcon sx={{ fontSize: 16 }} />,
                count: currentUsername ? (pillCounts?.my_projects ?? 0) : 0,
            },
            {
                id: 'overdue',
                label: 'Overdue',
                icon: <EventBusyOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pillCounts?.overdue ?? 0,
                activeColor: 'var(--mui-palette-error-main)',
                activeBgColor: 'var(--mui-palette-error-soft)',
                activeBadgeBgColor: 'var(--crm-red-100)',
            },
        ],
        [pillCounts, currentUsername]
    );

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<DevelopmentProjectListQuery, 'page' | 'limit'>>(
        () => ({
            search: search || undefined,
            sortBy: sortField,
            sortOrder,
            criteria,
            pill: activeTab,
            bucket: scorecardConfigured || scorecardHidden || bucket === 'all' ? undefined : bucket,
            card: scorecardConfigured && scorecardActiveId !== SCORECARD_ALL_ID ? { fieldKey: groupBy, value: scorecardActiveId } : null,
        }),
        [search, sortField, sortOrder, criteria, activeTab, scorecardConfigured, scorecardHidden, bucket, scorecardActiveId, groupBy]
    );
    const pageQuery = useDevelopmentProjectListPage({ ...view, page: page + 1, limit: rowsPerPage });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    const rows = pageQuery.data?.data ?? NO_RECORDS;
    const totalCount = pageQuery.data?.total ?? 0;

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the project from the page, else (opened from a save, or paged away) loads it by id.
    const drawerOnPage = drawerId ? rows.find((p) => p.id === drawerId) : undefined;
    const drawerDetail = useDevelopmentProject(drawerId && !drawerOnPage ? drawerId : undefined);
    const drawerProject = drawerOnPage ?? (drawerId ? (drawerDetail.data ?? null) : null);

    const handleDelete = async (project: DevelopmentProject) => {
        if (!window.confirm(`Are you sure you want to delete "${project.projectNumber}"?`)) return;
        try {
            await deleteMutation.mutateAsync(project.id);
            if (drawerId === project.id) closeDrawer();
            setToast({ open: true, message: 'Development project deleted successfully.', severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete the development project.', severity: 'error' });
        }
    };

    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (!window.confirm(`Are you sure you want to delete ${count} selected development project(s)?`)) return;
        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            if (drawerId && selectedIds.includes(drawerId)) closeDrawer();
            setSelectedIds([]);
            setToast({ open: true, message: `${count} development project(s) deleted successfully.`, severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete development projects.', severity: 'error' });
        }
    };

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    // ── Export ────────────────────────────────────────────────────────────────
    // The selected projects, else every project in the current pill / card / search / Filter view (all pages), in the
    // table's order. The server builds the CSV / Excel file from the form's fields.
    const exportView = selectedIds.length ? { ...view, ids: selectedIds } : view;
    const exportConfig: MasterExportConfig<DevelopmentProject> = {
        fileName: 'development-projects',
        noun: { singular: 'development project', plural: 'development projects' },
        server: {
            fieldSets: developmentProjectService.exportFieldSets,
            download: (file, signal) => developmentProjectService.exportFile(exportView, file, signal),
            selected: selectedIds.length,
        },
        rows: async () => {
            const res = await developmentProjectService.exportRows(exportView);
            exportNoteRef.current = exportCutNote(res, 'development projects');
            return res.data;
        },
        columns: developmentProjectCsvColumns(),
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
        <CommonMasterView<DevelopmentProject, DevelopmentProjectFilterTab>
            loading={pageQuery.isPending}
            breadcrumbItems={[{ label: 'Support' }, { label: 'Development Projects' }]}
            summary={
                <ModuleScorecardSummary
                    state={scorecard}
                    loading={!summary}
                    fallbackCount={bucketItems.length}
                    fallback={
                        <StatusSummaryCards<DevProjectBucket>
                            items={bucketItems}
                            activeId={bucket}
                            onChange={(next) => {
                                setBucket(next);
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
            tableId="development-projects"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh development projects.', severity: 'error' }
                                : { open: true, message: 'Development projects refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.DEVELOPMENT_PROJECT_NEW)}
                    newButtonLabel="New Project"
                    exportConfig={exportConfig}
                />
            )}
            searchConfig={buildExtendedSearchConfig({
                searchQuery,
                onSearchChange: (q) => {
                    setSearchQuery(q);
                    setPage(0);
                },
                searchPlaceholder: 'Search by project ID, organization, contact, developer...',
                pageIds: rows.map((r) => r.id),
                allIds: [],
                onSelectAllMatching: () => {
                    developmentProjectService
                        .ids(view)
                        .then((res) => {
                            setSelectedIds(res.ids);
                            if (res.truncated) {
                                setToast({
                                    open: true,
                                    message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching projects (the limit for one selection).`,
                                    severity: 'warning',
                                });
                            }
                        })
                        .catch(() => setToast({ open: true, message: 'Failed to select the matching projects.', severity: 'error' }));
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
            data={rows}
            keyExtractor={(p) => p.id}
            selectedIds={selectedIds}
            onToggleSelectRow={(id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]))}
            onToggleSelectAll={(checked) => setSelectedIds(checked ? rows.map((p) => p.id) : [])}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(p) => router.push(ROUTES.DEVELOPMENT_PROJECT_DETAIL(p.id))}
            getEditHref={(p) => ROUTES.DEVELOPMENT_PROJECT_EDIT(p.id)}
            onDelete={handleDelete}
            getRowHref={(p) => ROUTES.DEVELOPMENT_PROJECT_DETAIL(p.id)}
            onRowClick={(p) => setDrawerId(p.id)}
            activeRowId={drawerProject?.id}
            viewTooltip="View Project"
            editTooltip="Edit Project"
            deleteTooltip="Delete Project"
            emptyTitle="No development projects found"
            emptyDescription="No projects match your current search and filter criteria."
            emptyActionLabel="New Project"
            onEmptyAction={() => router.push(ROUTES.DEVELOPMENT_PROJECT_NEW)}
            emptyIcon={<IntegrationInstructionsOutlinedIcon sx={{ fontSize: 48, color: 'var(--mui-palette-text-muted)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                entityLabel: 'Projects',
                onPageChange: setPage,
                onRowsPerPageChange: (n) => {
                    setRowsPerPage(n);
                    setPage(0);
                },
            }}
            drawer={
                <DevelopmentProjectDetailDrawer
                    preloadWhenIdle
                    project={drawerProject}
                    open={Boolean(drawerProject)}
                    onClose={closeDrawer}
                    onEdit={(id) => router.push(ROUTES.DEVELOPMENT_PROJECT_EDIT(id))}
                    onNotify={notify}
                />
            }
            isDrawerOpen={Boolean(drawerProject)}
            toast={
                <AppToast
                    open={toast.open}
                    message={toast.message}
                    severity={toast.severity}
                    onClose={() => setToast((prev) => ({ ...prev, open: false }))}
                />
            }
        >
            <RecordDrawerLink module="development-projects" open={setDrawerId} />
        </CommonMasterView>
    );
}
