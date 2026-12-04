'use client';

import { CrmLineItemsSection, type CrmLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';

export * from '@/components/forms/rhf/CrmLineItemsSection';
export type { CrmLineItemsSectionProps as QuotationLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';

/**
 * The shared line items editor with the quotation's Currency (opportunities have none). The Product Catalog and the
 * typed suggestions offer only products of the quotation's Product Category (CRM-252), in every quotation form.
 */
export function QuotationLineItemsSection({ revising = false, ...props }: CrmLineItemsSectionProps & { revising?: boolean } = {}) {
    // Product Category is set from the opportunity; only a revision may change it (CRM-206), on the Overview tab.
    const productCategoryHint = revising
        ? 'To add a product of another category, add it to Product Category on the Overview tab first.'
        : 'Product Category comes from the opportunity.';
    return <CrmLineItemsSection withCurrency restrictToProductCategory productCategoryHint={productCategoryHint} {...props} />;
}
