'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { summaryMatches, exportCutNote } from '@/services/listQuery.service';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import NewReleasesOutlinedIcon from '@mui/icons-material/NewReleasesOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutlineOutlined';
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
import { ACTIVE_PRODUCT_STATUS, PRODUCT_STATUS_CATEGORY, type Product } from '@/types/product.types';
import { useBulkDeleteProducts, useMasterData, useProduct, useProductListPage, useProductListSummary } from '@/hooks/queries';
import { productService, type ProductListQuery } from '@/services/product.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { productStatusPill, productTypePill, statusOfPill, typeOfPill, type ProductFilterTab } from './types';
import { useSearchScope } from '../../search/SearchScope';
import { useProductsSearchResults } from './useProductsSearchResults';
import { useProductColumns } from './productColumns';
import { scorecardCountsFromSummary } from '../../common/scorecard/scorecardItems';
import { ModuleScorecardSummary, SCORECARD_ALL_ID, useModuleScorecard, useScorecardResolution, type ScorecardCounts } from '../../common/scorecard/useModuleScorecard';
import { sameOption, useDropdownPillOptions } from '../../common/filterPills/useDropdownPillOptions';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDateTime, exportNumber, exportUser } from '@/utils/exportCells';
import { usageStatusOf } from '@/utils/productUsage';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Fetched when a row is first opened (or once the page is idle), not with the list: see lazyOnOpen.
const ProductDetailDrawer = lazyOnOpen(() => import('../ProductDetailDrawer').then((m) => m.ProductDetailDrawer));

