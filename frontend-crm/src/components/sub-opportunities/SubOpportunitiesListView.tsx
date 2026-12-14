'use client';

import React, { useState } from 'react';
import { Alert, Box, InputAdornment, Skeleton, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TableSortLabel, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

import { RecordLink } from '@/components/common/RecordLink';
import { EmptyState, PillTabs, errorMessage, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useSubOpportunityList } from '@/hooks/queries/useSubOpportunities';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { SUB_OPPORTUNITY_STATUSES, type SubOpportunityStatus } from '@/types/subOpportunity.types';
import { fmtDayOrRaw, fmtInstantDay } from '@/utils/formats';
import { money, SubOpportunityStatusChip } from './subOpportunityUi';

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

/**
 * The Sub-opportunities list (CRM-473), under Opportunities in the menu: every invoice raised against part of an
 * opportunity the user can see (never in the Opportunities list itself), by Status, searchable by its number, Invoice
 * No, or the opportunity's number, name and organization.
 */
export function SubOpportunitiesListView() {
    const [status, setStatus] = useState<StatusTab>('all');
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search.trim(), 300);
    const [page, setPage] = useState(0);
    const [limit, setLimit] = useState(25);
    const [sort, setSort] = useState<{ field: SortField; order: 'asc' | 'desc' }>({ field: 'createdAt', order: 'desc' });

    const list = useSubOpportunityList({
        page: page + 1,
        limit,
        sortBy: sort.field,
        sortOrder: sort.order,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(status !== 'all' ? { status } : {}),
    });
    const rows = list.data?.data ?? [];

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
            </Box>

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
                                        <TableRow key={row.id} hover>
                                            <TableCell sx={cellSx}>
                                                <RecordLink href={ROUTES.SUB_OPPORTUNITY_DETAIL(row.id)} sx={linkSx}>
                                                    {row.subOpportunityCode}
                                                </RecordLink>
                                            </TableCell>
                                            <TableCell sx={cellSx}>
                                                <RecordLink href={ROUTES.OPPORTUNITY_DETAIL(row.opportunityId)} sx={linkSx}>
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
                                                    <RecordLink href={ROUTES.ORGANIZATION_DETAIL(row.organizationId)} sx={linkSx}>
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
