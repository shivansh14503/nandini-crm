import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';

/**
 * IndiaMART's settings on Admin › Integrations (INT-01, Jira CRM-282), stored in `Connector.settingsJson` of the
 * `indiamart` row. Pure.
 */

/** IndiaMART QUERY_TYPE values and what the card calls them. */
export const INDIAMART_QUERY_TYPES = ['W', 'B', 'P', 'WA', 'BIZ'] as const;
export type IndiamartQueryType = (typeof INDIAMART_QUERY_TYPES)[number];

export const INDIAMART_QUERY_TYPE_LABELS: Readonly<Record<IndiamartQueryType, string>> = {
    W: 'Direct enquiries',
    B: 'Buy-leads',
    P: 'Phone calls (PNS)',
    WA: 'WhatsApp enquiries',
    BIZ: 'Catalog views',
};

export const PULL_MINUTES_MIN = 5;
export const PULL_MINUTES_MAX = 60;
export const PRODUCT_MAP_MAX = 100;

export interface ProductMapping {
    /** Matched, ignoring case, anywhere in the enquiry's product, IndiaMART category or subject. */
    text: string;
    /** A Product Category option (shared_product_category). */
    category: string;
}

export interface IndiamartSettings {
    /** Minutes between scheduled pulls (IndiaMART allows one call every 5). */
    pullMinutes: number;
    /** Gets the leads while auto-assignment is off, and the ones its rules leave with nobody. */
    owner: string | null;
    /** The kinds of enquiry that become leads; catalog views are left out by default. */
    queryTypes: IndiamartQueryType[];
    /** IndiaMART product → Product Category, first match wins. */
    productMap: ProductMapping[];
}

export const defaultIndiamartSettings = (): IndiamartSettings => ({ pullMinutes: 10, owner: null, queryTypes: ['W', 'B', 'P', 'WA'], productMap: [] });

export const indiamartSettingsSchema = z
    .object({
        pullMinutes: z.number().int().min(PULL_MINUTES_MIN, `Pull at most every ${PULL_MINUTES_MIN} minutes.`).max(PULL_MINUTES_MAX, `Pull at least every ${PULL_MINUTES_MAX} minutes.`),
        owner: z.string().trim().min(1).max(L.username).nullable(),
        queryTypes: z
            .array(z.enum(INDIAMART_QUERY_TYPES))
            .min(1, 'Pick at least one kind of enquiry.')
            .transform((list) => INDIAMART_QUERY_TYPES.filter((t) => list.includes(t))),
        productMap: z
            .array(z.object({ text: z.string().trim().min(2, 'Type at least 2 characters to match.').max(100), category: z.string().trim().min(1).max(L.option) }))
            .max(PRODUCT_MAP_MAX, `At most ${PRODUCT_MAP_MAX} product rules.`),
    })
    .strict() satisfies z.ZodType<IndiamartSettings, unknown>;

/** The stored settings, with defaults for anything missing or unreadable. */
export function readIndiamartSettings(json: string | null | undefined): IndiamartSettings {
    if (!json) return defaultIndiamartSettings();
    try {
        const parsed = indiamartSettingsSchema.partial().safeParse(JSON.parse(json));
        return parsed.success ? { ...defaultIndiamartSettings(), ...parsed.data } : defaultIndiamartSettings();
    } catch {
        return defaultIndiamartSettings();
    }
}
