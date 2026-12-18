import { useMemo } from 'react';
import { layoutUsesBilling, type DrawerLayoutDocument, type DrawerLayoutModule } from '@/lib/drawer-layout';
import { useWithBillingValues } from '@/components/sub-opportunities/opportunityBillingValues';
import { subOpportunityLayoutRecord } from '@/components/sub-opportunities/subOpportunityLayoutRecord';
import { useSubOpportunity, useSubOpportunityList } from '@/hooks/queries/useSubOpportunities';
import { usePaginatedContacts } from '@/hooks/queries/useContacts';
import { usePaginatedContracts } from '@/hooks/queries/useContracts';
import { usePaginatedReferrals } from '@/hooks/queries/useReferrals';
import { usePaginatedLeads } from '@/hooks/queries/useLeads';
import { usePaginatedOpportunities } from '@/hooks/queries/useOpportunities';
import { usePaginatedOrganizations } from '@/hooks/queries/useOrganizations';
import { usePaginatedProducts } from '@/hooks/queries/useProducts';
import { usePaginatedQuotations } from '@/hooks/queries/useQuotations';
import { usePaginatedTickets } from '@/hooks/queries/useTickets';

type AnyRecord = Record<string, unknown>;

/** The 25 most recent records of the module, to preview the drawer with (one page; only the module's list loads). */
export function usePreviewRecords(module: DrawerLayoutModule): AnyRecord[] {
    const page = { page: 1, limit: 25 };
    const on = (m: DrawerLayoutModule) => ({ enabled: module === m });
    // List rows leave the line items out (CRM-159); the preview shows them in the Line items block.
    const withLines = { ...page, withLineItems: true };
    const lists: Record<DrawerLayoutModule, { data?: { data?: unknown[] } }> = {
        leads: usePaginatedLeads(page, on('leads')),
        contacts: usePaginatedContacts(page, on('contacts')),
        organizations: usePaginatedOrganizations(page, on('organizations')),
        opportunities: usePaginatedOpportunities(withLines, on('opportunities')),
        // A list row has neither the opportunity's details nor lines: the picked one loads in full (usePreviewRecord).
        'sub-opportunities': useSubOpportunityList(page, on('sub-opportunities')),
        quotations: usePaginatedQuotations(withLines, on('quotations')),
        products: usePaginatedProducts(page, on('products')),
        tickets: usePaginatedTickets(page, on('tickets')),
        contracts: usePaginatedContracts(page, on('contracts')),
        referrals: usePaginatedReferrals(page, on('referrals')),
    };
    const rows = lists[module].data?.data;
    return useMemo(() => (rows ?? []) as AnyRecord[], [rows]);
}

/**
 * The picked record as its drawer shows it: a sub-opportunity loads in full and reads as its drawer's record (the
 * opportunity's details with its own number, invoice, lines and totals, CRM-634); an opportunity gets its Billing
 * summary values while the layout shows any (CRM-633). Others are the list row as it is.
 */
export function usePreviewRecord(module: DrawerLayoutModule, picked: AnyRecord | undefined, layout: DrawerLayoutDocument): AnyRecord | undefined {
    const subId = module === 'sub-opportunities' && typeof picked?.id === 'string' ? picked.id : undefined;
    const { data: fullSub } = useSubOpportunity(subId);
    const opportunity = module === 'opportunities' && typeof picked?.id === 'string' ? (picked as AnyRecord & { id: string }) : null;
    const withBilling = useWithBillingValues(opportunity, layoutUsesBilling(layout));
    return useMemo(() => {
        if (!picked) return undefined;
        if (subId) return subOpportunityLayoutRecord((fullSub ?? picked) as unknown as Parameters<typeof subOpportunityLayoutRecord>[0]);
        return withBilling ?? picked;
    }, [picked, subId, fullSub, withBilling]);
}

/** Each module's record number, shown next to the record's title in the preview picker. */
const NUMBER_FIELD: Partial<Record<DrawerLayoutModule, string>> = {
    leads: 'leadCode',
    contacts: 'contactCode',
    organizations: 'accountCode',
    opportunities: 'opportunityCode',
    'sub-opportunities': 'subOpportunityCode',
    quotations: 'quotationCode',
    products: 'productCode',
    tickets: 'ticketNumber',
    contracts: 'contractNumber',
};

/** "Rohan Sharma · LD-00042" for the picker. */
export function previewRecordLabel(module: DrawerLayoutModule, record: AnyRecord, titleField: string): string {
    const text = (key: string | undefined) => (key && typeof record[key] === 'string' ? String(record[key]).trim() : '');
    return [text(titleField), text(NUMBER_FIELD[module])].filter(Boolean).join(' · ') || String(record.id);
}
