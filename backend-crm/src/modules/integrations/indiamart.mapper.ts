import { normalizePhone } from '../../validators/common.js';
import { parseQueryTime, type IndiamartEnquiry } from './indiamart.client.js';
import type { IndiamartQueryType, ProductMapping } from './indiamart.settings.js';

/**
 * An IndiaMART enquiry as a lead (INT-01, Jira CRM-282). Pure: the lead's values, the text for its Description (or for
 * the note on an existing record), and the run log's summary. Values a lead field can't take are dropped from the
 * field by the intake, but every value the buyer sent stays in the Description.
 */

/** The Lead Source of the leads IndiaMART creates (a system option of shared_lead_source). */
export const INDIAMART_LEAD_SOURCE = 'IndiaMART';
/** IndiaMART's own placeholder when the buyer gave no name. */
export const FALLBACK_NAME = 'IndiaMART Buyer';

export interface MappedLead {
    name: string;
    mobile?: string;
    otherPhone?: string;
    emails: string[];
    organizationName?: string;
    primaryAddress?: string;
    primaryCity?: string;
    primaryState?: string;
    primaryPostalCode?: string;
    primaryCountry?: string;
    productCategory: string[];
    description: string;
}

export interface MappedEnquiry {
    externalId: string;
    receivedAt: Date | null;
    kind: string | null;
    senderName: string | null;
    /** Product or subject, for the run log and the note's subject. */
    summary: string;
    lead: MappedLead;
}

/** One enquiry of each kind, for the Description's first line. */
const KIND_NAMES: Readonly<Record<IndiamartQueryType, string>> = {
    W: 'direct enquiry',
    B: 'buy-lead',
    P: 'phone call (PNS)',
    WA: 'WhatsApp enquiry',
    BIZ: 'catalog view',
};

const clean = (value: string | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim();

/** IndiaMART may send escape sequences as text (`\n`, `\t`): shown as line breaks and spaces. */
export function cleanMessage(value: string | undefined): string {
    return (value ?? '')
        .replace(/\\r\\n|\\n|\\r/g, '\n')
        .replace(/\\t/g, ' ')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .trim();
}

/** The Product Category of an enquiry: the first rule whose text appears in its product, category or subject. */
export function productCategoryOf(e: IndiamartEnquiry, rules: readonly ProductMapping[], activeCategories: ReadonlySet<string>): string | null {
    const haystack = [e.QUERY_PRODUCT_NAME, e.QUERY_MCAT_NAME, e.SUBJECT].map((v) => clean(v).toLowerCase()).join(' | ');
    for (const rule of rules) {
        if (activeCategories.has(rule.category) && haystack.includes(rule.text.toLowerCase())) return rule.category;
    }
    // A product named exactly like a category.
    for (const name of [e.QUERY_PRODUCT_NAME, e.QUERY_MCAT_NAME]) {
        const hit = [...activeCategories].find((c) => c.toLowerCase() === clean(name).toLowerCase());
        if (hit) return hit;
    }
    return null;
}

const phoneOf = (value: string | undefined): string | undefined => {
    const v = clean(value);
    if (!v) return undefined;
    const normalized = normalizePhone(v);
    return typeof normalized === 'string' && normalized ? normalized : undefined;
};

export function mapEnquiry(e: IndiamartEnquiry, rules: readonly ProductMapping[], activeCategories: ReadonlySet<string>): MappedEnquiry {
    const kind = clean(e.QUERY_TYPE) || null;
    const kindName = kind && kind in KIND_NAMES ? KIND_NAMES[kind as IndiamartQueryType] : 'enquiry';
    const product = clean(e.QUERY_PRODUCT_NAME);
    const subject = clean(e.SUBJECT);
    const summary = (product || subject || clean(e.QUERY_MCAT_NAME) || 'Enquiry').slice(0, 300);
    const name = clean(e.SENDER_NAME) || FALLBACK_NAME;
    const category = productCategoryOf(e, rules, activeCategories);

    const mobile = phoneOf(e.SENDER_MOBILE);
    const otherPhone = [e.SENDER_MOBILE_ALT, e.SENDER_PHONE, e.SENDER_PHONE_ALT].map(phoneOf).find((p) => p && p !== mobile);
    const emails = [...new Set([e.SENDER_EMAIL, e.SENDER_EMAIL_ALT].map((v) => clean(v).toLowerCase()).filter(Boolean))];

    const lines: string[] = [];
    lines.push(`IndiaMART ${kindName}${clean(e.QUERY_TIME) ? `, received ${clean(e.QUERY_TIME)} IST` : ''}.`);
    if (product) lines.push(`Product: ${product}`);
    if (clean(e.QUERY_MCAT_NAME) && clean(e.QUERY_MCAT_NAME) !== product) lines.push(`IndiaMART category: ${clean(e.QUERY_MCAT_NAME)}`);
    if (subject && subject !== product) lines.push(`Subject: ${subject}`);
    if (clean(e.CALL_DURATION)) lines.push(`Call duration: ${clean(e.CALL_DURATION)} s`);
    const message = cleanMessage(e.QUERY_MESSAGE);
    if (message) lines.push('', 'Message:', message);
    const buyer = [
        ['Name', clean(e.SENDER_NAME)],
        ['Company', clean(e.SENDER_COMPANY)],
        ['Mobile', clean(e.SENDER_MOBILE)],
        ['Other mobile', clean(e.SENDER_MOBILE_ALT)],
        ['Phone', [clean(e.SENDER_PHONE), clean(e.SENDER_PHONE_ALT)].filter(Boolean).join(', ')],
        ['Email', emails.join(', ')],
        ['Address', [clean(e.SENDER_ADDRESS), clean(e.SENDER_CITY), clean(e.SENDER_STATE), clean(e.SENDER_PINCODE), clean(e.SENDER_COUNTRY_ISO)].filter(Boolean).join(', ')],
    ].filter(([, v]) => v);
    if (buyer.length) lines.push('', 'Buyer:', ...buyer.map(([k, v]) => `${k}: ${v}`));
    lines.push('', `IndiaMART query id: ${e.UNIQUE_QUERY_ID}`);

    return {
        externalId: e.UNIQUE_QUERY_ID,
        receivedAt: parseQueryTime(e.QUERY_TIME),
        kind,
        senderName: clean(e.SENDER_NAME).slice(0, 150) || null,
        summary,
        lead: {
            name,
            mobile,
            otherPhone,
            emails,
            organizationName: clean(e.SENDER_COMPANY) || undefined,
            primaryAddress: clean(e.SENDER_ADDRESS) || undefined,
            primaryCity: clean(e.SENDER_CITY) || undefined,
            primaryState: clean(e.SENDER_STATE) || undefined,
            primaryPostalCode: clean(e.SENDER_PINCODE) || undefined,
            primaryCountry: clean(e.SENDER_COUNTRY_ISO).toUpperCase() || undefined,
            productCategory: category ? [category] : [],
            description: lines.join('\n'),
        },
    };
}
