'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, Button, Paper, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import CallSplitOutlinedIcon from '@mui/icons-material/CallSplitOutlined';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';

import { sameOption } from '@/components/common/filterPills/useDropdownPillOptions';
import { RecordLink } from '@/components/common/RecordLink';
import { SectionCard } from '@/components/forms/SectionCard';
import { ROUTES } from '@/config/constants';
import { useOpportunityBilling } from '@/hooks/queries/useSubOpportunities';
import { usePermissions } from '@/hooks/usePermissions';
import { SUB_OPPORTUNITY_SALES_STAGES, type OpportunityBilling, type SubOpportunityListRow } from '@/types/subOpportunity.types';
import { fmtDayOrRaw, fmtNumber } from '@/utils/formats';
import type { Opportunity } from '@/types/opportunity.types';
import { AmountTile, BillingStatusChip, money, SubOpportunityStatusChip } from './subOpportunityUi';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Each drawer's code is fetched the first time a record of its module is opened here: see lazyOnOpen.
const SubOpportunityDetailDrawer = lazyOnOpen(() => import('./SubOpportunityDetailDrawer').then((m) => m.SubOpportunityDetailDrawer));

/** What the Create Sub-opportunity button reads of the opportunity: its stage and whose it is. */
type BillableOpportunity = Pick<Opportunity, 'id' | 'salesStage' | 'assignedTo' | 'createdBy'>;

