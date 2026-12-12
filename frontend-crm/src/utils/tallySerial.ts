/**
 * Tally Serial No helpers for line items. The serial's format (by default 9 digits starting with 7) is the Tally Serial
 * No field's checks in the Form Builder (CRM-449, `useTallySerialChecks`).
 */

/**
 * The serials a line item's Tally Serial No holds: several are comma separated (CRM-443), each once, in order.
 * Mirrors backend opportunity.tallySerials.ts `splitSerials`.
 */
export function splitSerials(value: string | null | undefined): string[] {
    return [...new Set((value ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
}

/** Serials stored on a line item: comma separated (CRM-443). */
export const joinSerials = (serials: readonly string[]): string => serials.join(', ');

/**
 * The Tally Serial No an opportunity hands to a contract or development project made from it (CRM-390): its first
 * line item's (first) serial. Mirrors backend opportunity.tallySerials.ts `opportunityTallySerial` (the API's
 * opportunity lookup sends it as `tallySerialNo`).
 */
export function opportunityTallySerial(opportunity: { lineItems?: readonly { tallySerialNo?: string }[] }): string {
    return (opportunity.lineItems ?? []).map((line) => splitSerials(line.tallySerialNo)[0]).find(Boolean) ?? '';
}
