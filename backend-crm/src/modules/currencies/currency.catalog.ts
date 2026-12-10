/**
 * Currencies a quotation can be in (admin plan ORG-04, Jira CRM-291). Pure. Mirrored by frontend-crm/src/lib/currencies.ts
 * (contractSync.test.ts checks it).
 *
 * The CRM's own currency is INR: product prices (MRP), opportunities and GST are in rupees. A quotation in another
 * currency stores its ISO code (`USD`) and the exchange rate it was made with (rupees for one unit). Admin › Company ›
 * Currencies picks which of these the quotation Currency dropdown offers; the rate sources (Frankfurter, ExchangeRate-API)
 * quote every one of them.
 *
 * `major` / `minor` name the units in "amount in words" on PDFs (`US Dollars … and Fifty Cents Only`).
 */

export interface CurrencyDef {
    /** ISO 4217 code: what a quotation stores. */
    code: string;
    name: string;
    /** Shown before amounts in the editor (`$`). */
    symbol: string;
    major: string;
    minor: string;
}

export const BASE_CURRENCY = 'INR';

export const CURRENCY_CATALOG: readonly CurrencyDef[] = [
    { code: 'INR', name: 'Indian Rupee', symbol: '₹', major: 'Rupees', minor: 'Paise' },
    { code: 'USD', name: 'US Dollar', symbol: '$', major: 'US Dollars', minor: 'Cents' },
    { code: 'EUR', name: 'Euro', symbol: '€', major: 'Euros', minor: 'Cents' },
    { code: 'GBP', name: 'British Pound', symbol: '£', major: 'Pounds', minor: 'Pence' },
    { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ', major: 'Dirhams', minor: 'Fils' },
    { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', major: 'Australian Dollars', minor: 'Cents' },
    { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', major: 'Taka', minor: 'Poisha' },
    { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BD', major: 'Bahraini Dinars', minor: 'Fils' },
    { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', major: 'Canadian Dollars', minor: 'Cents' },
    { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', major: 'Swiss Francs', minor: 'Rappen' },
    { code: 'CNY', name: 'Chinese Yuan', symbol: 'CN¥', major: 'Yuan', minor: 'Fen' },
    { code: 'DKK', name: 'Danish Krone', symbol: 'kr', major: 'Danish Kroner', minor: 'Øre' },
    { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', major: 'Hong Kong Dollars', minor: 'Cents' },
    { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', major: 'Rupiah', minor: 'Sen' },
    { code: 'JPY', name: 'Japanese Yen', symbol: '¥', major: 'Yen', minor: 'Sen' },
    { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', major: 'Kenyan Shillings', minor: 'Cents' },
    { code: 'KRW', name: 'South Korean Won', symbol: '₩', major: 'Won', minor: 'Jeon' },
    { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD', major: 'Kuwaiti Dinars', minor: 'Fils' },
    { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs', major: 'Sri Lankan Rupees', minor: 'Cents' },
    { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', major: 'Ringgit', minor: 'Sen' },
    { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', major: 'Norwegian Kroner', minor: 'Øre' },
    { code: 'NPR', name: 'Nepalese Rupee', symbol: 'Rs', major: 'Nepalese Rupees', minor: 'Paisa' },
    { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', major: 'New Zealand Dollars', minor: 'Cents' },
    { code: 'OMR', name: 'Omani Rial', symbol: 'OMR', major: 'Omani Rials', minor: 'Baisa' },
    { code: 'PHP', name: 'Philippine Peso', symbol: '₱', major: 'Philippine Pesos', minor: 'Centavos' },
    { code: 'QAR', name: 'Qatari Riyal', symbol: 'QR', major: 'Qatari Riyals', minor: 'Dirhams' },
    { code: 'SAR', name: 'Saudi Riyal', symbol: 'SR', major: 'Saudi Riyals', minor: 'Halalas' },
    { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', major: 'Swedish Kronor', minor: 'Öre' },
    { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', major: 'Singapore Dollars', minor: 'Cents' },
    { code: 'THB', name: 'Thai Baht', symbol: '฿', major: 'Baht', minor: 'Satang' },
    { code: 'ZAR', name: 'South African Rand', symbol: 'R', major: 'Rand', minor: 'Cents' },
];

export const CURRENCY_CODES: readonly string[] = CURRENCY_CATALOG.map((c) => c.code);
/** Every currency but INR: the ones that need an exchange rate. */
export const FOREIGN_CURRENCY_CODES: readonly string[] = CURRENCY_CODES.filter((code) => code !== BASE_CURRENCY);

const BY_CODE = new Map(CURRENCY_CATALOG.map((c) => [c.code, c]));

export const findCurrency = (code: string | null | undefined): CurrencyDef | undefined => (code ? BY_CODE.get(code) : undefined);
export const isCurrencyCode = (value: unknown): value is string => typeof value === 'string' && BY_CODE.has(value);

/**
 * Labels quotations stored before CRM-291 (`Indian Rupee: ₹`, `US Dollar: $`, `Euro: €`, `GBP: £`, `AED: د.إ`) and
 * what imports or older clients may still send. The 20270204090000 migration turned stored labels into codes.
 */
const LEGACY_LABELS: [RegExp, string][] = [
    [/rupee|₹/i, 'INR'],
    [/dollar|\$/i, 'USD'],
    [/euro|€/i, 'EUR'],
    [/pound|£|\bgbp\b/i, 'GBP'],
    [/dirham|د\.إ|\baed\b/i, 'AED'],
];

/**
 * The ISO code of a stored or sent currency: a catalog code (any case, `usd`), a catalog name (`US Dollar`) or a
 * label saved before CRM-291 (`US Dollar: $`); null for anything else. Blank is INR.
 */
export function toCurrencyCode(value: string | null | undefined): string | null {
    const text = (value ?? '').trim();
    if (!text) return BASE_CURRENCY;
    const upper = text.toUpperCase();
    if (BY_CODE.has(upper)) return upper;
    const byName = CURRENCY_CATALOG.find((c) => c.name.toLowerCase() === text.toLowerCase());
    if (byName) return byName.code;
    for (const [pattern, code] of LEGACY_LABELS) if (pattern.test(text)) return code;
    return null;
}

/** `toCurrencyCode`, INR when the value names no currency (display and PDFs never fail on an odd value). */
export const currencyCodeOf = (value: string | null | undefined): string => toCurrencyCode(value) ?? BASE_CURRENCY;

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

/** Rupees for one unit of a currency: 2 decimals (6 below ₹1, CRM-382), more than 0, at most this. */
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