const buttonSx = {
    fontSize: '0.82rem',
    textTransform: 'none',
    fontWeight: 700,
    height: 36,
    px: 1.8,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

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

/** Whether an opportunity at this Sales Stage can be billed in parts (PO, Advance Received; never closed, CRM-585). */
export const billableStage = (salesStage: string | null | undefined) => SUB_OPPORTUNITY_SALES_STAGES.some((stage) => sameOption(salesStage, stage));

/**
 * "Create Sub-opportunity" on an opportunity (CRM-473): bill part of its lines. Shown at PO or Advance Received (not on a
 * closed deal, CRM-585) to roles with Sub-opportunities Create whose Sub-opportunities Edit reaches this opportunity
 * (CRM-639, as the API checks); disabled (with why) when it is billed in full or nothing is left.
 */
export function CreateSubOpportunityButton({ opportunity }: { opportunity?: BillableOpportunity | null }) {
    const router = useRouter();
    const { can, canRecord } = usePermissions();
    const opportunityId = opportunity?.id;
    const shown = Boolean(opportunityId) && billableStage(opportunity?.salesStage) && can('sub-opportunities', 'create') && canRecord('sub-opportunities', 'edit', opportunity);
    const { data: billing } = useOpportunityBilling(opportunityId, { enabled: shown });
    if (!shown || !opportunityId) return null;
    const reason = billing && !billing.canCreate ? billing.reason : '';
    return (
        <Tooltip title={reason}>
            <span>
                <Button
                    variant="outlined"
                    size="small"
                    disabled={!billing || Boolean(reason)}
                    startIcon={<CallSplitOutlinedIcon sx={{ fontSize: 16 }} />}
                    onClick={() => router.push(ROUTES.OPPORTUNITY_CREATE_SUB_OPPORTUNITY(opportunityId))}
                    sx={buttonSx}
                >
                    Create Sub-opportunity
                </Button>
            </span>
        </Tooltip>
    );
}

function BillingLines({ billing }: { billing: OpportunityBilling }) {
    // A service line is split by amount (CRM-614): its figures are rupees of its Gross Amount.
    const shown = (line: OpportunityBilling['lines'][number], n: number) => (line.billBy === 'amount' ? money(n) : fmtNumber(n, { maxDecimals: 2 }));
    return (
        <Paper variant="outlined" sx={{ borderRadius: '10px', borderColor: 'var(--mui-palette-border-main)', overflowX: 'auto' }}>
            <Table size="small">
                <TableHead>
                    <TableRow>
                        <TableCell sx={headCellSx}>Product</TableCell>
                        <TableCell align="right" sx={headCellSx}>Ordered</TableCell>
                        <TableCell align="right" sx={headCellSx}>Closed Won</TableCell>
                        <TableCell align="right" sx={headCellSx}>In Process</TableCell>
                        <TableCell align="right" sx={headCellSx}>Left</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {billing.lines.map((line) => (
                        <TableRow key={line.parentLineItemId}>
                            <TableCell sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', minWidth: 180 }}>{line.productName || '—'}</TableCell>
                            <TableCell align="right" sx={cellSx}>{shown(line, line.ordered)}</TableCell>
                            <TableCell align="right" sx={cellSx}>{shown(line, line.closedWon)}</TableCell>
                            <TableCell align="right" sx={cellSx}>{shown(line, line.billed - line.closedWon)}</TableCell>
                            <TableCell align="right" sx={{ ...cellSx, fontWeight: 700 }}>{shown(line, line.left)}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </Paper>
    );
}

/**
 * The Billing card of an opportunity's Line Items tab (view only, CRM-473): what the deal is worth, what is Closed
 * Won, In Process and left to bill, its Billing Status, each line's ordered / billed / left, and its sub-opportunities.
 * Shown once the opportunity can be billed in parts or has sub-opportunities.
 */
export function OpportunityBillingSection({ opportunity }: { opportunity: BillableOpportunity }) {
    const { data: billing } = useOpportunityBilling(opportunity.id);
    // The sub-opportunity whose drawer is open (kept while it closes, so it slides out with its content).
    const [drawer, setDrawer] = useState<{ row: SubOpportunityListRow; open: boolean } | null>(null);
    if (!billing) return null;
    const hasSubs = billing.subOpportunities.length > 0;
    if (!hasSubs && !billableStage(opportunity.salesStage) && !billing.billedInFull) return null;

    return (
        <SectionCard
            label={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
                    <Typography component="h3" variant="subtitle2" sx={{ fontWeight: 700 }}>
                        Billing
                    </Typography>
                    <BillingStatusChip status={billing.billingStatus} />
                </Box>
            }
            icon={<RequestQuoteOutlinedIcon sx={{ fontSize: 18 }} />}
            action={<CreateSubOpportunityButton opportunity={opportunity} />}
        >
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {billing.billedInFull ? (
                    <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Billed in full with this opportunity&apos;s own Invoice No, so it has no sub-opportunities.
                    </Typography>
                ) : (
                    <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Bill this deal in parts with sub-opportunities: each one is an invoice for some of its lines.
                    </Typography>
                )}
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5 }}>
                    <AmountTile label="Deal value" value={money(billing.dealValue)} />
                    <AmountTile label="Closed Won" value={money(billing.closedWon)} tone="success" />
                    <AmountTile label="In Process" value={money(billing.inProcess)} tone="warning" />
                    <AmountTile label="Left to bill" value={money(billing.leftToBill)} tone="brand" />
                </Box>
                {!billing.billedInFull && billing.lines.length > 0 && <BillingLines billing={billing} />}
                {hasSubs && (
                    <Paper variant="outlined" sx={{ borderRadius: '10px', borderColor: 'var(--mui-palette-border-main)', overflowX: 'auto' }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={headCellSx}>Sub-opportunity</TableCell>
                                    <TableCell sx={headCellSx}>Status</TableCell>
                                    <TableCell sx={headCellSx}>Invoice No</TableCell>
                                    <TableCell sx={headCellSx}>Invoice Date</TableCell>
                                    <TableCell align="right" sx={headCellSx}>Grand Total</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {billing.subOpportunities.map((sub) => (
                                    <TableRow key={sub.id} hover onClick={() => setDrawer({ row: sub, open: true })} sx={{ cursor: 'pointer' }}>
                                        <TableCell sx={cellSx}>
                                            <RecordLink href={ROUTES.SUB_OPPORTUNITY_DETAIL(sub.id)} onOpen={() => setDrawer({ row: sub, open: true })} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 700 }}>
                                                {sub.subOpportunityCode}
                                            </RecordLink>
                                        </TableCell>
                                        <TableCell sx={cellSx}>
                                            <SubOpportunityStatusChip status={sub.status} />
                                        </TableCell>
                                        <TableCell sx={cellSx}>{sub.invoiceNo || '—'}</TableCell>
                                        <TableCell sx={cellSx}>{sub.invoiceDate ? fmtDayOrRaw(sub.invoiceDate) : '—'}</TableCell>
                                        <TableCell align="right" sx={{ ...cellSx, fontWeight: 700 }}>{money(sub.grandTotal)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Paper>
                )}
            </Box>
            <SubOpportunityDetailDrawer subOpportunity={drawer?.row ?? null} open={Boolean(drawer?.open)} onClose={() => setDrawer((d) => (d ? { ...d, open: false } : null))} />
        </SectionCard>
    );
}
