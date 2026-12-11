'use client';

import { CrmLineItemsSection, type CrmLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';
import { DiscountPolicyHint } from '@/components/forms/rhf/DiscountPolicyHint';

export * from '@/components/forms/rhf/CrmLineItemsSection';
export type { CrmLineItemsSectionProps as OpportunityLineItemsSectionProps } from '@/components/forms/rhf/CrmLineItemsSection';

/** The shared line items editor, following the opportunity's Product Category (CRM-173), with a Tally Serial No per line (CRM-390)
 * and the user's discount limits above it (SAL-03). */
export function OpportunityLineItemsSection(props: CrmLineItemsSectionProps = {}) {
    return (
        <>
            <DiscountPolicyHint module="opportunities" />
            <CrmLineItemsSection followProductCategory withTallySerial {...props} />
        </>
    );
}