/** Stable empty list while the first page loads (keeps memoized filters from recomputing). */
const NO_RECORDS: Product[] = [];
export function ProductsMasterView() {
    const router = useRouter();
    // Re-renders once the user directory loads, so the export's "Created By" shows full names.
    useMasterData();

    // On the global search results page the table shows the matched records (any owner) instead of this list:
    // those few rows are filtered, sorted and paged here (useProductsSearchResults). The list itself pages, filters
    // and counts on the server (POST /api/products/query and /summary), so it never downloads every product.
    const searchScope = useSearchScope();
    const embeddedInSearch = Boolean(searchScope);
    const scopeRows = (searchScope?.rows ?? NO_RECORDS) as Product[];
    const bulkDeleteMutation = useBulkDeleteProducts();
    const [activeTab, setActiveTab] = useResetTab<ProductFilterTab>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const search = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useListPageSize('products');
    const [sortField, setSortField] = useState<string>('productName');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
    // Tracked by id so the drawer always shows the cached copy and closes if the product is deleted.
    const [drawerProductId, setDrawerProductId] = useState<string | null>(null);
    // ── Declarative Column Definitions ────────────────────────────────────────
    const openDrawerRecord = useCallback((record: Product) => setDrawerProductId(record.id), []);
    const columns = useProductColumns(openDrawerRecord);
    const tableFilter = useTableFilter<Product>({
        module: 'products',
        // Only the search results filter in the browser; the list sends `criteria` to the server.
        rows: embeddedInSearch ? scopeRows : undefined,
        // The dialog's live count and the "N match" chip come from the server (POST /count).
        serverCount: embeddedInSearch ? undefined : productService.count,
        columns,
        onSortChange: (s) => {
            setSortField(s.field);
            setSortOrder(s.order);
        },
        onChange: () => setPage(0),
    });
    const criteria = useMemo(() => (tableFilter.criteria ? { conditions: tableFilter.criteria.conditions } : null), [tableFilter.criteria]);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'info' | 'error' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });

    // Back from the create / edit form: show its "saved" toast here and open the saved record in the drawer.
    useSaveFlash(ROUTES.PRODUCTS, (flash) => {
        setToast({ open: true, message: flash.message, severity: flash.severity ?? 'success' });
        if (flash.recordId) setDrawerProductId(flash.recordId);
    });

    const [importOpen, setImportOpen] = useState(false);

    // ── Quick View Pills ──────────────────────────────────────────────────────
    const showNumber = useShowRecordNumber();
    // One pill per active Product Type option (Admin › Dropdown Manager), so removing or renaming a type there
    // removes or relabels its pill. A pill whose option was removed while selected falls back to All Products.
    const productTypes = useDropdownPillOptions('product_type', 'products');
    // One pill per Status option (Active / Inactive, fixed), labelled as the admin names them.
    const productStatuses = useDropdownPillOptions(PRODUCT_STATUS_CATEGORY, 'products');
    const selectedType = typeOfPill(activeTab);
    const tabType = selectedType ? productTypes.find(selectedType) : undefined;
    const selectedStatus = statusOfPill(activeTab);
    const tabStatus = selectedStatus ? productStatuses.find(selectedStatus) : undefined;
    // The pill the server is asked for: the option's own value (the pill keys are built from it), else All.
    const effectiveTab: ProductFilterTab = tabType
        ? productTypePill(tabType.value)
        : tabStatus
          ? productStatusPill(tabStatus.value)
          : selectedType || selectedStatus
            ? 'all'
            : activeTab;

    // ── Scorecard & counts ────────────────────────────────────────────────────
    // Summary cards, once an admin switches them on under Admin › List Scorecards. They count by the scorecard's
    // field, on the server, over the active pill.
    const goToFirstPage = useCallback(() => setPage(0), []);
    const resolution = useScorecardResolution('products');
    const groupBy = resolution.groupBy ?? 'status';
    const sumBy = resolution.sumBy;
    // Asked for once we know which field the cards count by (else a status count would be fetched, then replaced).
    const summaryQuery = useProductListSummary(
        { criteria, pill: effectiveTab, groupBy, sumBy },
        { enabled: !embeddedInSearch && !resolution.loading }
    );
    // While another grouping's counts are still on screen (kept as placeholder), treat the cards as loading.
    const summary = summaryMatches(summaryQuery.data, groupBy, sumBy) ? summaryQuery.data : undefined;
    const pillCounts = summaryQuery.data?.pills as Record<string, number> | undefined;
    const pillTotal = summaryQuery.data?.total;
    const scorecardCounts = useMemo<ScorecardCounts | undefined>(
        () => (summary && resolution.scorecard ? scorecardCountsFromSummary(summary) : undefined),
        [summary, resolution.scorecard]
    );
    const scorecard = useModuleScorecard<Product>({ module: 'products', counts: scorecardCounts, onActiveChange: goToFirstPage });
    const { configured: scorecardConfigured, activeId: scorecardActiveId } = scorecard;

    // ── The page from the server ──────────────────────────────────────────────
    /** The list's view without paging: what the page, the export and "Select all matching" ask for. */
    const view = useMemo<Omit<ProductListQuery, 'page' | 'limit'>>(
        () => ({
            search: search || undefined,
            sortBy: sortField,
            sortOrder,
            criteria,
            pill: effectiveTab,
            bucket: 'all',
            card: scorecardConfigured && scorecardActiveId !== SCORECARD_ALL_ID ? { fieldKey: groupBy, value: scorecardActiveId } : null,
        }),
        [search, sortField, sortOrder, criteria, effectiveTab, scorecardConfigured, scorecardActiveId, groupBy]
    );
    const pageQuery = useProductListPage({ ...view, page: page + 1, limit: rowsPerPage }, { enabled: !embeddedInSearch });
    const { refetch: refetchPage } = pageQuery;
    const refetch = useCallback(async () => {
        const [pageResult] = await Promise.all([refetchPage(), summaryQuery.refetch()]);
        return pageResult;
    }, [refetchPage, summaryQuery]);

    // Search results: the matched records filtered, searched, sorted and paged in the browser.
    const searchResults = useProductsSearchResults({
        rows: tableFilter.filteredRows,
        enabled: embeddedInSearch,
        searchQuery,
        sortField,
        sortOrder,
        page,
        rowsPerPage,
    });

    const listLoading = !embeddedInSearch && pageQuery.isPending;
    const paginatedProducts = embeddedInSearch ? searchResults.pageRows : (pageQuery.data?.data ?? NO_RECORDS);
    const totalCount = embeddedInSearch ? searchResults.total : (pageQuery.data?.total ?? 0);

    // A page past the end (rows deleted, or a narrower view) moves back to the last page.
    useEffect(() => {
        if (embeddedInSearch || pageQuery.isPlaceholderData || !pageQuery.data) return;
        const lastPage = Math.max(0, Math.ceil(pageQuery.data.total / rowsPerPage) - 1);
        // Correcting a page that no longer exists after the server answered.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (page > lastPage) setPage(lastPage);
    }, [embeddedInSearch, pageQuery.data, pageQuery.isPlaceholderData, page, rowsPerPage]);

    // The drawer shows the product from the page, else (opened from a save, or paged away) loads it by id.
    const drawerOnPage = drawerProductId ? (embeddedInSearch ? scopeRows : paginatedProducts).find((p) => p.id === drawerProductId) : undefined;
    const drawerDetail = useProduct(drawerProductId && !drawerOnPage ? drawerProductId : undefined);
    const selectedDrawerProduct = drawerOnPage ?? (drawerProductId ? (drawerDetail.data ?? null) : null);

    const handleSort = (field: string) => {
        if (sortField === field) {
            setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    const handleToggleSelectAll = (checked?: boolean) => {
        if (checked) {
            setSelectedIds(paginatedProducts.map((p) => p.id));
        } else {
            setSelectedIds([]);
        }
    };

    const handleToggleSelectRow = (id: string) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id]
        );
    };

    /** A note for the export's result message (the export hit the row limit). */
    const exportNoteRef = useRef<string | null>(null);

    // ── CSV Export ────────────────────────────────────────────────────────────
    // The table's columns in its order, with Title Case headers like the other exports (Product No. only while the number is shown), then the other
    // catalogue fields. Labels match the cells: the Status as the admin names it, Usage as Used / Unused.
    const csvColumns = useMemo<CsvColumn<Product>[]>(
        () => [
            ...(showNumber('product') ? [{ header: 'Product No.', value: (p: Product) => p.productCode }] : []),
            { header: 'Product Name', value: (p) => p.productName },
            { header: 'Product Category', value: (p) => p.productCategory },
            { header: 'Manufacturer', value: (p) => p.manufacturer },
            { header: 'HSN Code', value: (p) => p.hsnCode },
            // Plain digits, kept to the stored precision (the table shows up to 3 decimals).
            { header: 'MRP (₹)', value: (p) => exportNumber(p.mrp) },
            { header: 'Tax', value: (p) => p.taxRate },
            { header: 'Usage', value: (p) => usageStatusOf(p.usage) ?? '' },
            {
                header: 'Status',
                value: (p) => {
                    const status = p.status || ACTIVE_PRODUCT_STATUS;
                    return productStatuses.find(status)?.label || status;
                },
            },
            { header: 'Type', value: (p) => p.type },
            { header: 'Cost (₹)', value: (p) => exportNumber(p.cost) },
            { header: 'MSP (₹)', value: (p) => exportNumber(p.msp) },
            { header: 'Discount (%)', value: (p) => exportNumber(p.discount) },
            { header: 'Contract Create', value: (p) => p.contractCreate },
            { header: 'Contract Title', value: (p) => p.contractTitle },
            { header: 'Show Tally Serial No', value: (p) => p.showTallySerial },
            { header: 'Tally Serial Required', value: (p) => p.tallySerialRequired },
            { header: 'Multiple Tally Serials', value: (p) => p.multipleTallySerials },
            { header: 'Maximum Discount', value: (p) => p.maxDiscount },
            { header: 'Maximum Discount (%)', value: (p) => exportNumber(p.maxDiscountPercent) },
            { header: 'Created By', value: (p) => exportUser(p.createdBy) },
            { header: 'Date Created', value: (p) => exportDateTime(p.createdAt) },
        ],
        [showNumber, productStatuses]
    );
    const exportConfig: MasterExportConfig<Product> = {
        fileName: 'products',
        noun: { singular: 'product', plural: 'products' },
        // The server builds a CSV / Excel file from the form's fields (DAT-05 PR B); search results keep the browser CSV.
        server: embeddedInSearch
            ? undefined
            : { fieldSets: productService.exportFieldSets, download: (file, signal) => productService.exportFile(selectedIds.length ? { ...view, ids: selectedIds } : view, file, signal), selected: selectedIds.length },
        // Selected rows if any, else every product matching the current view (all pages), in the table's order. The
        // list asks the server for them; the search results already hold theirs.
        rows: async () => {
            if (embeddedInSearch) {
                const selected = new Set(selectedIds);
                return selected.size ? scopeRows.filter((p) => selected.has(p.id)) : searchResults.sortedRows;
            }
            const res = await productService.exportRows(selectedIds.length ? { ...view, ids: selectedIds } : view);
            // Shown with the "Exported" message (onNotify below) instead of being replaced by it.
            exportNoteRef.current = exportCutNote(res, 'products');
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
    const closeDrawer = useCallback(() => setDrawerProductId(null), []);

    const handleBulkDelete = async () => {
        const count = selectedIds.length;
        if (count === 0) return;
        if (!window.confirm(`Delete ${count} selected product(s)?`)) return;
        try {
            await bulkDeleteMutation.mutateAsync(selectedIds);
            if (drawerProductId && selectedIds.includes(drawerProductId)) {
                closeDrawer();
            }
            setSelectedIds([]);
            setToast({ open: true, message: `${count} product(s) deleted.`, severity: 'success' });
        } catch {
            setToast({ open: true, message: 'Failed to delete products.', severity: 'error' });
        }
    };

    // ── Filter Tabs Configuration ─────────────────────────────────────────────
    // Counts from the server summary (over the records left by the Filter dialog).
    const filterItems: DataTableFilterItem<ProductFilterTab>[] = useMemo(() => {
        const count = (id: string) => pillCounts?.[id] ?? 0;
        return [
            {
                id: 'all',
                label: 'All Products',
                icon: <InventoryOutlinedIcon sx={{ fontSize: 16 }} />,
                count: pillTotal ?? 0,
            },
            ...productStatuses.options.map((option) => ({
                id: productStatusPill(option.value),
                label: option.label,
                icon: sameOption(ACTIVE_PRODUCT_STATUS, option.value) ? <CheckCircleOutlineIcon sx={{ fontSize: 16 }} /> : <PauseCircleOutlineIcon sx={{ fontSize: 16 }} />,
                count: count(productStatusPill(option.value)),
            })),
            ...productTypes.options.map((option) => ({
                id: productTypePill(option.value),
                label: option.label,
                icon: <CategoryOutlinedIcon sx={{ fontSize: 16 }} />,
                count: count(productTypePill(option.value)),
            })),
            {
                id: 'recently_added',
                label: 'Recently Added',
                icon: <NewReleasesOutlinedIcon sx={{ fontSize: 16 }} />,
                count: count('recently_added'),
            },
        ];
    }, [pillCounts, pillTotal, productTypes, productStatuses]);

    return (
        <CommonMasterView<Product, ProductFilterTab>
            importEntity="products"
            loading={listLoading}
            summary={<ModuleScorecardSummary state={scorecard} loading={!embeddedInSearch && !summary} />}
            filterConfig={{
                filters: filterItems,
                activeFilter: effectiveTab,
                onFilterChange: (tab) => {
                    setActiveTab(tab);
                    setPage(0);
                },
            }}
            tableId="products"
            tableFilter={tableFilter}
            headerActions={() => (
                <MasterHeaderActions
                    onRefresh={async () => {
                        const { isError } = await refetch();
                        setToast(
                            isError
                                ? { open: true, message: 'Failed to refresh products.', severity: 'error' }
                                : { open: true, message: 'Products refreshed.', severity: 'info' }
                        );
                    }}
                    onNewClick={() => router.push(ROUTES.PRODUCT_NEW)}
                    newButtonLabel="New Product"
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
                searchPlaceholder: 'Search by name, product category, HSN, manufacturer...',
                pageIds: paginatedProducts.map((r) => r.id),
                allIds: embeddedInSearch ? searchResults.sortedRows.map((r) => r.id) : [],
                onSelectAllMatching: embeddedInSearch
                    ? undefined
                    : () => {
                          productService
                              .ids(view)
                              .then((res) => {
                                  setSelectedIds(res.ids);
                                  if (res.truncated) {
                                      setToast({
                                          open: true,
                                          message: `Selected the first ${res.ids.length.toLocaleString()} of ${res.total.toLocaleString()} matching products (the limit for one selection).`,
                                          severity: 'warning',
                                      });
                                  }
                              })
                              .catch(() => setToast({ open: true, message: 'Failed to select the matching products.', severity: 'error' }));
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
            data={paginatedProducts}
            keyExtractor={(p) => p.id}
            selectedIds={selectedIds}
            onToggleSelectRow={handleToggleSelectRow}
            onToggleSelectAll={handleToggleSelectAll}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onView={(p) => router.push(ROUTES.PRODUCT_DETAIL(p.id))}
            getEditHref={(p) => ROUTES.PRODUCT_EDIT(p.id)}
            getRowHref={(product) => ROUTES.PRODUCT_DETAIL(product.id)}
            onRowClick={(product) => setDrawerProductId(product.id)}
            activeRowId={selectedDrawerProduct?.id}
            viewTooltip="View Product"
            editTooltip="Edit Product"
            emptyTitle="No products in catalog yet"
            emptyDescription="Add your first product to start building the catalog. You can define pricing, HSN codes, and tax rates."
            emptyActionLabel="Add Product"
            onEmptyAction={() => router.push(ROUTES.PRODUCT_NEW)}
            emptyIcon={<InventoryOutlinedIcon sx={{ fontSize: 48, color: 'var(--crm-slate-300)' }} />}
            pagination={{
                page,
                rowsPerPage,
                totalCount,
                onPageChange: setPage,
                onRowsPerPageChange: (n) => {
                    setRowsPerPage(n);
                    setPage(0);
                },
            }}
            drawer={
                <ProductDetailDrawer
                    preloadWhenIdle
                    product={selectedDrawerProduct}
                    open={Boolean(selectedDrawerProduct)}
                    onClose={closeDrawer}
                />
            }
            isDrawerOpen={Boolean(selectedDrawerProduct)}
            toast={
                <AppToast
                    open={toast.open}
                    message={toast.message}
                    severity={toast.severity}
                    onClose={() => setToast((t) => ({ ...t, open: false }))}
                />
            }
        >
            <DataImportModal
                open={importOpen}
                entity="products"
                onClose={() => setImportOpen(false)}
            />
            {!embeddedInSearch && <RecordDrawerLink module="products" open={setDrawerProductId} />}
        </CommonMasterView>
    );
}
