/** The Customer Type of partner organizations (org_customer_type). */
export const PARTNER_CUSTOMER_TYPE = 'Partner';

/**
 * Whether an organization's Customer Type is Partner (the organizations a Partner Company can name).
 * Mirrors `isPartnerCustomerType` in frontend-crm/src/config/constants.ts.
 */
export function isPartnerCustomerType(customerType?: string | null): boolean {
    return (customerType ?? '').trim().toLowerCase() === PARTNER_CUSTOMER_TYPE.toLowerCase();
}
