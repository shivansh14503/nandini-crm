/**
 * Tally Serial No rule: exactly 9 digits, starting with 7 (e.g. 712345678).
 * Dependency-free so backend-crm/src/validators/contractSync.test.ts can load it and check the API applies the
 * same rule. Mirrors backend-crm/src/validators/tallySerial.ts.
 */
export const TALLY_SERIAL_LENGTH = 9;
export const TALLY_SERIAL_REGEX = /^7\d{8}$/;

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

/** The reason `value` isn't a valid Tally Serial No, or `null` when it is (or is blank). */
export function tallySerialIssue(value: string | null | undefined, field = 'Tally Serial No'): string | null {
    const text = (value ?? '').trim();
    if (!text) return null;
    if (!/^\d+$/.test(text)) return `${field} can contain digits only.`;
    if (text.length !== TALLY_SERIAL_LENGTH) {
        return `${field} must be exactly ${TALLY_SERIAL_LENGTH} digits (you entered ${text.length}).`;
    }
    if (!text.startsWith('7')) return `${field} must start with 7.`;
    return null;
}
