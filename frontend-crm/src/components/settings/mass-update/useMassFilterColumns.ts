'use client';

import { useState } from 'react';
import type { DataTableColumn } from '@/components/common/DataTable/types';
import { useLeadColumns } from '@/components/leads/leadColumns';
import { useOpportunityColumns } from '@/components/opportunities/opportunityColumns';
import { useQuotationColumns } from '@/components/quotations/quotationColumns';
import { useOrganizationColumns } from '@/components/organizations/organizationColumns';
import { useContactColumns } from '@/components/contacts/master/contactColumns';
import { useTicketColumns } from '@/components/tickets/master/ticketColumns';
import { useContractColumns } from '@/components/contracts/contractColumns';
import { useProductColumns } from '@/components/products/master/productColumns';
import { useActivityColumns } from '@/components/activities/activityColumns';
import { useReferralColumns } from '@/components/referrals/master/referralColumns';
import type { MassActionModule } from '@/types/massActions.types';

const noop = () => {};

/**
 * The module list's columns, so the Filter dialog offers the same column-only filters (lead Rating, quotation Grand
 * Total, …) as the list screen (as RelatedRecordsTableView does). Every hook runs (rules of hooks); only the module's
 * own set is returned. Partner companies define their columns inline in their list view, so they get the form fields
 * and audit fields only.
 */
export function useMassFilterColumns(module: MassActionModule): DataTableColumn<unknown>[] | undefined {
    const [now] = useState(() => Date.now());
    const columns: Partial<Record<MassActionModule, DataTableColumn<never>[]>> = {
        leads: useLeadColumns(noop),
        opportunities: useOpportunityColumns(noop),
        quotations: useQuotationColumns(noop),
        organizations: useOrganizationColumns(noop),
        contacts: useContactColumns(noop),
        tickets: useTicketColumns(noop, now),
        contracts: useContractColumns(noop),
        products: useProductColumns(noop),
        // The list engine can't filter by the Calendar column (worked out in the browser), so it isn't offered.
        activities: useActivityColumns(noop, { serverFiltered: true }),
        referrals: useReferralColumns(noop),
    };
    return columns[module] as DataTableColumn<unknown>[] | undefined;
}
