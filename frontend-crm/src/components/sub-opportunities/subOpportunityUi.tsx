'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { ScorecardValueChip } from '@/components/common/scorecard/scorecardDisplay';
import { fmtMoney } from '@/utils/formats';
import type { OwnedRecord } from '@/utils/permissions';
import type { BillingStatus, SubOpportunity, SubOpportunityStatus } from '@/types/subOpportunity.types';

/**
 * Whose a sub-opportunity is, for the role's Own / Group level on Sub-opportunities (CRM-639): its opportunity's owner
 * and creator (it has no owner of its own), as the API checks.
 */
export const subOpportunityOwner = (sub: Pick<SubOpportunity, 'assignedTo' | 'opportunityCreatedBy'>): OwnedRecord => ({
    assignedTo: sub.assignedTo,
    createdBy: sub.opportunityCreatedBy,
});

/** Color of each sub-opportunity Status (fixed statuses, not an admin dropdown): its chip, page header and drawer badge. */
export const SUB_OPPORTUNITY_STATUS_COLORS: Record<SubOpportunityStatus, string> = {
    'In Process': 'var(--mui-palette-warning-main)',
    'Closed Won': 'var(--mui-palette-success-main)',
};

/** A sub-opportunity's Status (In Process / Closed Won) as a colored pill. */
export function SubOpportunityStatusChip({ status }: { status: SubOpportunityStatus }) {
    return <ScorecardValueChip label={status} color={SUB_OPPORTUNITY_STATUS_COLORS[status] ?? 'var(--crm-slate-500)'} />;
}

/** Color of each Billing Status: its chip and the opportunity drawer's Billing Status badge (CRM-633). */
export const BILLING_STATUS_COLORS: Record<BillingStatus, string> = {
    'Not billed': 'var(--crm-slate-500)',
    'Partly billed': 'var(--mui-palette-warning-main)',
    'Fully billed': 'var(--mui-palette-success-main)',
};

/** An opportunity's Billing Status (worked out from its sub-opportunities) as a colored pill. */
export function BillingStatusChip({ status }: { status: BillingStatus }) {
    return <ScorecardValueChip label={status} color={BILLING_STATUS_COLORS[status]} />;
}

/** Rupees as the line items show them (no forced decimals). */
export const money = (n: number | undefined) => fmtMoney(n ?? 0, { minDecimals: 0, maxDecimals: 2 });

/** A labelled amount tile of the Billing card (Deal value, Closed Won, In Process, Left to bill). */
export function AmountTile({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'warning' | 'brand' }) {
    const color =
        tone === 'success'
            ? 'var(--mui-palette-success-main)'
            : tone === 'warning'
              ? 'var(--mui-palette-warning-main)'
              : tone === 'brand'
                ? 'var(--crm-text-blue-700)'
                : 'var(--crm-slate-900)';
    return (
        <Box
            sx={{
                p: 1.5,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-subtle)',
                minWidth: 0,
            }}
        >
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {label}
            </Typography>
            <Typography sx={{ fontSize: '1.05rem', fontWeight: 800, color, mt: 0.25, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{value}</Typography>
        </Box>
    );
}
