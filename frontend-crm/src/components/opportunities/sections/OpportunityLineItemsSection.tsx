'use client';

import { CrmLineItemsSection, type CrmLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';
import { DiscountPolicySection } from './DiscountPolicySection';

export * from '@/components/forms/rhf/CrmLineItemsSection';
export type { CrmLineItemsSectionProps as OpportunityLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';

/** The shared line items editor, following the opportunity's Product Category (CRM-173), with a Tally Serial No per line (CRM-390)
 * and where the deal stands under the discount policy below it (CRM-701). */
export function OpportunityLineItemsSection(props: CrmLineItemsSectionProps = {}) {
    return (
        <>
            <CrmLineItemsSection followProductCategory withTallySerial {...props} />
            <DiscountPolicySection />
        </>
    );
}
