/**
 * Currencies a quotation can be in (admin plan ORG-04, Jira CRM-291). Mirrors backend
 * modules/currencies/currency.catalog.ts (contractSync.test.ts checks it).
 *
 * The CRM's own currency is INR: product prices (MRP), opportunities and GST are in rupees. A quotation in another
 * currency stores its ISO code (`USD`) and the exchange rate it was made with (rupees for one unit). Admin › Company ›
 * Currencies picks which of these the quotation Currency dropdown offers.
 */

export interface CurrencyDef {
    code: string;
    name: string;
    symbol: string;
}

export const BASE_CURRENCY = 'INR';

export const CURRENCY_CATALOG: readonly CurrencyDef[] = [
    { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
    { code: 'USD', name: 'US Dollar', symbol: '$' },
    { code: 'EUR', name: 'Euro', symbol: '€' },
    { code: 'GBP', name: 'British Pound', symbol: '£' },
    { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ' },
    { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
    { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳' },
    { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BD' },
    { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
    { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
    { code: 'CNY', name: 'Chinese Yuan', symbol: 'CN¥' },
    { code: 'DKK', name: 'Danish Krone', symbol: 'kr' },
    { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$' },
    { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp' },
    { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
    { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh' },
    { code: 'KRW', name: 'South Korean Won', symbol: '₩' },
    { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD' },
    { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs' },
    { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM' },
    { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr' },
    { code: 'NPR', name: 'Nepalese Rupee', symbol: 'Rs' },
    { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$' },
    { code: 'OMR', name: 'Omani Rial', symbol: 'OMR' },
    { code: 'PHP', name: 'Philippine Peso', symbol: '₱' },
    { code: 'QAR', name: 'Qatari Riyal', symbol: 'QR' },
    { code: 'SAR', name: 'Saudi Riyal', symbol: 'SR' },
    { code: 'SEK', name: 'Swedish Krona', symbol: 'kr' },
    { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$' },
    { code: 'THB', name: 'Thai Baht', symbol: '฿' },
    { code: 'ZAR', name: 'South African Rand', symbol: 'R' },
];

const BY_CODE = new Map(CURRENCY_CATALOG.map((c) => [c.code, c]));

export const findCurrency = (code: string | null | undefined): CurrencyDef | undefined => (code ? BY_CODE.get(code) : undefined);

/** Labels quotations stored before CRM-291 (`US Dollar: $`): what an older cached record may still hold. */
const LEGACY_LABELS: [RegExp, string][] = [
    [/rupee|₹/i, 'INR'],
    [/dollar|\$/i, 'USD'],
    [/euro|€/i, 'EUR'],
    [/pound|£|\bgbp\b/i, 'GBP'],
    [/dirham|د\.إ|\baed\b/i, 'AED'],
];

/** The ISO code of a stored currency (`USD`, a catalog name, or a label saved before CRM-291); INR when unknown or blank. */
export function currencyCodeOf(value: string | null | undefined): string {
    const text = (value ?? '').trim();
    if (!text) return BASE_CURRENCY;
    const upper = text.toUpperCase();
    if (BY_CODE.has(upper)) return upper;
    const byName = CURRENCY_CATALOG.find((c) => c.name.toLowerCase() === text.toLowerCase());
    if (byName) return byName.code;
    for (const [pattern, code] of LEGACY_LABELS) if (pattern.test(text)) return code;
    return BASE_CURRENCY;
}

/** `$` for USD; ₹ when unknown. */
export const currencySymbolOf = (value: string | null | undefined): string => findCurrency(currencyCodeOf(value))?.symbol ?? '₹';

/**
 * A currency as the Currency dropdown, view pages, drawers and PDFs show it: code, symbol and name, `EUR (€) · Euro`
 * (`CHF · Swiss Franc` when the symbol is the code), CRM-293.
 */
export function currencyLabel(value: string | null | undefined): string {
    const currency = findCurrency(currencyCodeOf(value));
    if (!currency) return BASE_CURRENCY;
    return currency.symbol === currency.code ? `${currency.code} · ${currency.name}` : `${currency.code} (${currency.symbol}) · ${currency.name}`;
}

/** GST is charged only on quotations in rupees (CRM-291): any other currency has no GST. */
export const chargesGst = (currency: string | null | undefined): boolean => currencyCodeOf(currency) === BASE_CURRENCY;

/**
 * Rupees for one unit of a record's currency, to add amounts in different currencies up in rupees (CRM-292): 1 for
 * INR, else the exchange rate the quotation was saved with; 0 when an older quotation in another currency has none.
 */
export const rupeeFactor = (currency: string | null | undefined, exchangeRate: number | null | undefined): number =>
    chargesGst(currency) ? 1 : typeof exchangeRate === 'number' && exchangeRate > 0 ? exchangeRate : 0;

/** Rupees for one unit of a currency: more than 0, at most this, 2 decimals (6 below ₹1, CRM-382). Same limits as the API. */
export const MAX_EXCHANGE_RATE = 1_000_000;
export const EXCHANGE_RATE_DECIMALS = 2;
/** A currency worth less than ₹1 (JPY, KRW, IDR…) keeps up to this many, so 2 decimals don't round its rate away. */
export const SMALL_RATE_DECIMALS = 6;

/** The decimals a rate is kept and shown to (CRM-382): 2, or 6 below ₹1. */
export const rateDecimals = (rate: number): number => (Math.abs(rate) >= 1 ? EXCHANGE_RATE_DECIMALS : SMALL_RATE_DECIMALS);

/** A rate rounded to the decimals a quotation keeps (`rateDecimals`). */
export const roundRate = (value: number): number => {
    const factor = 10 ** rateDecimals(value);
    return Math.round(value * factor) / factor;
};

/** The GST a line of a quotation in another currency than INR is saved with (the API's NO_GST_RATE). */
export const NO_GST_RATE = '0%';
