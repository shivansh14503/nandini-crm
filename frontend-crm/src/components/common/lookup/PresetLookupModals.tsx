'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { getNatureOfCalls } from '@/services/masterData.store';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { useModuleListSummary, usePartnerMasterList, useResolvedLookupRecord, useServerLookupModal } from '@/hooks/queries';
import { isActiveReferral, type Referral } from '@/types/referral.types';
import { isActiveProduct, type Product } from '@/types/product.types';
import { useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { NatureOfCallItem } from '@/types/ticket.types';
import { OPPORTUNITY_SALES_STAGES, type Opportunity } from '@/types/opportunity.types';
import { opportunityLabel } from '@/utils/opportunityLabel';
import type { PartnerCompany, PartnerCompanyContact } from '@/types/partner.types';
import type { EntityLookupModalProps } from '@/types/lookup.types';
import type { ListSummaryQuery } from '@/services/listQuery.service';
import { GenericLookupModal } from './GenericLookupModal';
import {
    NATURE_OF_CALL_LOOKUP_PRESET,
    OPPORTUNITY_LOOKUP_PRESET,
    PARTNER_COMPANY_LOOKUP_PRESET,
    PARTNER_COMPANY_CONTACT_LOOKUP_PRESET,
    PRODUCT_LOOKUP_PRESET,
    REFERRAL_LOOKUP_PRESET,
    type LookupPreset,
} from './lookupConfigs';

// Loaded on demand: the referral form only when "Create Referral Contact" is used (and no import cycle with the forms).
const ReferralQuickCreateDialog = dynamic(() => import('@/components/referrals/ReferralQuickCreateDialog').then((m) => m.ReferralQuickCreateDialog), {
    ssr: false,
});

/**
 * Builds an entity lookup modal from a preset and a data source. `getLabel` is the value the field
 * stores, used to highlight the currently selected row.
 */
function createPresetLookupModal<T extends { id: string }>(
    preset: LookupPreset<T>,
    getData: () => T[],
    getLabel: (record: T) => string,
    displayName: string
) {
    function PresetLookupModal({ open, onClose, onSelect, selectedValue }: EntityLookupModalProps<T>) {
        // Subscribes to the masters so the list fills in once they load (API mode); getData reads the same store.
        useMasterData();
        const data = getData();
        const selected = selectedValue?.trim().toLowerCase();
        const selectedId = selected ? data.find((r) => getLabel(r).toLowerCase() === selected)?.id : undefined;
        return (
            <GenericLookupModal<T> open={open} onClose={onClose} onSelect={onSelect} data={data} selectedId={selectedId} {...preset} />
        );
    }
    PresetLookupModal.displayName = displayName;
    return PresetLookupModal;
}

export const NatureOfCallLookupModal = createPresetLookupModal<NatureOfCallItem>(
    NATURE_OF_CALL_LOOKUP_PRESET,
    getNatureOfCalls,
    (n) => n.name,
    'NatureOfCallLookupModal'
);

/** The active partner companies, loaded only while the popup is open (not at app start), filtered in the browser. */
export function PartnerCompanyLookupModal({ open, onClose, onSelect, selectedValue }: EntityLookupModalProps<PartnerCompany>) {
    const { rows: partnerCompanies, isLoading } = usePartnerMasterList('partnerCompany', open);
    // Partners and owners arrive after module import, so filter options are built from them here, not in the preset.
    const { users } = useMasterData();
    const filterFields = React.useMemo(() => {
        const natures = [...new Set(partnerCompanies.map((p) => p.natureOfPartner).filter(Boolean))].sort();
        const owners = users
            .filter((u) => u.status === 'Active')
            .map((u) => ({ value: u.username, label: u.name || u.username }))
            .sort((a, b) => a.label.localeCompare(b.label));
        return PARTNER_COMPANY_LOOKUP_PRESET.filterFields.map((f) =>
            f.key === 'natureOfPartner'
                ? { ...f, options: natures.map((n) => ({ value: n, label: n })) }
                : f.key === 'assignedTo'
                  ? { ...f, options: owners }
                  : f
        );
    }, [partnerCompanies, users]);

    const selected = selectedValue?.trim().toLowerCase();
    const selectedId = selected ? partnerCompanies.find((p) => p.partnerName.toLowerCase() === selected)?.id : undefined;
    return (
        <GenericLookupModal<PartnerCompany>
            open={open}
            onClose={onClose}
            onSelect={onSelect}
            data={partnerCompanies}
            loading={isLoading}
            selectedId={selectedId}
            {...PARTNER_COMPANY_LOOKUP_PRESET}
            filterFields={filterFields}
        />
    );
}
PartnerCompanyLookupModal.displayName = 'PartnerCompanyLookupModal';

/** The active partner contacts, loaded only while the popup is open (not at app start), filtered in the browser. */
export function PartnerCompanyContactLookupModal({ open, onClose, onSelect, selectedValue }: EntityLookupModalProps<PartnerCompanyContact>) {
    const { rows, isLoading } = usePartnerMasterList('partnerContact', open);
    const selected = selectedValue?.trim().toLowerCase();
    const selectedId = selected ? rows.find((c) => c.name.toLowerCase() === selected)?.id : undefined;
    return (
        <GenericLookupModal<PartnerCompanyContact>
            open={open}
            onClose={onClose}
            onSelect={onSelect}
            data={rows}
            loading={isLoading}
            selectedId={selectedId}
            {...PARTNER_COMPANY_CONTACT_LOOKUP_PRESET}
        />
    );
}
PartnerCompanyContactLookupModal.displayName = 'PartnerCompanyContactLookupModal';

export function OpportunityLookupModal({ open, onClose, onSelect, selectedValue, initialFilterValues }: EntityLookupModalProps<Opportunity>) {
    const stages = useDropdownOptions('opportunity_sales_stage', OPPORTUNITY_SALES_STAGES);
    const { users } = useMasterData();
    const showNumber = useShowRecordNumber()('opportunity');

    // Sales stages and owners load after module import, so their options are built here, not in the preset.
    const filterFields = React.useMemo(() => {
        const owners = users
            .filter((u) => u.status === 'Active')
            .map((u) => ({ value: u.username, label: u.name || u.username }))
            .sort((a, b) => a.label.localeCompare(b.label));
        return OPPORTUNITY_LOOKUP_PRESET.filterFields.map((f) =>
            f.key === 'salesStage'
                ? { ...f, options: stages.map((s) => ({ value: s, label: s })) }
                : f.key === 'assignedTo'
                  ? { ...f, options: owners }
                  : f
        );
    }, [stages, users]);

    // Numbers stay hidden until an admin adds the opportunity series, like everywhere else (the server's search box
    // matches the number only then, too).
    const columns = React.useMemo(
        () => (showNumber ? OPPORTUNITY_LOOKUP_PRESET.columns : OPPORTUNITY_LOOKUP_PRESET.columns.filter((c) => c.id !== 'opportunityCode')),
        [showNumber]
    );

    // Pages of POST /api/opportunities/query (filters, search box and sort on the server), only while open. Under the
    // opportunities list key, so opportunities created elsewhere show up without reopening.
    const server = useServerLookupModal('opportunities', { open, spec: OPPORTUNITY_LOOKUP_PRESET.serverSpec, filterFields });

    // The opportunity the field names (its label), this form's organization first; else an exact label among the rows.
    const selected = selectedValue?.trim().toLowerCase();
    const org = initialFilterValues?.organizationName?.trim();
    const resolved = useResolvedLookupRecord('opportunity', selectedValue, {
        enabled: open,
        prefer: org ? { conditions: { organizationName: { op: 'contains', value: org } } } : null,
    });
    const selectedId = !selected
        ? undefined
        : resolved.data
          ? resolved.data.id
          : server.rows.find((o) => opportunityLabel(o).trim().toLowerCase() === selected)?.id;
    return (
        <GenericLookupModal<Opportunity>
            open={open}
            onClose={onClose}
            onSelect={onSelect}
            server={server}
            selectedId={selectedId}
            {...OPPORTUNITY_LOOKUP_PRESET}
            columns={columns}
            filterFields={filterFields}
            initialFilterValues={initialFilterValues}
        />
    );
}

/** The catalog's Product Category options: the categories of Active products, counted on the server. */
const ACTIVE_PRODUCT_CATEGORIES: ListSummaryQuery = { pill: 'status:Active', groupBy: 'productCategory' };

/** The product catalog (active products) for picking a line item's product. */
/** Product Catalog picker; `disabledReason` greys out products that can't be picked (already on another line item). */
export function ProductLookupModal({ open, onClose, onSelect, selectedValue, disabledReason }: EntityLookupModalProps<Product> & { disabledReason?: (product: Product) => string | undefined }) {
    // Category options: the distinct categories of Active products (POST /api/products/summary), not the rows.
    const { data: summary } = useModuleListSummary('products', ACTIVE_PRODUCT_CATEGORIES, { enabled: open });
    const filterFields = React.useMemo(() => {
        const categories =
            summary?.groupBy === 'productCategory'
                ? [...new Set(summary.groups.map((g) => g.value).filter(Boolean))].sort((a, b) => a.localeCompare(b))
                : [];
        return PRODUCT_LOOKUP_PRESET.filterFields.map((f) => (f.key === 'productCategory' ? { ...f, options: [{ value: '', label: 'All' }, ...categories.map((c) => ({ value: c, label: c }))] } : f));
    }, [summary]);

    // Pages of Active products (POST /api/products/query, pill status:Active), only while open. Under the products
    // list key, so products added elsewhere show up without reopening.
    const server = useServerLookupModal('products', { open, spec: PRODUCT_LOOKUP_PRESET.serverSpec, filterFields });

    // The Active product the line names (exact name, any page), else an exact name among the loaded rows, as the
    // other record pickers resolve their highlight.
    const selected = selectedValue?.trim().toLowerCase();
    const resolved = useResolvedLookupRecord('product', selectedValue, { enabled: open });
    const resolvedActive = resolved.data && isActiveProduct(resolved.data) ? resolved.data : undefined;
    const selectedId = !selected
        ? undefined
        : (resolvedActive?.id ?? server.rows.find((p) => isActiveProduct(p) && p.productName.trim().toLowerCase() === selected)?.id);
    return (
        <GenericLookupModal<Product>
            open={open}
            onClose={onClose}
            onSelect={onSelect}
            server={server}
            selectedId={selectedId}
            disabledReason={disabledReason}
            {...PRODUCT_LOOKUP_PRESET}
            filterFields={filterFields}
        />
    );
}

/**
 * Referred By picker: the Active referrals only. "Create Referral Contact" opens the referral form in a dialog on top;
 * a new Active referral is picked straight away (an Inactive one can't be Referred By, so the picker stays open).
 */
export function ReferralLookupModal({ open, onClose, onSelect, selectedValue, initialFilterValues }: EntityLookupModalProps<Referral>) {
    // Pages of Active referrals (POST /api/referrals/query, pill `active`), only while open. Under the referrals list
    // key, so a referral added or deactivated elsewhere is reflected without reopening.
    const server = useServerLookupModal('referrals', { open, spec: REFERRAL_LOOKUP_PRESET.serverSpec, filterFields: REFERRAL_LOOKUP_PRESET.filterFields });
    const [creating, setCreating] = React.useState(false);
    // The Active referral the field names, else an exact name among the loaded rows.
    const selected = selectedValue?.trim().toLowerCase();
    const resolved = useResolvedLookupRecord('referral', selectedValue, { enabled: open });
    const selectedId = !selected
        ? undefined
        : resolved.data
          ? resolved.data.id
          : server.rows.find((r) => r.name.trim().toLowerCase() === selected)?.id;
    const handleCreated = (referral: Referral) => {
        if (!isActiveReferral(referral)) return;
        onSelect(referral);
        onClose();
    };
    return (
        <>
            <GenericLookupModal<Referral>
                open={open}
                onClose={onClose}
                onSelect={onSelect}
                server={server}
                selectedId={selectedId}
                {...REFERRAL_LOOKUP_PRESET}
                initialFilterValues={initialFilterValues}
                createAction={{ label: 'Create Referral Contact', onClick: () => setCreating(true) }}
            />
            {creating && <ReferralQuickCreateDialog open={open && creating} onClose={() => setCreating(false)} onSaved={handleCreated} />}
        </>
    );
}
