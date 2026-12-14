import type { Opportunity } from '@/types/opportunity.types';
import { splitSerials } from '@/utils/tallySerial';

/**
 * What a contract takes from its opportunity: the Tally Serial No (CRM-461) and the bill (CRM-464). Worked out from
 * the full opportunity record, since picker rows carry no line items.
 */

/** The contract fields filled from the opportunity. */
export type OpportunityFilledField = 'tallySerialNo' | 'invoiceNo' | 'invoiceDate';

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The Tally Serial No a contract takes from its opportunity: the serial of the line item whose product is the
 * Contract Title (the product the contract is for), else of the first line item that has one; a line holding several
 * (Multiple Tally Serials, CRM-443) gives its first. An opportunity without line items gives its legacy serial.
 */
export function contractSerialFromOpportunity(
    opportunity: Pick<Opportunity, 'lineItems'> & { tallySerialNo?: string | null },
    contractTitle: string,
): string {
    const lines = (opportunity.lineItems ?? []).filter((line) => splitSerials(line.tallySerialNo).length > 0);
    if ((opportunity.lineItems ?? []).length === 0) return (opportunity.tallySerialNo ?? '').trim();
    const title = contractTitle.trim();
    const line = (title ? lines.find((l) => sameName(l.productName, title)) : undefined) ?? lines[0];
    return line ? splitSerials(line.tallySerialNo)[0] : '';
}

/** Every value the contract takes from `opportunity`, for this Contract Title. */
export function contractFillFromOpportunity(
    opportunity: Pick<Opportunity, 'lineItems' | 'invoiceNo' | 'invoiceDate'> & { tallySerialNo?: string | null },
    contractTitle: string,
): Record<OpportunityFilledField, string> {
    return {
        tallySerialNo: contractSerialFromOpportunity(opportunity, contractTitle),
        invoiceNo: (opportunity.invoiceNo ?? '').trim(),
        invoiceDate: opportunity.invoiceDate ?? '',
    };
}
