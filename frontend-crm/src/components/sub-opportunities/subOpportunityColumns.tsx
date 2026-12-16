'use client';

import React, { useMemo } from 'react';
import { Box, Typography } from '@mui/material';
import ApartmentIcon from '@mui/icons-material/Apartment';
import { RecordLink } from '@/components/common/RecordLink';
import { documentNumberColumn, type DataTableColumn } from '@/components/common/DataTable';
import { ROUTES } from '@/config/constants';
import type { SubOpportunityListRow } from '@/types/subOpportunity.types';
import { formatDateTime } from '@/utils/date';
import { fmtDayOrRaw, fmtMoney } from '@/utils/formats';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDate, exportDateTime, exportMoney, exportUser } from '@/utils/exportCells';
import { SubOpportunityStatusChip } from './subOpportunityUi';

/** The same cell styles as the Opportunities list (opportunityColumns), so both tables read alike. */
const plainCellSx = { fontSize: '0.78rem', color: 'var(--crm-slate-700)' } as const;
const linkCellSx = { fontSize: '0.8rem', fontWeight: 600 } as const;

/**
 * The Sub-opportunities table's columns (CRM-560), styled like the Opportunities list's: the number as the shared
 * document-number column, plain 0.78rem cells, the organization with its icon, the Grand Total as the list's amount
 * column. `openRecord` runs on a plain click of the number (the drawer).
 */
export function useSubOpportunityColumns(openRecord: (row: SubOpportunityListRow) => void): DataTableColumn<SubOpportunityListRow>[] {
    return useMemo(
        () => [
            documentNumberColumn<SubOpportunityListRow>({
                id: 'subOpportunityCode',
                label: 'SUB-OPP NUMBER',
                locked: true,
                getNumber: (r) => r.subOpportunityCode,
                getHref: (r) => ROUTES.SUB_OPPORTUNITY_DETAIL(r.id),
                onOpen: (r) => openRecord(r),
            }),
            {
                id: 'opportunityCode',
                label: 'OPPORTUNITY',
                minWidth: 170,
                render: (r) => (
                    <Box sx={{ minWidth: 0 }}>
                        <RecordLink href={ROUTES.OPPORTUNITY_DETAIL(r.opportunityId)} sx={{ ...linkCellSx, whiteSpace: 'nowrap' }}>
                            {r.opportunityCode}
                        </RecordLink>
                        {r.opportunityName && (
                            <Typography noWrap sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 240 }}>
                                {r.opportunityName}
                            </Typography>
                        )}
                    </Box>
                ),
            },
            {
                id: 'organizationName',
                label: 'ORGANIZATION NAME',
                minWidth: 180,
                render: (r) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
                        <ApartmentIcon sx={{ fontSize: 15, color: 'var(--mui-palette-text-secondary)', flexShrink: 0 }} />
                        {r.organizationId && r.organizationName ? (
                            <RecordLink href={ROUTES.ORGANIZATION_DETAIL(r.organizationId)} sx={linkCellSx}>
                                {r.organizationName}
                            </RecordLink>
                        ) : (
                            <Typography sx={{ ...linkCellSx, color: 'var(--mui-palette-text-primary)' }}>{r.organizationName || '-'}</Typography>
                        )}
                    </Box>
                ),
            },
            {
                id: 'status',
                label: 'STATUS',
                sortable: true,
                minWidth: 120,
                render: (r) => <SubOpportunityStatusChip status={r.status} />,
            },
            {
                id: 'invoiceNo',
                label: 'INVOICE NO',
                sortable: true,
                minWidth: 140,
                render: (r) => <Typography sx={plainCellSx}>{r.invoiceNo || '-'}</Typography>,
            },
            {
                id: 'invoiceDate',
                label: 'INVOICE DATE',
                sortable: true,
                minWidth: 130,
                render: (r) => <Typography sx={plainCellSx}>{fmtDayOrRaw(r.invoiceDate) || '-'}</Typography>,
            },
            {
                id: 'grandTotal',
                label: 'GRAND TOTAL',
                sortable: true,
                align: 'right',
                minWidth: 140,
                render: (r) => (
                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{fmtMoney(r.grandTotal ?? 0, { maxDecimals: 0 })}</Typography>
                ),
            },
            {
                id: 'assignedTo',
                label: 'USER',
                minWidth: 120,
                render: (r) => <Typography sx={plainCellSx}>{r.assignedTo || '-'}</Typography>,
            },
            {
                id: 'createdAt',
                label: 'DATE CREATED',
                sortable: true,
                minWidth: 170,
                render: (r) => <Typography sx={plainCellSx}>{formatDateTime(r.createdAt) || '-'}</Typography>,
            },
        ],
        [openRecord]
    );
}

/** Columns of the CSV export: the table's columns in order, then the other totals, in the fixed export formats. */
export const SUB_OPPORTUNITY_CSV_COLUMNS: CsvColumn<SubOpportunityListRow>[] = [
    { header: 'Sub-opportunity No.', value: (r) => r.subOpportunityCode },
    { header: 'Opportunity No.', value: (r) => r.opportunityCode },
    { header: 'Opportunity Name', value: (r) => r.opportunityName },
    { header: 'Organization Name', value: (r) => r.organizationName },
    { header: 'Status', value: (r) => r.status },
    { header: 'Invoice No', value: (r) => r.invoiceNo },
    { header: 'Invoice Date', value: (r) => exportDate(r.invoiceDate) },
    { header: 'Grand Total', value: (r) => exportMoney(r.grandTotal) },
    { header: 'Assigned To', value: (r) => exportUser(r.assignedTo) },
    { header: 'Date Created', value: (r) => exportDateTime(r.createdAt) },
    { header: 'Created By', value: (r) => exportUser(r.createdBy) },
    { header: 'Total Taxable Amount', value: (r) => exportMoney(r.subtotal) },
    { header: 'Lump Sum Discount', value: (r) => exportMoney(r.lumpSumDiscount) },
    { header: 'Actual (Before Tax)', value: (r) => exportMoney(r.actualBeforeTax) },
    { header: 'GST', value: (r) => exportMoney(r.totalTax) },
    { header: 'Cancellation Reason', value: (r) => r.cancellationReason },
];
