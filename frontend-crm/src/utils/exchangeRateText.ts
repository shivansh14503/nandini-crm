import { BASE_CURRENCY, chargesGst, currencyCodeOf, rateDecimals } from '@/lib/currencies';
import { fmtMoney } from './formats';

/**
 * A quotation's exchange rate as text (CRM-291): `1 USD = ₹84.25` in the company number format; '' for INR and for
 * a rate that wasn't recorded (older quotations).
 */
export function exchangeRateText(currency: string | null | undefined, rate: number | null | undefined): string {
    if (chargesGst(currency) || !rate) return '';
    return `1 ${currencyCodeOf(currency)} = ${fmtMoney(rate, { minDecimals: 2, maxDecimals: rateDecimals(rate), currencyCode: BASE_CURRENCY })}`;
}
