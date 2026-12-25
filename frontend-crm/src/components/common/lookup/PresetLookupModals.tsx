'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { getNatureOfCalls, isListedUser } from '@/services/masterData.store';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { usePermissions } from '@/hooks/usePermissions';
import { useModuleListSummary, useResolvedLookupRecord, useServerLookupModal } from '@/hooks/queries';
import { isActiveReferral, type Referral } from '@/types/referral.types';
import { isActiveProduct, type Product } from '@/types/product.types';
import { useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { NatureOfCallItem } from '@/types/ticket.types';
import { OPPORTUNITY_SALES_STAGES, type Opportunity } from '@/types/opportunity.types';
import { opportunityLabel } from '@/utils/opportunityLabel';
import type { EntityLookupModalProps, LookupFilterValues } from '@/types/lookup.types';
import type { ListSummaryQuery } from '@/services/listQuery.service';

/** List filter (backend `OPPORTUNITY_CONTACT_FILTER`): the opportunity's contact person is exactly the value. */
const OPPORTUNITY_CONTACT_FILTER = 'opportunityContact';
import { GenericLookupModal } from './GenericLookupModal';
import {
    NATURE_OF_CALL_LOOKUP_PRESET,
    OPPORTUNITY_LOOKUP_PRESET,
    PRODUCT_LOOKUP_PRESET,
    REFERRAL_LOOKUP_PRESET,
    withAllOption,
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

export function OpportunityLookupModal({ open, onClose, onSelect, selectedValue, initialFilterValues, lockedFilterValues }: EntityLookupModalProps<Opportunity>) {
    const stages = useDropdownOptions('opportunity_sales_stage', OPPORTUNITY_SALES_STAGES);
    const { users } = useMasterData();
    const showNumber = useShowRecordNumber()('opportunity');

    // Sales stages and owners load after module import, so their options are built here, not in the preset.
    const filterFields = React.useMemo(() => {
        const owners = users
            .filter((u) => u.status === 'Active' && isListedUser(u))
            .map((u) => ({ value: u.username, label: u.name || u.username }))
            .sort((a, b) => a.label.localeCompare(b.label));
        return OPPORTUNITY_LOOKUP_PRESET.filterFields.map((f) =>
            f.key === 'salesStage'
                ? { ...f, options: withAllOption(stages.map((s) => ({ value: s, label: s }))) }
                : f.key === 'assignedTo'
                  ? { ...f, options: withAllOption(owners) }
                  : f
        );
    }, [stages, users]);

    // Numbers stay hidden until an admin adds the opportunity series, like everywhere else (the server's search box
    // matches the number only then, too). Rows then read by the opportunity's label (Opportunity column) instead.
    const columns = React.useMemo(
        () => OPPORTUNITY_LOOKUP_PRESET.columns.filter((c) => c.id !== (showNumber ? 'label' : 'opportunityCode')),
        [showNumber]
    );

    // Pages of POST /api/opportunities/lookup (filters, search box and sort on the server), only while open. Under the
    // opportunities list key, so opportunities created elsewhere show up without reopening.
    // Locked filters (a contract's Sales Stage = Closed Won, CRM-461) always apply and show locked.
    // A form with a contact person locks the Contact Person filter to it (CRM-563): only that contact's opportunities
    // (exact name), and the popup opens on their top N at once, as the contact picker does for the form's organization.
    const lockedContact = lockedFilterValues?.contact?.trim() ?? '';
    const extraCriteria = React.useMemo(
        () => (lockedContact ? { conditions: { [OPPORTUNITY_CONTACT_FILTER]: { op: 'in' as const, values: [lockedContact] } } } : undefined),
        [lockedContact]
    );
    const server = useServerLookupModal('opportunities', {
        open,
        spec: OPPORTUNITY_LOOKUP_PRESET.serverSpec,
        filterFields,
        lockedFilterValues,
        extraCriteria,
        autoSearch: Boolean(lockedContact),
    });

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
            subtitle={lockedContact ? `Opportunities of ${lockedContact}. Click a row to choose it.` : OPPORTUNITY_LOOKUP_PRESET.subtitle}
            initialFilterValues={initialFilterValues}
            lockedFilterValues={lockedFilterValues}
        />
    );
}

/** The catalog's Product Category options: the categories of Active products, counted on the server. */
const ACTIVE_PRODUCT_CATEGORIES: ListSummaryQuery = { pill: 'status:Active', groupBy: 'productCategory' };

export interface ProductLookupModalProps extends EntityLookupModalProps<Product> {
    /**
     * The record's Product Category (CRM-173): only Active products of these categories are offered, and the
     * Product Category filter lists only them. An empty list offers nothing (pick a category first). Undefined:
     * the whole catalog (records without a Product Category).
     */
    productCategories?: readonly string[];
    /** How to add a product of another category, after the list (default: add it to Product Category first). */
    productCategoryHint?: string;
}

const sameCategory = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The product catalog (active products) for picking a line item's product. */
export function ProductLookupModal({ open, onClose, onSelect, selectedValue, productCategories, productCategoryHint }: ProductLookupModalProps) {
    const restricted = productCategories !== undefined;
    const allowed = React.useMemo(() => [...new Set((productCategories ?? []).map((c) => c.trim()).filter(Boolean))], [productCategories]);
    // Category options: the distinct categories of Active products (POST /api/products/lookup/summary), not the rows; on a
    // record with a Product Category, its categories.
    const { data: summary } = useModuleListSummary('products', ACTIVE_PRODUCT_CATEGORIES, { enabled: open && !restricted, lookup: true });
    const filterFields = React.useMemo(() => {
        const categories = restricted
            ? [...allowed].sort((a, b) => a.localeCompare(b))
            : summary?.groupBy === 'productCategory'
              ? [...new Set(summary.groups.map((g) => g.value).filter(Boolean))].sort((a, b) => a.localeCompare(b))
              : [];
        return PRODUCT_LOOKUP_PRESET.filterFields.map((f) => (f.key === 'productCategory' ? { ...f, options: withAllOption(categories.map((c) => ({ value: c, label: c }))) } : f));
    }, [summary, restricted, allowed]);

    // The picked category filter, else every allowed category ("All" never reaches past the record's categories).
    const spec = React.useMemo(() => {
        const base = PRODUCT_LOOKUP_PRESET.serverSpec!;
        if (!restricted) return base;
        return {
            ...base,
            toCriteria: (f: LookupFilterValues) => {
                const criteria = base.toCriteria(f);
                const picked = f.productCategory?.trim();
                const values = picked && allowed.some((c) => sameCategory(c, picked)) ? [picked] : allowed;
                return { conditions: { ...criteria.conditions, productCategory: { op: 'in' as const, values } } };
            },
        };
    }, [restricted, allowed]);

    // Pages of Active products (POST /api/products/lookup, pill status:Active). Under the products list key, so
    // products added elsewhere show up without reopening. Nothing loads without a category to show. On a record with
    // a Product Category the first page loads as soon as a category is picked (prefetch, CRM-180), so the popup opens
    // on that category's products; it never shows another category's rows while they load.
    const canList = !restricted || allowed.length > 0;
    const server = useServerLookupModal('products', {
        open: open && canList,
        spec,
        filterFields,
        prefetch: restricted && canList,
        // The record's Product Category picks the products: list all of them, no recently viewed or top N.
        showAll: restricted && canList,
    });

    // The Active product the line names (exact name, any page), else an exact name among the loaded rows, as the
    // other record pickers resolve their highlight.
    const selected = selectedValue?.trim().toLowerCase();
    const resolved = useResolvedLookupRecord('product', selectedValue, { enabled: open });
    const resolvedActive = resolved.data && isActiveProduct(resolved.data) ? resolved.data : undefined;
    const selectedId = !selected
        ? undefined
        : (resolvedActive?.id ?? server.rows.find((p) => isActiveProduct(p) && p.productName.trim().toLowerCase() === selected)?.id);
    const subtitle = !restricted
        ? PRODUCT_LOOKUP_PRESET.subtitle
        : allowed.length
          ? `Products of ${allowed.join(', ')}. ${productCategoryHint ?? 'To add a product of another category, add that category to Product Category first.'}`
          : 'Select a Product Category first: the catalog shows the products of the selected categories.';
    return (
        <GenericLookupModal<Product>
            open={open}
            onClose={onClose}
            onSelect={onSelect}
            server={server}
            selectedId={selectedId}
            {...PRODUCT_LOOKUP_PRESET}
            subtitle={subtitle}
            emptyMessage={PRODUCT_LOOKUP_PRESET.emptyMessage}
            idleMessage={canList ? undefined : 'Select a Product Category on the Basic tab to see its products.'}
            filterFields={filterFields}
        />
    );
}

/**
 * Referred By picker: the Active referrals only. "Create Referral Contact" (for a role that may create one) opens
 * the referral form in a dialog on top; a new Active referral is picked straight away (an Inactive one can't be
 * Referred By, so the picker stays open).
 */
export function ReferralLookupModal({ open, onClose, onSelect, selectedValue, initialFilterValues }: EntityLookupModalProps<Referral>) {
    // Pages of Active referrals (POST /api/referrals/lookup, pill `active`), only while open. Under the referrals list
    // key, so a referral added or deactivated elsewhere is reflected without reopening.
    const server = useServerLookupModal('referrals', { open, spec: REFERRAL_LOOKUP_PRESET.serverSpec, filterFields: REFERRAL_LOOKUP_PRESET.filterFields });
    const { can } = usePermissions();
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
                createAction={can('referrals', 'create') ? { label: 'Create Referral Contact', onClick: () => setCreating(true) } : undefined}
            />
            {creating && <ReferralQuickCreateDialog open={open && creating} onClose={() => setCreating(false)} onSaved={handleCreated} />}
        </>
    );
}
