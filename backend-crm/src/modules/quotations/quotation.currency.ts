import { HttpError } from '../../utils/httpError.js';
import { BASE_CURRENCY, chargesGst, findCurrency } from '../currencies/currency.catalog.js';
import { currencyService } from '../currencies/currency.service.js';
import type { LinePricing } from '../shared/lineItems.js';
import type { QuotationInput } from './quotation.validator.js';

/**
 * A quotation's currency and exchange rate (admin plan ORG-04, Jira CRM-291): INR, or a currency Admin › Company Formats › Currencies
 * offers with the rate (rupees for one unit) it is saved with. Only INR quotations charge GST: in any other currency
 * every line is saved with 0% GST, so the totals carry none (the forms hide the GST column and rows).
 */

/** The GST a line of a quotation in another currency than INR is saved with. */
export const NO_GST_RATE = '0%';

export const exchangeRateRequiredMessage = (code: string) => `Enter the exchange rate: rupees for 1 ${findCurrency(code)?.code ?? code}.`;

/**
 * Checks the currency and the rate and applies the currency rules to `input`. INR saves rate 1. In another currency,
 * when the lines are written (`linesWritten`: a new quotation or revision, sent lines, or a changed currency) a rate
 * is required and every line loses its GST; an edit that leaves the lines alone keeps them as saved (an older
 * quotation saved before rates existed may keep no rate). `previousCurrency`: what the quotation was saved in (it may
 * stay, even when no longer offered).
 */
export async function applyQuotationCurrency(input: QuotationInput, options: { linesWritten: boolean; previousCurrency?: string | null }): Promise<void> {
    const code = input.currency;
    await currencyService.assertQuotationCurrency(code, options.previousCurrency);
    if (code === BASE_CURRENCY) {
        input.exchangeRate = 1;
        return;
    }
    if (!options.linesWritten) return;
    if (input.exchangeRate === undefined) {
        const message = exchangeRateRequiredMessage(code);
        throw HttpError.badRequest(message, [{ path: ['exchangeRate'], message }]);
    }
    input.lineItems = input.lineItems.map((line) => ({ ...line, taxRate: NO_GST_RATE }));
}

/** How a newly linked catalog product is priced on the quotation: its MRP in the quotation's currency, GST only in INR. */
export const quotationLinePricing = (input: Pick<QuotationInput, 'currency' | 'exchangeRate'>): LinePricing => ({
    exchangeRate: chargesGst(input.currency) ? 1 : (input.exchangeRate ?? 1),
    chargesGst: chargesGst(input.currency),
});
