'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import {
    Box,
    Button,
    Typography,
    IconButton,
    Chip,
    Tooltip,
    InputBase,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseIcon from '@mui/icons-material/Close';
import MailOutlineRoundedIcon from '@mui/icons-material/MailOutlineRounded';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SearchIcon from '@mui/icons-material/Search';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import { QuotationIcon } from '@/components/common/QuotationIcon';
import ViewColumnIcon from '@mui/icons-material/ViewColumn';

import {
    ColumnVisibilityPopover,
    DataTable,
    DataTablePagination,
    MAX_PINNED_COLUMNS,
    isCrmModuleKey,
    useColumnVisibility,
    useFormFieldColumns,
    type DataTableColumn,
    type SortOrder,
} from '../DataTable';
import { useScorecardColumns } from '../scorecard/scorecardDisplay';
import { useLeadColumns } from '@/components/leads/leadColumns';
import { useOpportunityColumns } from '@/components/opportunities/opportunityColumns';
import { useQuotationColumns } from '@/components/quotations/quotationColumns';
import { useOrganizationColumns } from '@/components/organizations/organizationColumns';
import { useContactColumns } from '@/components/contacts/master/contactColumns';
import { useTicketColumns } from '@/components/tickets/master/ticketColumns';
import { useContractColumns } from '@/components/contracts/contractColumns';
import { useProductColumns } from '@/components/products/master/productColumns';
import { useActivityColumns } from '@/components/activities/activityColumns';
import type { Product } from '@/types/product.types';
import { RecordEmailsTab } from '@/components/customer-emails/RecordEmailsTab';
import { RecordLink } from '../RecordLink';
import { ROUTES } from '@/config/constants';
import {
    EMAIL_HISTORY_OF,
    RELATED_FIRST_ROWS,
    relatedRecordId,
    relatedRowForModule,
    normalizeRelatedModuleKey,
    relatedServerModule,
    relatedSummaryOptions,
    resolveRelatedRecordsForModule,
    useRelatedDatasets,
    type CrmEntityType,
} from '@/config/relatedModules.config';
import { useRelatedPage, useRelatedRecords } from '@/hooks/queries/useRelatedRecords';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePermissions } from '@/hooks/usePermissions';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { glassSurfaceSx, GLASS_SHADOW, GLASS_RADIUS, FLOAT_INSET, NAVBAR_HEIGHT } from '@/theme/glass';
import { moduleKeyFrom, moduleTableTintVars } from '@/theme/moduleColors';
import { useEmailLoggingOn } from '@/utils/emailLogging';
import type { PermissionModule } from '@/utils/permissions';
import { isShownField } from '@/utils/recordNumbers';
import { fmtMoney } from '@/utils/formats';
import { LINE_ITEM_LABELS } from '@/lib/line-items';

export interface RelatedRecordsTableViewProps {
    open: boolean;
    moduleId: string;
    moduleTitle: string;
    parentEntityTitle: string;
    leftOffset: number; // left edge (px): just past the floating related-modules dock (rail or pinned) + a 12px gap
    rightOffset: number; // width of right drawer (~540px - 580px)
    isRightDrawerCollapsed?: boolean;
    onClose?: () => void;
    /** Back to the parent record's details (CRM-376): closes the table and shows the record again. */
    onBack?: () => void;
    /** Tooltip of the close button. */
    closeTooltip?: string;
    onRowClick: (row: Record<string, unknown>, moduleId: string) => void;
    parentRecordId?: string;
    entityData?: unknown;
    entityType?: CrmEntityType;
}

type RelatedRow = Record<string, unknown>;

/** The module whose records a related module lists: Member Organizations are organizations (CRM-303). */
const recordModuleOf = (moduleKey: string) => (moduleKey === 'member_organizations' ? 'organizations' : moduleKey);

/**
 * The Create button of a related module (CRM-303): on an organization, Contacts and Opportunities open their create
 * form with the organization filled in. Null where the table has no Create button.
 */
