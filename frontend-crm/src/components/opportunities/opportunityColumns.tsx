'use client';

import React, { useMemo } from 'react';
import { Box, Chip, Typography } from '@mui/material';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import ApartmentIcon from '@mui/icons-material/Apartment';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import { RecordLink } from '../common/RecordLink';
import { documentNumberColumn, type DataTableColumn } from '../common/DataTable';
import { ROUTES } from '@/config/constants';
import type { Opportunity, OpportunityLineItem } from '@/types/opportunity.types';
import { opportunityAmountBeforeTax } from './master/stageScorecard';
import { recordLookupService } from '@/services/recordLookup.service';
import type { ColumnFilterSpec } from '../common/TableFilter/types';
import { OPPORTUNITY_PRODUCTS_FILTER_KEY } from '@/utils/productUsage';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { formatDateTime } from '@/utils/date';
import { fmtDayOrRaw, fmtMoney, fmtTimeOrRaw } from '@/utils/formats';
import { ClampedText } from '@/components/common/ClampedText';

/** ₹ without decimals, in the company number grouping. */
const formatCurrency = (val: number) => fmtMoney(val, { maxDecimals: 0 });

const plainCellSx = { fontSize: '0.78rem', color: 'var(--crm-slate-700)' } as const;

/** Yes / No cell for derived flags (Quote Created, Quote Sent). */
function YesNo({ value }: { value: boolean }) {
    return (
        <Typography sx={{ fontSize: '0.76rem', fontWeight: 600, color: value ? 'var(--crm-emerald-700)' : 'var(--mui-palette-text-muted)' }}>
            {value ? 'Yes' : 'No'}
        </Typography>
    );
}

/**
 * The Product filter's options, asked of the server as the user types (`GET /api/lookups/products`, every live
 * product whatever its status, by name) and named by id for chips, so no list downloads the catalogue (CRM-153).
 * Values are product ids, as the server's `products` filter and a product's usage-count links expect.
 */
const productFilterOptions: Pick<ColumnFilterSpec, 'searchOptions' | 'resolveOptions'> = {
    searchOptions: async (search, signal) =>
        (await recordLookupService.products({ search, limit: 50, anyStatus: true, match: 'name' }, signal)).map((p) => ({ value: p.id, label: p.productName })),
    resolveOptions: async (ids, signal) => (await recordLookupService.products({ ids }, signal)).map((p) => ({ value: p.id, label: p.productName })),
};

/**
 * Quote Created of a deal: at least one quotation the user may see is linked to it. Every opportunity row source
 * carries the server's flag (the list's `/query` and `/rows`, global search's records, the Related tab), so nothing
 * loads the quotations in the browser (CRM-153).
 */
export function opportunityQuoteCreated(o: Opportunity): boolean {
    return o.quoteCreated ?? false;
}

/** Quote Sent of a deal: a linked quotation the user may see has moved past Draft (the server's flag on the row). */
export function opportunityQuoteSent(o: Opportunity): boolean {
    return o.quoteSent ?? false;
}

/** Each line's product: from the full lines, else from a lean list row's `lineItemProducts` (CRM-159). */
export function opportunityLineProducts(o: Opportunity): Pick<OpportunityLineItem, 'productId' | 'productName'>[] {
    return o.lineItems ?? o.lineItemProducts ?? [];
}

/** The catalogue product names on the deal's line items, without repeats (the Products column). */
export function opportunityProductNames(o: Opportunity): string[] {
    return [...new Set(opportunityLineProducts(o).map((li) => li.productName).filter(Boolean))];
}

/**
 * The Opportunity table's columns (built-in ones; form-field columns are added by the table). Shared by the
 * module's list page and the related-records table in other records' drawers, so both offer the same columns.
 * `openRecord` runs on a plain click of the record link.
 */
