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

/** The part of a serial suggestion that says where it comes from: its product and record number (CRM-569). */
export function serialSuggestionDetail(item: { productName?: string; source?: string; opportunityCode?: string }): string {
    return [item.productName, item.source || item.opportunityCode].filter(Boolean).join(' · ');
}

/**
 * The organization's serials to offer for the typed text (CRM-569): all of them while nothing is typed or the text is
 * already one of them (so another can be picked), else those containing it, the ones starting with it first.
 */
export function filterSerialSuggestions<T extends { serialNo: string }>(list: readonly T[], typed: string): T[] {
    const text = typed.trim();
    if (!text || list.some((item) => item.serialNo === text)) return [...list];
    const matches = list.filter((item) => item.serialNo.includes(text));
    return [...matches.filter((item) => item.serialNo.startsWith(text)), ...matches.filter((item) => !item.serialNo.startsWith(text))];
}
