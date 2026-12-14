'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, InputAdornment, Skeleton, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TableSortLabel, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';

import { RecordLink } from '@/components/common/RecordLink';
import { AppToast } from '@/components/common/AppToast';
import { EmptyState, PillTabs, errorMessage, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useSubOpportunityList } from '@/hooks/queries/useSubOpportunities';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { subOpportunityService } from '@/services/subOpportunity.service';
import type { PaginationParams } from '@/types/api.types';
import { downloadCsv, type CsvColumn } from '@/utils/csvExport';
import { SUB_OPPORTUNITY_STATUSES, type SubOpportunityListRow, type SubOpportunityStatus } from '@/types/subOpportunity.types';
import { fmtDayOrRaw, fmtInstantDay } from '@/utils/formats';
import { money, SubOpportunityStatusChip } from './subOpportunityUi';
import { SubOpportunityDetailDrawer } from './SubOpportunityDetailDrawer';

type StatusTab = 'all' | SubOpportunityStatus;
type SortField = 'subOpportunityCode' | 'status' | 'invoiceNo' | 'invoiceDate' | 'grandTotal' | 'createdAt';

const headCellSx = {
    fontSize: '0.7rem',
    fontWeight: 700,
    color: 'var(--mui-palette-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    whiteSpace: 'nowrap',
} as const;
const cellSx = { fontSize: '0.84rem', color: 'var(--mui-palette-text-primary)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } as const;
const linkSx = { color: 'var(--crm-text-blue-700)', fontWeight: 700 } as const;

/** Columns of the CSV export: what the table shows, amounts as plain numbers. */
const CSV_COLUMNS: CsvColumn<SubOpportunityListRow>[] = [
    { header: 'Sub-opportunity No.', value: (r) => r.subOpportunityCode },
    { header: 'Opportunity No.', value: (r) => r.opportunityCode },
    { header: 'Opportunity Name', value: (r) => r.opportunityName },
    { header: 'Organization Name', value: (r) => r.organizationName },
    { header: 'Status', value: (r) => r.status },
    { header: 'Invoice No', value: (r) => r.invoiceNo },
    { header: 'Invoice Date', value: (r) => r.invoiceDate },
    { header: 'Total Taxable Amount', value: (r) => r.subtotal },
    { header: 'Lump Sum Discount', value: (r) => r.lumpSumDiscount },
    { header: 'Actual (Before Tax)', value: (r) => r.actualBeforeTax },
    { header: 'GST', value: (r) => r.totalTax },
    { header: 'Grand Total', value: (r) => r.grandTotal },
    { header: 'Assigned To', value: (r) => r.assignedTo },
    { header: 'Cancellation Reason', value: (r) => r.cancellationReason },
    { header: 'Created By', value: (r) => r.createdBy },
    { header: 'Created At', value: (r) => r.createdAt },
];

/** The API's largest page; an export reads at most this many pages. */
const EXPORT_PAGE_SIZE = 100;
const EXPORT_MAX_PAGES = 100;

/** Every row matching the list's search and Status, page by page. */
async function allRows(params: PaginationParams): Promise<SubOpportunityListRow[]> {
    const rows: SubOpportunityListRow[] = [];
    for (let page = 1; page <= EXPORT_MAX_PAGES; page++) {
        const res = await subOpportunityService.list({ ...params, page, limit: EXPORT_PAGE_SIZE });
        rows.push(...res.data);
        if (res.data.length < EXPORT_PAGE_SIZE || rows.length >= res.total) break;
    }
    return rows;
}

/**
 * The Sub-opportunities list (CRM-473), under Opportunities in the menu: every invoice raised against part of an
 * opportunity the user can see (never in the Opportunities list itself), by Status, searchable by its number, Invoice
 * No, or the opportunity's number, name and organization.
 */
export function SubOpportunitiesListView() {
    const router = useRouter();
    const [status, setStatus] = useState<StatusTab>('all');
    // The row whose drawer is open (kept while it closes, so it slides out with its content).
    const [drawer, setDrawer] = useState<{ row: SubOpportunityListRow; open: boolean } | null>(null);
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search.trim(), 300);
    const [page, setPage] = useState(0);
    const [limit, setLimit] = useState(25);
    const [sort, setSort] = useState<{ field: SortField; order: 'asc' | 'desc' }>({ field: 'createdAt', order: 'desc' });

    const filters: PaginationParams = {
        sortBy: sort.field,
        sortOrder: sort.order,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(status !== 'all' ? { status } : {}),
    };
    const list = useSubOpportunityList({ ...filters, page: page + 1, limit });
    const rows = list.data?.data ?? [];
    const [exporting, setExporting] = useState(false);
    const [exportError, setExportError] = useState('');
    const exportCsv = async () => {
        setExporting(true);
        try {
            downloadCsv(`sub-opportunities-${new Date().toISOString().slice(0, 10)}`, await allRows(filters), CSV_COLUMNS);
        } catch (err) {
            setExportError(errorMessage(err, 'The export could not be made.'));
        } finally {
            setExporting(false);
        }
    };

    const sortHead = (field: SortField, label: string, align?: 'right') => (
        <TableCell align={align} sx={headCellSx} sortDirection={sort.field === field ? sort.order : false}>
            <TableSortLabel
                active={sort.field === field}
                direction={sort.field === field ? sort.order : 'asc'}
                onClick={() => {
                    setPage(0);
                    setSort((prev) => ({ field, order: prev.field === field && prev.order === 'asc' ? 'desc' : 'asc' }));
                }}
            >
                {label}
            </TableSortLabel>
        </TableCell>
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ minWidth: 0 }}>
                <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    Sub-opportunities
                </Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                    Invoices raised for part of an opportunity. Make one from an opportunity at PO, Advance Received or Closed Won.
                </Typography>
            </Box>

            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                <PillTabs<StatusTab>
                    items={[{ key: 'all', label: 'All' }, ...SUB_OPPORTUNITY_STATUSES.map((key) => ({ key, label: key }))]}
                    value={status}
                    onChange={(next) => {
                        setStatus(next);
                        setPage(0);
                    }}
                />
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', width: { xs: '100%', sm: 'auto' } }}>
                    <TextField
                        size="small"
                        placeholder="Search number, invoice, opportunity, organization"
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setPage(0);
                        }}
                        sx={{ width: { xs: '100%', sm: 340 }, backgroundColor: 'var(--mui-palette-background-paper)' }}
                        slotProps={{
                            input: {
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <SearchIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                    <Button
                        variant="outlined"
                        startIcon={<FileDownloadOutlinedIcon sx={{ fontSize: 18 }} />}
                        disabled={exporting || rows.length === 0}
                        onClick={() => void exportCsv()}
                        sx={{ ...secondaryButtonSx, minHeight: 40 }}
                    >
                        {exporting ? 'Exporting…' : 'Export CSV'}
                    </Button>
                </Box>
            </Box>
            <AppToast open={Boolean(exportError)} message={exportError} severity="error" onClose={() => setExportError('')} />
            <SubOpportunityDetailDrawer subOpportunity={drawer?.row ?? null} open={Boolean(drawer?.open)} onClose={() => setDrawer((d) => (d ? { ...d, open: false } : null))} />

            <Box sx={{ ...surfaceSx, p: 0, overflow: 'hidden', minWidth: 0 }}>
                {list.isLoading ? (
                    <Box sx={{ p: 2 }}>
                        <Skeleton variant="rounded" height={200} />
                    </Box>
                ) : list.isError ? (
                    <Box sx={{ p: 2 }}>
                        <Alert severity="error">{errorMessage(list.error, 'Could not load the sub-opportunities.')}</Alert>
                    </Box>
                ) : rows.length === 0 ? (
                    <EmptyState
                        icon={<ReceiptLongOutlinedIcon sx={{ fontSize: 36 }} />}
                        title={debouncedSearch || status !== 'all' ? 'No sub-opportunities match' : 'No sub-opportunities yet'}
                        description="Open an opportunity at PO, Advance Received or Closed Won and use Create Sub-opportunity to bill part of it."
                    />
                ) : (
                    <>
                        <Box sx={{ overflowX: 'auto' }}>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        {sortHead('subOpportunityCode', 'Sub-opportunity')}
                                        <TableCell sx={headCellSx}>Opportunity</TableCell>
                                        <TableCell sx={headCellSx}>Organization</TableCell>
                                        {sortHead('status', 'Status')}
                                        {sortHead('invoiceNo', 'Invoice No')}
                                        {sortHead('invoiceDate', 'Invoice Date')}
                                        {sortHead('grandTotal', 'Grand Total', 'right')}
                                        <TableCell sx={headCellSx}>Owner</TableCell>
                                        {sortHead('createdAt', 'Created')}
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {rows.map((row) => (
                                        <TableRow key={row.id} hover onClick={() => setDrawer({ row, open: true })} sx={{ cursor: 'pointer' }}>
                                            <TableCell sx={cellSx}>
                                                <RecordLink href={ROUTES.SUB_OPPORTUNITY_DETAIL(row.id)} onOpen={() => setDrawer({ row, open: true })} sx={linkSx}>
                                                    {row.subOpportunityCode}
                                                </RecordLink>
                                            </TableCell>
                                            <TableCell sx={cellSx}>
                                                <RecordLink href={ROUTES.OPPORTUNITY_DETAIL(row.opportunityId)} onOpen={() => router.push(ROUTES.OPPORTUNITY_DETAIL(row.opportunityId))} sx={linkSx}>
                                                    {row.opportunityCode}
                                                </RecordLink>
                                                {row.opportunityName && (
                                                    <Typography component="span" sx={{ display: 'block', fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                                                        {row.opportunityName}
                                                    </Typography>
                                                )}
                                            </TableCell>
                                            <TableCell sx={cellSx}>
                                                {row.organizationId ? (
                                                    <RecordLink href={ROUTES.ORGANIZATION_DETAIL(row.organizationId)} onOpen={() => router.push(ROUTES.ORGANIZATION_DETAIL(row.organizationId))} sx={linkSx}>
                                                        {row.organizationName}
                                                    </RecordLink>
                                                ) : (
                                                    row.organizationName || '—'
                                                )}
                                            </TableCell>
                                            <TableCell sx={cellSx}>
                                                <SubOpportunityStatusChip status={row.status} />
                                            </TableCell>
                                            <TableCell sx={cellSx}>{row.invoiceNo || '—'}</TableCell>
                                            <TableCell sx={cellSx}>{row.invoiceDate ? fmtDayOrRaw(row.invoiceDate) : '—'}</TableCell>
                                            <TableCell align="right" sx={{ ...cellSx, fontWeight: 700 }}>{money(row.grandTotal)}</TableCell>
                                            <TableCell sx={cellSx}>{row.assignedTo || '—'}</TableCell>
                                            <TableCell sx={cellSx}>{fmtInstantDay(row.createdAt)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </Box>
                        <TablePagination
                            component="div"
                            count={list.data?.total ?? 0}
                            page={page}
                            onPageChange={(_, next) => setPage(next)}
                            rowsPerPage={limit}
                            onRowsPerPageChange={(e) => {
                                setLimit(Number(e.target.value));
                                setPage(0);
                            }}
                            rowsPerPageOptions={[25, 50, 100]}
                            sx={{ borderTop: '1px solid var(--mui-palette-border-main)' }}
                        />
                    </>
                )}
            </Box>
        </Box>
    );
}