function relatedCreateAction(entityType: CrmEntityType, moduleKey: string, recordId: string): { label: string; href: string; module: PermissionModule } | null {
    if (entityType !== 'organization' || !recordId) return null;
    const organization = `?organizationId=${encodeURIComponent(recordId)}`;
    if (moduleKey === 'contacts') return { label: 'Create Contact', href: `${ROUTES.CONTACT_NEW}${organization}`, module: 'contacts' };
    if (moduleKey === 'opportunities') return { label: 'Create Opportunity', href: `${ROUTES.OPPORTUNITY_NEW}${organization}`, module: 'opportunities' };
    return null;
}

/** The related record's full page, for modules whose rows are real records (others have no page to open). */
function relatedRecordHref(moduleKey: string, row: RelatedRow): string | undefined {
    const id = row.id ? String(row.id) : '';
    switch (moduleKey) {
        case 'leads':
            return id ? ROUTES.LEAD_DETAIL(id) : undefined;
        case 'opportunities':
            return id ? ROUTES.OPPORTUNITY_DETAIL(id) : undefined;
        case 'quotations':
            return id ? ROUTES.QUOTATION_DETAIL(id) : undefined;
        case 'organizations':
            return id ? ROUTES.ORGANIZATION_DETAIL(id) : undefined;
        case 'contacts':
            return id ? ROUTES.CONTACT_DETAIL(id) : undefined;
        case 'tickets':
            return id ? ROUTES.TICKET_DETAIL(id) : undefined;
        case 'contracts':
            return id ? ROUTES.CONTRACT_DETAIL(id) : undefined;
        case 'activities':
            return id ? ROUTES.ACTIVITY_DETAIL(id) : undefined;
        case 'products':
            // Line-item rows carry their own id; the catalogue product is `productId`.
            return row.productId ? ROUTES.PRODUCT_DETAIL(String(row.productId)) : undefined;
        default:
            return undefined;
    }
}

const formatCurrency = (val: unknown): string => {
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val ?? '-');
    return fmtMoney(num, { maxDecimals: 0 });
};

/** Product rows here are line items whose own id isn't the product's: link to the catalogue product instead. */
const catalogueProductId = (p: Product) => String((p as unknown as RelatedRow).productId ?? p.id);