export function useOpportunityColumns(openRecord: (record: Opportunity) => void): DataTableColumn<Opportunity>[] {
    const showNumber = useShowRecordNumber();
    const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
    return useMemo(
        () => [
            {
                id: 'assignedTo',
                label: 'USER',
                sortable: true,
                minWidth: 120,
                render: (o) => <Typography sx={plainCellSx}>{o.assignedTo || '-'}</Typography>,
            },
            {
                // Derived: the deal has at least one quotation linked to it.
                id: 'quoteCreated',
                label: 'QUOTE CREATED',
                sortable: false,
                filter: { kind: 'boolean', getValue: (o) => opportunityQuoteCreated(o) },
                minWidth: 120,
                render: (o) => <YesNo value={opportunityQuoteCreated(o)} />,
            },
            ...(showNumber('opportunity')
                ? [
                      documentNumberColumn<Opportunity>({
                          id: 'opportunityCode',
                          label: 'OPP NUMBER',
                          getNumber: (o) => o.opportunityCode,
                          getHref: (o) => ROUTES.OPPORTUNITY_DETAIL(o.id),
                          onOpen: (o) => openRecord(o),
                      }),
                  ]
                : []),
            {
                id: 'opportunityName',
                locked: true,
                label: 'OPPORTUNITY TITLE',
                sortable: true,
                minWidth: 180,
                render: (o) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <TrendingUpOutlinedIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)', flexShrink: 0 }} />
                        <RecordLink
                            href={ROUTES.OPPORTUNITY_DETAIL(o.id)}
                            onOpen={() => openRecord(o)}
                            sx={{
                                fontWeight: 700,
                                color: 'var(--crm-text-blue-700)',
                                fontSize: '0.82rem',
                                cursor: 'pointer',
                                '&:hover': { textDecoration: 'underline' },
                            }}
                        >
                            {o.opportunityName || o.organizationName || (showNumber('opportunity') ? o.opportunityCode : '')}
                        </RecordLink>
                    </Box>
                ),
            },
            {
                id: 'organizationName',
                label: 'ORGANIZATION NAME',
                sortable: true,
                minWidth: 180,
                render: (o) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
                        <ApartmentIcon sx={{ fontSize: 15, color: 'var(--mui-palette-text-secondary)', flexShrink: 0 }} />
                        {o.organizationId && o.organizationName ? (
                            <RecordLink href={ROUTES.ORGANIZATION_DETAIL(o.organizationId)} sx={{ fontSize: '0.8rem', fontWeight: 600 }}>
                                {o.organizationName}
                            </RecordLink>
                        ) : (
                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-primary)', fontWeight: 600 }}>
                                {o.organizationName || '-'}
                            </Typography>
                        )}
                    </Box>
                ),
            },
            {
                id: 'productCategory',
                label: 'PRODUCT CATEGORY',
                sortable: false,
                minWidth: 170,
                render: (o) => (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                        {o.productCategory && o.productCategory.length > 0 ? (
                            o.productCategory.map((cat, idx) => (
                                <Chip
                                    key={idx}
                                    label={cat}
                                    size="small"
                                    sx={{
                                        height: 20,
                                        fontSize: '0.66rem',
                                        fontWeight: 600,
                                        backgroundColor: 'var(--mui-palette-primary-soft)',
                                        color: 'var(--crm-text-blue-700)',
                                        border: '1px solid var(--mui-palette-primary-softBorder)',
                                    }}
                                />
                            ))
                        ) : (
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)' }}>-</Typography>
                        )}
                    </Box>
                ),
            },
            {
                // The catalogue products on the deal's line items (filtered by product id).
                id: OPPORTUNITY_PRODUCTS_FILTER_KEY,
                label: 'PRODUCTS',
                sortable: false,
                defaultHidden: true,
                minWidth: 200,
                filter: { kind: 'options', label: 'Product', ...productFilterOptions, getValue: (o) => opportunityLineProducts(o).map((li) => li.productId).filter(Boolean) },
                render: (o) => {
                    const names = opportunityProductNames(o);
                    return <Typography sx={plainCellSx}>{names.length ? names.join(', ') : '-'}</Typography>;
                },
            },
            {
                id: 'type',
                label: 'TYPE',
                sortable: true,
                minWidth: 130,
                render: (o) => <Typography sx={plainCellSx}>{o.type || '-'}</Typography>,
            },
            {
                id: 'nextFollowupDate',
                label: 'NEXT FOLLOWUP DATE',
                sortable: true,
                minWidth: 140,
                render: (o) => {
                    const isToday = o.nextFollowupDate === todayStr;

                    return (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
                            <CalendarMonthOutlinedIcon
                                sx={{
                                    fontSize: 16,
                                    color: isToday ? 'var(--mui-palette-warning-main)' : 'var(--mui-palette-text-secondary)',
                                }}
                            />
                            <Box>
                                <Typography
                                    sx={{
                                        fontSize: '0.78rem',
                                        fontWeight: isToday ? 700 : 500,
                                        color: isToday ? 'var(--crm-amber-700)' : 'var(--crm-slate-700)',
                                    }}
                                >
                                    {fmtDayOrRaw(o.nextFollowupDate) || '-'}
                                    {isToday && (
                                        <Box
                                            component="span"
                                            sx={{
                                                ml: 0.6,
                                                px: 0.6,
                                                py: 0.1,
                                                borderRadius: '4px',
                                                fontSize: '0.62rem',
                                                fontWeight: 800,
                                                backgroundColor: 'var(--crm-amber-100)',
                                                color: 'var(--crm-amber-700)',
                                                border: '1px solid var(--mui-palette-warning-softBorder)',
                                            }}
                                        >
                                            TODAY
                                        </Box>
                                    )}
                                </Typography>
                                {o.followupType && (
                                    <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        {o.followupType} {o.nextFollowupTime ? `• ${fmtTimeOrRaw(o.nextFollowupTime)}` : ''}
                                    </Typography>
                                )}
                            </Box>
                        </Box>
                    );
                },
            },
            {
                id: 'salesStage',
                label: 'SALES STAGE',
                sortable: true,
                minWidth: 150,
                render: (o) => {
                    let bg = 'var(--mui-palette-primary-soft)';
                    let color = 'var(--crm-text-blue-700)';
                    let border = 'var(--mui-palette-primary-softBorder)';

                    if (o.salesStage === 'Closed Won') {
                        bg = 'var(--mui-palette-success-soft)';
                        color = 'var(--crm-emerald-700)';
                        border = 'var(--mui-palette-success-softBorder)';
                    } else if (o.salesStage === 'Closed Lost') {
                        bg = 'var(--mui-palette-error-soft)';
                        color = 'var(--crm-red-700)';
                        border = 'var(--mui-palette-error-softBorder)';
                    } else if (o.salesStage.includes('Proposal') || o.salesStage.includes('Negotiation')) {
                        bg = 'var(--mui-palette-warning-soft)';
                        color = 'var(--crm-amber-700)';
                        border = 'var(--mui-palette-warning-softBorder)';
                    } else if (o.salesStage.includes('Value') || o.salesStage.includes('Needs')) {
                        bg = 'var(--crm-violet-50)';
                        color = 'var(--crm-violet-700)';
                        border = 'var(--crm-violet-200)';
                    }

                    return (
                        <Chip
                            label={o.salesStage}
                            size="small"
                            icon={
                                o.salesStage === 'Closed Won' ? (
                                    <CheckCircleOutlinedIcon
                                        sx={{ fontSize: '13px !important', color: 'var(--crm-emerald-700) !important' }}
                                    />
                                ) : undefined
                            }
                            sx={{
                                height: 22,
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                backgroundColor: bg,
                                color: color,
                                border: `1px solid ${border}`,
                            }}
                        />
                    );
                },
            },
            {
                // Actual (Before Tax): Total Taxable Amount − Lump Sum Discount. The id stays `subtotal` for saved views.
                id: 'subtotal',
                label: 'ACTUAL (BEFORE TAX)',
                sortable: true,
                filter: { kind: 'number', label: 'Actual (Before Tax)', getValue: opportunityAmountBeforeTax },
                minWidth: 150,
                render: (o) => (
                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                        {formatCurrency(opportunityAmountBeforeTax(o))}
                    </Typography>
                ),
            },
            {
                // No remarks log on deals: "Add Description" is the note updated on each follow-up (as on leads).
                id: 'remarks',
                label: 'LATEST REMARKS',
                sortable: false,
                minWidth: 220,
                width: 280,
                render: (o) => <Typography component="div" sx={plainCellSx}>{o.remarks ? <ClampedText toggleFontSize="0.72rem">{o.remarks}</ClampedText> : '-'}</Typography>,
            },
            {
                // Derived: a linked quotation has moved past Draft.
                id: 'quoteSent',
                label: 'QUOTE SENT',
                sortable: false,
                filter: { kind: 'boolean', getValue: (o) => opportunityQuoteSent(o) },
                minWidth: 110,
                render: (o) => <YesNo value={opportunityQuoteSent(o)} />,
            },
            {
                id: 'createdAt',
                label: 'DATE CREATED',
                sortable: true,
                minWidth: 170,
                render: (o) => <Typography sx={plainCellSx}>{formatDateTime(o.createdAt) || '-'}</Typography>,
            },
        ],
        [todayStr, showNumber, openRecord]
    );
}
