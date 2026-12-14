import type { Opportunity } from '@/types/opportunity.types';
import { splitSerials } from '@/utils/tallySerial';

/**
 * What a contract takes from its opportunity: the Tally Serial No (CRM-461) and the bill (CRM-464). Worked out from
 * the full opportunity record, since picker rows carry no line items.
 */

/** The contract fields filled from the opportunity. */
export type OpportunityFilledField = 'tallySerialNo' | 'invoiceNo' | 'invoiceDate';

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A product and the Contract Title saved on it (CRM-466). */
export interface TitledProduct {
    productName: string;
    contractTitle: string;
}

/**
 * The Contract Title list: the titles saved on the products (CRM-466), each once (ignoring case and outer spaces),
 * A to Z. A title the contract already holds that no product carries any more is kept first, so the record still shows it.
 */
export function contractTitleOptions(products: readonly TitledProduct[], current?: string | null): string[] {
    const byKey = new Map<string, string>();
    for (const title of products.map((p) => p.contractTitle.trim()).filter(Boolean)) {
        if (!byKey.has(title.toLowerCase())) byKey.set(title.toLowerCase(), title);
    }
    const titles = [...byKey.values()].sort((a, b) => a.localeCompare(b));
    const kept = current?.trim();
    return kept && !byKey.has(kept.toLowerCase()) ? [kept, ...titles] : titles;
}

/** The names of the products a Contract Title belongs to (several products may share one title). */
export function productsOfContractTitle(products: readonly TitledProduct[], contractTitle: string): string[] {
    const title = contractTitle.trim();
    return title ? products.filter((p) => sameName(p.contractTitle, title)).map((p) => p.productName) : [];
}

/**
 * The Tally Serial No a contract takes from its opportunity: the serial of the first line item whose product carries
 * the Contract Title (`titleProducts`, the products the contract is for), else of the first line item that has one; a
 * line holding several (Multiple Tally Serials, CRM-443) gives its first. An opportunity without line items gives its
 * legacy serial.
 */
export function contractSerialFromOpportunity(
    opportunity: Pick<Opportunity, 'lineItems'> & { tallySerialNo?: string | null },
    titleProducts: readonly string[],
): string {
    const lines = (opportunity.lineItems ?? []).filter((line) => splitSerials(line.tallySerialNo).length > 0);
    if ((opportunity.lineItems ?? []).length === 0) return (opportunity.tallySerialNo ?? '').trim();
    const line = lines.find((l) => titleProducts.some((name) => sameName(l.productName, name))) ?? lines[0];
    return line ? splitSerials(line.tallySerialNo)[0] : '';
}

/** Every value the contract takes from `opportunity`, for the products of its Contract Title. */
export function contractFillFromOpportunity(
    opportunity: Pick<Opportunity, 'lineItems' | 'invoiceNo' | 'invoiceDate'> & { tallySerialNo?: string | null },
    titleProducts: readonly string[],
): Record<OpportunityFilledField, string> {
    return {
        tallySerialNo: contractSerialFromOpportunity(opportunity, titleProducts),
        invoiceNo: (opportunity.invoiceNo ?? '').trim(),
        invoiceDate: opportunity.invoiceDate ?? '',
    };
}
