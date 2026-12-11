'use client';

import { CrmLineItemsSection, type CrmLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';
import { DiscountPolicyHint } from '@/components/forms/rhf/DiscountPolicyHint';

export * from '@/components/forms/rhf/CrmLineItemsSection';
export type { CrmLineItemsSectionProps as QuotationLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';

/**
 * The shared line items editor with the quotation's Currency (opportunities have none). The lines follow the
 * quotation's Product Category exactly as on an opportunity (CRM-252 / CRM-253): the catalog and the suggestions offer
 * only its categories' products, and a category whose last line goes is removed. The user's discount limits (SAL-03)
 * show above it.
 */
export function QuotationLineItemsSection(props: CrmLineItemsSectionProps = {}) {
    return (
        <>
            <DiscountPolicyHint module="quotations" />
            <CrmLineItemsSection
                withCurrency
                followProductCategory
                productCategoryHint="To add a product of another category, add it to Product Category on the Overview tab first."
                {...props}
            />
        </>
    );
}
