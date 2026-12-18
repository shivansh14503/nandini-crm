'use client';

import { useMemo } from 'react';
import { useOpportunityBilling } from '@/hooks/queries/useSubOpportunities';
import type { OpportunityBilling } from '@/types/subOpportunity.types';

/**
 * The values an opportunity's drawer layout can show from its Billing summary (CRM-633), under the keys of
 * `OPPORTUNITY_BILLING_FIELDS`: its sub-opportunities' numbers, Billing Status and Closed Won / In Process / Left to
 * Bill amounts, plus `subOpportunities` (the Sub-opportunities block's rows, as on the Billing card: newest first).
 */
export function billingValuesOf(billing: OpportunityBilling): Record<string, unknown> {
    return {
        subOpportunityNos: billing.subOpportunities.map((sub) => sub.subOpportunityCode),
        billingStatus: billing.billingStatus,
        closedWonAmount: billing.closedWon,
        inProcessAmount: billing.inProcess,
        leftToBill: billing.leftToBill,
        subOpportunities: billing.subOpportunities,
    };
}

/**
 * The opportunity with its Billing summary values added, once loaded (only while `enabled`: the drawer is open and its
 * layout shows any of them). While they load the Sub-opportunities block says so; a failed load sets
 * `subOpportunitiesFailed` so the block says it couldn't load them instead.
 */
export function useWithBillingValues<T extends { id: string }>(opportunity: T | null, enabled: boolean): T | null {
    const { data: billing, isError } = useOpportunityBilling(enabled ? opportunity?.id : undefined);
    return useMemo(() => {
        if (!opportunity || !enabled) return opportunity;
        if (billing) return { ...opportunity, ...billingValuesOf(billing) };
        return isError ? { ...opportunity, subOpportunitiesFailed: true } : opportunity;
    }, [opportunity, enabled, billing, isError]);
}
