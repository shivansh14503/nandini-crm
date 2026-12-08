import { BASE_CURRENCY, chargesGst, currencyCodeOf, EXCHANGE_RATE_DECIMALS } from '@/lib/currencies';
import { fmtMoney } from './formats';

/**
 * A quotation's exchange rate as text (CRM-291): `1 USD = ₹84.2512` in the company number format; '' for INR and for
 * a rate that wasn't recorded (older quotations).
 */
export function exchangeRateText(currency: string | null | undefined, rate: number | null | undefined): string {
    if (chargesGst(currency) || !rate) return '';
    return `1 ${currencyCodeOf(currency)} = ${fmtMoney(rate, { minDecimals: 2, maxDecimals: EXCHANGE_RATE_DECIMALS, currencyCode: BASE_CURRENCY })}`;
}