/** 'LEAD SOURCE' → 'Lead Source'. */
function titleCaseLabel(label: string): string {
    return label.toLowerCase().replace(/(^|[\s\-/(&])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

function getModuleIcon(moduleKey: string): React.ReactNode {
    switch (moduleKey) {
        case 'activities':
            return <AssignmentOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'tickets':
            return <ConfirmationNumberOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'contacts':
            return <PeopleOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'contracts':
            return <HistoryEduOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'history':
            return <MailOutlineRoundedIcon sx={{ fontSize: 17 }} />;
        case 'changes':
            return <HistoryOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'leads':
            return <PersonAddAlt1OutlinedIcon sx={{ fontSize: 17 }} />;
        case 'organizations':
            return <AccountTreeOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'opportunities':
            return <TrendingUpOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'member_organizations':
            return <AccountTreeOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'documents':
            return <FolderOutlinedIcon sx={{ fontSize: 17 }} />;
        case 'products':
            return <Inventory2OutlinedIcon sx={{ fontSize: 17 }} />;
        case 'quotations':
            return <QuotationIcon sx={{ fontSize: 17 }} />;
        default:
            return <AssignmentOutlinedIcon sx={{ fontSize: 17 }} />;
    }
}

function renderPrimaryCell(value: unknown, mono = false, href?: string): React.ReactNode {
    // A real link when the record has a page: a plain click still bubbles to the row (secondary drawer),
    // while Ctrl / middle / right click open the page in a new tab.
    if (href && value) {
        return (
            <RecordLink
                href={href}
                sx={{
                    display: 'block',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    fontFamily: mono ? 'monospace' : 'inherit',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                }}
            >
                {String(value)}
            </RecordLink>
        );
    }
    return (
        <Typography
            noWrap
            sx={{
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'var(--crm-text-blue-700)',
                fontFamily: mono ? 'monospace' : 'inherit',
                cursor: 'pointer',
                '&:hover': { textDecoration: 'underline' },
            }}
        >
            {String(value || '-')}
        </Typography>
    );
}

function renderStatusPill(status: unknown): React.ReactNode {
    const label = String(status || 'Active');
    const lower = label.toLowerCase();
    let bg = 'var(--mui-palette-background-hover)';
    let color = 'var(--crm-slate-600)';
    let border = 'var(--mui-palette-border-strong)';

    if (
        lower.includes('active') ||
        lower.includes('completed') ||
        lower.includes('accepted') ||
        lower.includes('won') ||
        lower.includes('published') ||
        lower.includes('resolved')
    ) {
        bg = 'var(--mui-palette-success-soft)';
        color = 'var(--crm-emerald-700)';
        border = 'var(--mui-palette-success-softBorder)';
    } else if (
        lower.includes('open') ||
        lower.includes('sent') ||
        lower.includes('scheduled') ||
        lower.includes('new') ||
        lower.includes('in progress') ||
        lower.includes('proposal')
    ) {
        bg = 'var(--mui-palette-primary-soft)';
        color = 'var(--crm-text-blue-700)';
        border = 'var(--mui-palette-primary-softBorder)';
    } else if (lower.includes('pending') || lower.includes('negotiation') || lower.includes('warm')) {
        bg = 'var(--mui-palette-warning-soft)';
        color = 'var(--crm-amber-700)';
        border = 'var(--mui-palette-warning-softBorder)';
    } else if (lower.includes('rejected') || lower.includes('lost') || lower.includes('expired')) {
        bg = 'var(--mui-palette-error-soft)';
        color = 'var(--crm-red-700)';
        border = 'var(--mui-palette-error-softBorder)';
    }

    return (
        <Chip
            label={label}
            size="small"
            sx={{
                height: 20,
                fontSize: '0.68rem',
                fontWeight: 700,
                backgroundColor: bg,
                color,
                border: `1px solid ${border}`,
            }}
        />
    );
}

function getColumnsForModule(moduleKey: string): DataTableColumn<RelatedRow>[] {
    const primary = (row: RelatedRow, value: unknown, mono = false) => renderPrimaryCell(value, mono, relatedRecordHref(recordModuleOf(moduleKey), row));
    switch (moduleKey) {
        case 'activities':
            // Fallback only: the table uses the Activities list's own columns (useActivityColumns).
            return [
                { id: 'subject', label: 'Subject', minWidth: 200, sortable: true, render: (r) => primary(r, r.subject) },
                { id: 'followupType', label: 'Type', minWidth: 120, sortable: true, accessor: 'followupType' },
                { id: 'status', label: 'Status', minWidth: 120, sortable: true, render: (r) => renderStatusPill(r.status) },
                { id: 'startAt', label: 'Start', minWidth: 150, sortable: true, accessor: 'startAt' },
                { id: 'assignedTo', label: 'Assigned to', minWidth: 140, sortable: true, accessor: 'assignedTo' },
                { id: 'relatedTo', label: 'Related To', minWidth: 160, sortable: true, accessor: 'relatedTo' },
            ];

        // The record's change log (the History submodule until CRM-299; History is Email History now).
        case 'changes':
            return [
                { id: 'subject', label: 'Subject', minWidth: 210, sortable: true, render: (r) => primary(r, r.subject) },
                { id: 'status', label: 'Status', minWidth: 120, sortable: true, render: (r) => renderStatusPill(r.status) },
                { id: 'contact', label: 'Contact', minWidth: 150, sortable: true, accessor: 'contact' },
                { id: 'dateModified', label: 'Date Modified', minWidth: 140, sortable: true, accessor: 'dateModified' },
                { id: 'dateCreated', label: 'Date Created', minWidth: 140, sortable: true, accessor: 'dateCreated' },
                { id: 'dueDate', label: 'Due Date', minWidth: 130, sortable: true, accessor: 'dueDate' },
                { id: 'assignedTo', label: 'Assigned User', minWidth: 140, sortable: true, accessor: 'assignedTo' },
            ];

        case 'documents':
            return [
                { id: 'name', label: 'Name', minWidth: 190, sortable: true, render: (r) => primary(r, r.name) },
                { id: 'file', label: 'File', minWidth: 180, sortable: true, accessor: 'file' },
                { id: 'documentType', label: 'Document Type', minWidth: 140, sortable: true, accessor: 'documentType' },
                { id: 'category', label: 'Category', minWidth: 140, sortable: true, accessor: 'category' },
                { id: 'status', label: 'Status', minWidth: 120, sortable: true, render: (r) => renderStatusPill(r.status) },
                { id: 'publishDate', label: 'Publish Date', minWidth: 130, sortable: true, accessor: 'publishDate' },
            ];

        // CRM modules (leads, contacts, …) use their list page's columns; these are the quote / deal line-item extras.
        case 'products':
            return [
                // Line item fields, with the labels of the Line Items tab (Jira CRM-111).
                { id: 'quantity', label: LINE_ITEM_LABELS.quantity, minWidth: 100, align: 'right', sortable: true, render: (r) => String(r.quantity ?? '-') },
                {
                    id: 'taxableAmount',
                    label: LINE_ITEM_LABELS.taxableAmount,
                    minWidth: 140,
                    align: 'right',
                    sortable: true,
                    render: (r) => (r.taxableAmount !== undefined ? formatCurrency(r.taxableAmount) : formatCurrency(r.mrp)),
                },
                // Opportunity lines, and an organization's Closed Won opportunity lines (CRM-390 / CRM-394).
                { id: 'tallySerialNo', label: LINE_ITEM_LABELS.tallySerialNo, minWidth: 140, sortable: true, render: (r) => String(r.tallySerialNo || '-') },
            ];

        default:
            return [
                { id: 'subject', label: 'Subject', minWidth: 200, sortable: true, render: (r) => primary(r, r.subject || r.name) },
                { id: 'status', label: 'Status', minWidth: 120, sortable: true, render: (r) => renderStatusPill(r.status) },
                { id: 'assignedTo', label: 'Assigned User', minWidth: 140, sortable: true, accessor: 'assignedTo' },
            ];
    }
}

export function RelatedRecordsTableView({
    open,
    moduleId,
    moduleTitle,
    parentEntityTitle,
    leftOffset,
    rightOffset,
    isRightDrawerCollapsed = false,
    onClose,
    onBack,
    closeTooltip = 'Close',
    onRowClick,
    parentRecordId,
    entityData,
    entityType = 'organization',
}: RelatedRecordsTableViewProps) {
    const showNumber = useShowRecordNumber();
    const theme = useTheme();
    const isWide = useMediaQuery(theme.breakpoints.up('lg'));
    const [searchQuery, setSearchQuery] = useState('');
    const [sortField, setSortField] = useState<string>('');
    const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
    const [activeRowId, setActiveRowId] = useState<string | null>(null);

    const moduleKey = useMemo(() => normalizeRelatedModuleKey(moduleId), [moduleId]);
    // Member Organizations list organizations: their columns, links, drawer and tint.
    const recordModule = moduleKey === 'member_organizations' ? 'organizations' : moduleKey;
    const tintModule = moduleKeyFrom(recordModule);
    const permissions = usePermissions();
    const emailLoggingOn = useEmailLoggingOn();

    // A plain click on a record link opens it in the secondary drawer, like a row click.
    const openRecord = useCallback(
        (record: unknown) => {
            const row = record as RelatedRow;
            setActiveRowId(String(row.id ?? ''));
            onRowClick(row, recordModule);
        },
        [onRowClick, recordModule]
    );

    // CRM modules use their list page's own columns, so Modify Columns offers the same choices here as there.
    // Every hook runs (rules of hooks); only the ones that fetch data are limited to their own module.
    const [now] = useState(() => Date.now());
    const moduleColumns: Record<string, DataTableColumn<never>[]> = {
        leads: useLeadColumns(openRecord),
        // Rows carry Quote Created / Quote Sent from the server; the Product filter's options load only in a Filter dialog.
        opportunities: useOpportunityColumns(openRecord),
        quotations: useQuotationColumns(openRecord),
        organizations: useOrganizationColumns(openRecord),
        contacts: useContactColumns(openRecord),
        tickets: useTicketColumns(openRecord, now),
        contracts: useContractColumns(openRecord),
        products: useProductColumns(openRecord, catalogueProductId),
        activities: useActivityColumns(openRecord),
    };
    const listPageColumns = moduleColumns[recordModule] as DataTableColumn<RelatedRow>[] | undefined;

    const columns = useMemo(() => {
        const own = getColumnsForModule(moduleKey);
        if (listPageColumns) {
            // Products here are quote / deal line items: keep their quantity and amount next to the catalogue columns.
            // Tally Serial No: opportunity lines only (quotation lines have none).
            const lineItemKeys = ['quantity', 'taxableAmount', ...(entityType === 'quotation' ? [] : ['tallySerialNo'])];
            const lineItemColumns = moduleKey === 'products' ? own.filter((c) => lineItemKeys.includes(c.id)) : [];
            return [...listPageColumns, ...lineItemColumns];
        }
        return (
            own
                .filter((c) => isShownField(c.id, showNumber))
                // The first column identifies the record (its number or name link), so it can't be hidden.
                .map((c, i) => (i === 0 ? { ...c, locked: true } : c))
        );
    }, [moduleKey, showNumber, listPageColumns, entityType]);

    // Same field list as the module's main table: every built-in and custom form field (hidden until switched on in
    // Modify Columns, grouped by form tab), plus the scorecard colors when the admin enabled them.
    const formModule = useMemo(() => (isCrmModuleKey(recordModule) ? recordModule : undefined), [recordModule]);
    const withFieldColumns = useScorecardColumns<RelatedRow>(useFormFieldColumns<RelatedRow>(columns, formModule), formModule);
    // Field columns come labelled in capitals; this table's headers are title case.
    const allColumns = useMemo(
        () => (withFieldColumns ?? columns).map((c) => (c.label === c.label.toUpperCase() ? { ...c, label: titleCaseLabel(c.label) } : c)),
        [withFieldColumns, columns]
    );

    // Modify Columns: one saved choice per related module, shared by every parent record that lists it.
    const {
        orderedColumns,
        visibleColumnIds,
        activeColumns,
        pinnedColumnIds,
        toggleColumn,
        setColumnsVisible,
        togglePin,
        reorderColumns,
        reorderPinned,
        resetDefaults,
    } = useColumnVisibility<RelatedRow>(allColumns, `related_${moduleKey}`);
    const [columnAnchorEl, setColumnAnchorEl] = useState<HTMLElement | null>(null);

    // Contacts, opportunities, quotations, leads, organizations, member organizations, products / line items, tickets
    // and contracts are matched, searched, sorted and paged on the server (GET /api/related/:entityType/:id/:module,
    // CRM-153); only the record's own activities and changes are filled here.
    const serverModule = relatedServerModule(entityType, moduleKey);
    const recordId = relatedRecordId(entityData, parentRecordId);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(RELATED_FIRST_ROWS);
    const debouncedSearch = useDebouncedValue(searchQuery.trim(), 250);
    // No column picked: newest first, as the related summary's first rows (line items keep their own order).
    const serverSort =
        sortField !== ''
            ? { sortBy: sortField, sortOrder }
            : serverModule === 'products'
              ? {}
              : { sortBy: 'createdAt', sortOrder: 'desc' as const };
    const pageQuery = useRelatedPage<RelatedRow>(
        entityType,
        recordId,
        serverModule ?? 'contacts',
        { page: page + 1, limit: rowsPerPage, search: debouncedSearch || undefined, ...serverSort },
        { enabled: open && Boolean(serverModule) }
    );
    // The sidebar's cached summary (same request) shows the first page at once while the page itself loads.
    const summaryQuery = useRelatedRecords(entityType, recordId, { ...relatedSummaryOptions, enabled: open && Boolean(serverModule) });
    const summaryModule =
        serverModule && summaryQuery.data?.id === recordId && summaryQuery.data.entityType === entityType
            ? summaryQuery.data.modules[serverModule]
            : undefined;
    const isFirstView = page === 0 && rowsPerPage === RELATED_FIRST_ROWS && !debouncedSearch && sortField === '';
    const pageData = pageQuery.data && !pageQuery.isPlaceholderData ? pageQuery.data : undefined;
    const serverPage = pageData ?? (isFirstView && summaryModule ? { data: summaryModule.rows as RelatedRow[], total: summaryModule.count } : pageQuery.data);
    const serverRows = useMemo(() => (serverPage?.data ?? []).map((row) => relatedRowForModule(moduleKey, row)), [serverPage?.data, moduleKey]);
    const serverTotal = serverPage?.total ?? 0;
    // A write that removed the last rows of the last page: step back to the new last page.
    const lastPage = Math.max(0, Math.ceil(serverTotal / rowsPerPage) - 1);
    if (serverModule && pageData && page > lastPage) setPage(lastPage);

    const datasets = useRelatedDatasets(entityType, entityData, open && !serverModule, moduleKey);
    const localRecords = useMemo(
        () =>
            serverModule
                ? []
                : resolveRelatedRecordsForModule(moduleKey, parentEntityTitle, parentRecordId, entityData, entityType, datasets),
        [serverModule, moduleKey, parentEntityTitle, parentRecordId, entityData, entityType, datasets]
    );

    const filteredAndSortedRecords = useMemo(() => {
        if (serverModule) return serverRows;
        const q = searchQuery.trim().toLowerCase();
        let list = localRecords;
        if (q) {
            list = list.filter((row) =>
                Object.values(row).some((v) =>
                    String(v ?? '')
                        .toLowerCase()
                        .includes(q)
                )
            );
        }
        if (sortField) {
            list = [...list].sort((a, b) => {
                const valA = String(a[sortField] ?? '').toLowerCase();
                const valB = String(b[sortField] ?? '').toLowerCase();
                if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
                if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
                return 0;
            });
        }
        return list;
    }, [serverModule, serverRows, localRecords, searchQuery, sortField, sortOrder]);
    // Email History (CRM-299) is the record's emails, drawn by the Emails panel instead of a table.
    const emailHistory = moduleKey === 'history' ? EMAIL_HISTORY_OF[entityType] : undefined;
    const recordCount = serverModule ? serverTotal : emailHistory ? (datasets.emailCount ?? 0) : filteredAndSortedRecords.length;
    // Create Contact / Create Opportunity on an organization (CRM-303), for a role that may create one.
    const createOption = relatedCreateAction(entityType, moduleKey, recordId);
    const createAction = createOption && permissions.can(createOption.module, 'create') ? createOption : null;
    // First load only: later pages keep the previous rows on screen while the next one loads.
    const loading = Boolean(serverModule) && !serverPage && (pageQuery.isLoading || pageQuery.isFetching);

    if (!open) {
        return null;
    }

    const handleSort = (field: string) => {
        if (sortField === field) {
            setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
        setPage(0);
    };

    // A collapsed drawer slides fully off-screen, so the table keeps only the standard inset from the viewport edge.
    // Below `lg` there is no room beside the drawer: it floats over the table, which keeps the full width.
    const effectiveRightOffset = Math.max(FLOAT_INSET, isRightDrawerCollapsed || !isWide ? 0 : rightOffset);

    return (
        <Box
            component="section"
            sx={{
                // Floating glass panel below the navbar, keeping the same 12px gaps to the navbar, dock and drawer.
                ...glassSurfaceSx,
                position: 'fixed',
                top: FLOAT_INSET + NAVBAR_HEIGHT + FLOAT_INSET,
                bottom: FLOAT_INSET,
                left: Math.max(FLOAT_INSET, leftOffset),
                right: effectiveRightOffset,
                zIndex: 1290, // Tucks underneath both side panels
                borderRadius: GLASS_RADIUS,
                boxShadow: GLASS_SHADOW,
                display: 'flex',
                flexDirection: 'column',
                transition: 'left 0.22s cubic-bezier(0.2, 0, 0, 1), right 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                overflow: 'hidden',
            }}
        >
            {/* ── Theme-Aware Header Banner (42px) ───────────────────── */}
            <Box
                sx={{
                    height: 42,
                    minHeight: 42,
                    px: 2,
                    backgroundColor: 'color-mix(in srgb, var(--mui-palette-background-subtle) 70%, transparent)',
                    color: 'var(--crm-slate-900)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1.5,
                    flexShrink: 0,
                    borderBottom: '1px solid var(--mui-palette-border-main)',
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                    {onBack && (
                        <Tooltip title="Back to record details">
                            <IconButton
                                size="small"
                                onClick={onBack}
                                aria-label="Back to record details"
                                sx={{
                                    width: 28,
                                    height: 28,
                                    flexShrink: 0,
                                    border: '1px solid var(--mui-palette-border-main)',
                                    borderRadius: '6px',
                                    color: 'var(--mui-palette-text-secondary)',
                                    backgroundColor: 'var(--mui-palette-background-paper)',
                                    transition: 'all 0.15s ease',
                                    '&:hover': {
                                        borderColor: 'var(--crm-blue-300)',
                                        backgroundColor: 'var(--mui-palette-primary-soft)',
                                        color: 'var(--crm-text-blue-700)',
                                    },
                                }}
                            >
                                <ArrowBackIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                        </Tooltip>
                    )}
                    <Box sx={{ display: 'flex', alignItems: 'center', color: 'var(--crm-text-blue-600)' }}>
                        {getModuleIcon(moduleKey)}
                    </Box>
                    <Typography
                        noWrap
                        sx={{
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            letterSpacing: '0.06em',
                            textTransform: 'uppercase',
                            color: 'var(--crm-slate-900)',
                        }}
                    >
                        {moduleTitle}
                    </Typography>
                    <Chip
                        label={recordCount}
                        size="small"
                        sx={{
                            height: 19,
                            minWidth: 24,
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            backgroundColor: 'var(--mui-palette-primary-soft)',
                            color: 'var(--crm-text-blue-700)',
                            border: '1px solid var(--mui-palette-primary-softBorder)',
                            borderRadius: '6px',
                            '& .MuiChip-label': { px: 0.75 },
                        }}
                    />
                    {parentEntityTitle && (
                        <Typography
                            noWrap
                            sx={{
                                fontSize: '0.72rem',
                                fontWeight: 500,
                                color: 'var(--mui-palette-text-secondary)',
                                ml: 0.5,
                                display: { xs: 'none', lg: 'inline' },
                            }}
                        >
                            • {parentEntityTitle}
                        </Typography>
                    )}
                </Box>

                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    {createAction && (
                        <Tooltip title={`${createAction.label} for ${parentEntityTitle || 'this organization'}`}>
                            <Button
                                component={Link}
                                href={createAction.href}
                                variant="contained"
                                size="small"
                                aria-label={createAction.label}
                                startIcon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                                sx={{
                                    height: 26,
                                    // Phones: the header has room for the plus only; the label shows from `sm` up.
                                    minWidth: { xs: 26, sm: 64 },
                                    px: { xs: 0, sm: 1.2 },
                                    flexShrink: 0,
                                    borderRadius: '6px',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    textTransform: 'none',
                                    whiteSpace: 'nowrap',
                                    boxShadow: 'none',
                                    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
                                    '&:hover': {
                                        boxShadow: 'none',
                                        background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)',
                                    },
                                    '& .MuiButton-startIcon': { ml: { xs: 0, sm: -0.25 }, mr: { xs: 0, sm: 0.5 } },
                                }}
                            >
                                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                                    {createAction.label}
                                </Box>
                            </Button>
                        </Tooltip>
                    )}
                    {!emailHistory && (
                        <>
                            <Box
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    backgroundColor: 'var(--mui-palette-background-paper)',
                                    border: '1px solid var(--mui-palette-border-main)',
                                    borderRadius: '6px',
                                    px: 1,
                                    height: 26,
                                    width: { xs: 130, md: 190 },
                                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                                    '&:focus-within': {
                                        borderColor: 'var(--mui-palette-primary-main)',
                                        boxShadow: '0 0 0 2px rgb(var(--crm-accent-rgb) / 0.18)',
                                    },
                                }}
                            >
                                <SearchIcon sx={{ fontSize: 14, color: 'var(--mui-palette-text-muted)', mr: 0.6 }} />
                                <InputBase
                                    value={searchQuery}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        setPage(0);
                                    }}
                                    placeholder={`Filter ${moduleTitle.toLowerCase()}...`}
                                    sx={{
                                        fontSize: '0.73rem',
                                        color: 'var(--mui-palette-text-primary)',
                                        width: '100%',
                                        '& input::placeholder': {
                                            color: 'var(--mui-palette-text-muted)',
                                            opacity: 1,
                                        },
                                    }}
                                />
                            </Box>

                            <Tooltip title="Modify Columns">
                                <IconButton
                                    size="small"
                                    aria-label="Modify Columns"
                                    onClick={(e) => setColumnAnchorEl(e.currentTarget)}
                                    sx={{
                                        width: 26,
                                        height: 26,
                                        flexShrink: 0,
                                        border: '1px solid var(--mui-palette-border-main)',
                                        borderRadius: '6px',
                                        color: 'var(--mui-palette-text-secondary)',
                                        backgroundColor: 'var(--mui-palette-background-paper)',
                                        transition: 'all 0.15s ease',
                                        '&:hover': {
                                            borderColor: 'var(--crm-blue-300)',
                                            backgroundColor: 'var(--mui-palette-primary-soft)',
                                            color: 'var(--crm-text-blue-700)',
                                        },
                                    }}
                                >
                                    <ViewColumnIcon sx={{ fontSize: 15 }} />
                                </IconButton>
                            </Tooltip>
                            <ColumnVisibilityPopover<RelatedRow>
                                columns={orderedColumns}
                                visibleColumnIds={visibleColumnIds}
                                onToggleColumn={toggleColumn}
                                onSetColumnsVisible={setColumnsVisible}
                                onResetDefaults={resetDefaults}
                                pinnedColumnIds={pinnedColumnIds}
                                onTogglePin={togglePin}
                                maxPinned={MAX_PINNED_COLUMNS}
                                onReorderColumns={reorderColumns}
                                onReorderPinned={reorderPinned}
                                anchorEl={columnAnchorEl}
                                onClose={() => setColumnAnchorEl(null)}
                                tableId={`related_${moduleKey}`}
                            />
                        </>
                    )}

                    {onClose && (
                        <Tooltip title={closeTooltip}>
                            <IconButton
                                size="small"
                                onClick={onClose}
                                aria-label="Close related view"
                                sx={{
                                    color: 'var(--mui-palette-text-secondary)',
                                    p: 0.6,
                                    borderRadius: '6px',
                                    flexShrink: 0,
                                    '&:hover': {
                                        backgroundColor: 'var(--mui-palette-error-soft)',
                                        color: 'var(--mui-palette-error-main)',
                                    },
                                }}
                            >
                                <CloseIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </Box>

            {emailHistory ? (
                // ── Email History: sent from the CRM, and logged from mailboxes while email logging is on ──
                <Box sx={{ flex: 1, overflow: 'auto', backgroundColor: 'var(--mui-palette-background-paper)', p: { xs: 1.5, sm: 2 } }}>
                    <Box sx={{ width: '100%', maxWidth: 920, mx: 'auto', minWidth: 0 }}>
                        <RecordEmailsTab
                            sent={{ module: emailHistory.sent, id: recordId }}
                            logged={emailHistory.logged && emailLoggingOn ? { module: emailHistory.logged, id: recordId } : undefined}
                        />
                    </Box>
                </Box>
            ) : (
                /* ── Scrollable Universal DataTable Body ──────────────────────── */
                <Box
                    sx={{
                        flex: 1,
                        overflow: 'auto',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        display: 'flex',
                        flexDirection: 'column',
                        // Module tint on the table header and rows (read by DataTable).
                        ...(tintModule && moduleTableTintVars(tintModule)),
                    }}
                >
                    <DataTable<RelatedRow>
                        data={filteredAndSortedRecords}
                        columns={activeColumns}
                        selectable={false}
                        sortField={sortField}
                        sortOrder={sortOrder}
                        onSort={handleSort}
                        activeRowId={activeRowId}
                        getRowHref={(row) => relatedRecordHref(recordModule, row)}
                        onRowClick={(row) => {
                            setActiveRowId(String(row.id ?? ''));
                            onRowClick(row, recordModule);
                        }}
                        emptyTitle={`No ${moduleTitle.toLowerCase()} records found`}
                        emptyDescription={`No linked ${moduleTitle.toLowerCase()} records matched for ${parentEntityTitle || 'this record'}.`}
                        minHeight={240}
                        loading={loading}
                    />
                </Box>
            )}
            {serverModule && (
                <Box sx={{ flexShrink: 0 }}>
                    <DataTablePagination
                        page={Math.min(page, lastPage)}
                        rowsPerPage={rowsPerPage}
                        totalCount={serverTotal}
                        onPageChange={setPage}
                        onRowsPerPageChange={(size) => {
                            setRowsPerPage(size);
                            setPage(0);
                        }}
                        pageSizeOptions={[RELATED_FIRST_ROWS, 50, 100]}
                        entityLabel={moduleTitle}
                        hideWhenEmpty
                    />
                </Box>
            )}
        </Box>
    );
}
