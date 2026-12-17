import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { EntityCodePrefix } from '../../utils/codeGenerator.js';
import type { SeriesModule } from '../document-series/documentSeries.format.js';
import { joinParts, maskAccount, phoneClauses, type Candidate, type Terms } from './search.terms.js';

/**
 * Global search's searchable fields (Admin › Customization › Global Search, Jira CRM-574): for each module, every
 * built-in field the search can match, how it matches (free text, phone, record number, tax id, number) and which of
 * them are searched until an admin changes it (`on`: exactly the fields searched before the setting existed). The
 * admin's choice (`customization.globalSearch`, search.settings.ts) switches fields on and off and orders them; the
 * fields themselves, and how each one matches, are fixed here.
 *
 * Every field is one users see on the record (CRM-583): a field of the module's form under its Form Builder label, the
 * record number, or a submodule's field (`from`). A column no form shows (the old Opportunity Name, an organization's
 * import-only emails) is not offered. search.catalog.test.ts checks.
 *
 * Every column a free-text search reads must be in the search index (SearchGram, kept by the `<Table>_searchGrams`
 * triggers of migrations 20270319090000 and 20270324090000): search.index.test.ts switches every field on and checks.
 */

/** Result groups in Sales navbar order (leads → opportunities → quotations → organizations → contacts), then the rest. */
export const GLOBAL_SEARCH_CATEGORIES = ['leads', 'opportunities', 'quotations', 'organizations', 'contacts', 'tickets', 'contracts', 'products'] as const;
export type GlobalSearchCategory = (typeof GLOBAL_SEARCH_CATEGORIES)[number];

export const isGlobalSearchCategory = (value: unknown): value is GlobalSearchCategory =>
    typeof value === 'string' && (GLOBAL_SEARCH_CATEGORIES as readonly string[]).includes(value);

/** Tables with a search index (SearchGram `entity`) and a custom field copy (CustomFieldValue `entity`). */
export type SearchEntity = 'Lead' | 'Opportunity' | 'Quotation' | 'Organization' | 'Contact' | 'Ticket' | 'Contract' | 'Product';

/**
 * How a field matches, shown on the admin page: free text and emails by any part of them, phones by a complete number
 * or 3+ digits, record numbers while Document Series shows them, tax ids by a 5+ character token (a GST Number also by
 * its start, and by the PAN in it), numbers (invoice, serial, account, HSN) by text or digits.
 */
export const SEARCH_FIELD_KINDS = ['text', 'email', 'phone', 'recordNumber', 'taxId', 'number'] as const;
export type SearchFieldKind = (typeof SEARCH_FIELD_KINDS)[number];

/** One search: the text, and whether the module's record numbers are shown (an admin-added Document Series). */
export interface FieldContext {
    t: Terms;
    shown: boolean;
}

type Where = Record<string, unknown>;
type Row = Record<string, unknown>;

/** A field's label: its Form Builder label when the module has that built-in field, else the fallback. */
export type LabelOf = (formKey: string | null, fallback: string) => string;

export interface SearchFieldSpec {
    /** Key in the setting (a column name, or a name for a field over several columns / a related table). */
    key: string;
    label: string;
    /** The Form Builder field whose label names it (null: always `label`). */
    formKey: string | null;
    kind: SearchFieldKind;
    /** Where the field is when it isn't on the module's own form (a submodule's field), for the admin page. */
    from?: string;
    /** A record number of another module's Document Series (a sub-opportunity's), shown per that series, not the module's. */
    series?: SeriesModule;
    /** Searched in the built-in setting (the fields searched before the setting existed). */
    on: boolean;
    /** OR clauses of the module's `where` for one search (none when this kind of text doesn't search the field). */
    where(ctx: FieldContext): Where[];
    /** The values a result may show as its match (label, value). */
    values(row: Row, labelOf: LabelOf, ctx: FieldContext): Candidate[];
    /** The value as a result title / subtitle part; fields without one can't be picked as a title. */
    display?: (row: Row, ctx: FieldContext) => string | null;
    /**
     * A field over several Form Builder fields (Phone 3, 4 and 5): their keys, and the same field over only some of
     * them, for a form that deleted the others (CRM-597).
     */
    parts?: { formKeys: readonly string[]; narrow(formKeys: readonly string[]): SearchFieldSpec };
}

export interface SearchModuleSpec {
    category: GlobalSearchCategory;
    entity: SearchEntity;
    series: SeriesModule;
    /** Singular name ("Lead"), for the admin page. */
    singular: string;
    /** The module's searchable built-in fields, in their built-in order (the match shown first comes first). */
    fields: SearchFieldSpec[];
    /** Display rows of the matches, most recently updated first; `withCustom` also reads `customDataJson`. */
    find(where: Where, page: { skip: number; take: number }, withCustom: boolean): Promise<Row[]>;
    /** Ids of the matches, most recently updated first (at most `take`). */
    findIds(where: Where, take: number): Promise<{ id: string }[]>;
    /** The built-in title and subtitle of a result. */
    labels(row: Row, shown: boolean): { title: string; subtitle: string };
    /** What the built-in title and subtitle show, for the admin page. */
    builtInLabels: { title: string; subtitle: string };
    meta(row: Row): string | undefined;
    href(id: string): string;
}

const recent = { updatedAt: 'desc' } as const;
const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

interface FieldOptions {
    on?: boolean;
    /** The Form Builder field naming it (default: the column). */
    formKey?: string | null;
}

interface EmailRow {
    email: string;
    isPrimary: boolean;
}

/**
 * Field builders for one module's table: `W` its Prisma where input, `R` its display row, so a column that isn't on
 * both fails to compile.
 */
function fieldKit<W, R>() {
    type Col = Extract<keyof W & keyof R, string>;
    const read = (row: Row, key: string) => str(row[key]);
    const base = (key: string, label: string, kind: SearchFieldKind, options: FieldOptions = {}) => ({
        key,
        label,
        kind,
        on: options.on ?? true,
        formKey: options.formKey === undefined ? key : options.formKey,
    });
    const single = (key: string, label: string, formKey: string | null) => ({
        values: (row: Row, labelOf: LabelOf): Candidate[] => [[labelOf(formKey, label), read(row, key)]],
        display: (row: Row) => read(row, key),
    });
    const contains = (key: string, label: string, kind: 'text' | 'email', options?: FieldOptions): SearchFieldSpec => {
        const spec = base(key, label, kind, options);
        return { ...spec, ...single(key, label, spec.formKey), where: ({ t }) => (t.text ? [{ [key]: { contains: t.q } }] : []) };
    };
    return {
        /** Free text: any part of the value. */
        text(key: Col, label: string, options?: FieldOptions): SearchFieldSpec {
            return contains(key, label, 'text', options);
        },

        /** One email address column: any part of it. */
        email(key: Col, label: string, options?: FieldOptions): SearchFieldSpec {
            return contains(key, label, 'email', options);
        },

        /** Every address of the record's email list (EntityEmail), the primary one as its title / subtitle value. */
        emails(relation: Col, label: string, options?: FieldOptions): SearchFieldSpec {
            const spec = base(relation, label, 'email', options);
            const list = (row: Row) => (Array.isArray(row[relation]) ? (row[relation] as EmailRow[]) : []);
            return {
                ...spec,
                where: ({ t }) => (t.text ? [{ [relation]: { some: { email: { contains: t.q } } } }] : []),
                values: (row, labelOf) => list(row).map((e): Candidate => [labelOf(spec.formKey, label), e.email]),
                display: (row) => {
                    const emails = list(row);
                    return (emails.find((e) => e.isPrimary) ?? emails[0])?.email ?? null;
                },
            };
        },

        /** Phone columns: a complete number (any format, with or without +91) or a part of 3+ digits. */
        phones(keys: readonly Col[], label: string, options?: FieldOptions & { key?: string; labels?: string[] }): SearchFieldSpec {
            const spec = base(options?.key ?? keys[0], label, 'phone', { formKey: keys.length === 1 ? keys[0] : null, ...options });
            const labelFor = (labelOf: LabelOf, index: number) => (keys.length === 1 ? labelOf(spec.formKey, label) : labelOf(keys[index], options?.labels?.[index] ?? label));
            const field: SearchFieldSpec = {
                ...spec,
                where: ({ t }) => phoneClauses(t, keys) as Where[],
                values: (row, labelOf) => keys.map((key, i): Candidate => [labelFor(labelOf, i), read(row, key)]),
                display: (row) => keys.map((key) => read(row, key)).find(Boolean) ?? null,
            };
            if (keys.length === 1) return field;
            const labels = keys.map((key, i) => options?.labels?.[i] ?? key);
            return {
                ...field,
                parts: {
                    formKeys: keys,
                    // Same setting key, so the admin's on / off and order stay with it.
                    narrow: (kept) => {
                        const picked = keys.flatMap((key, i) => (kept.includes(key) ? [{ key, label: labels[i] }] : []));
                        const narrowed = this.phones(
                            picked.map((p) => p.key),
                            joinLabels(picked.map((p) => p.label)),
                            { ...options, key: spec.key, labels: picked.map((p) => p.label) },
                        );
                        return picked.length === 1 ? { ...narrowed, key: spec.key, formKey: picked[0].key } : narrowed;
                    },
                },
            };
        },

        /**
         * The record number (Document Series): only while the module's numbers are shown (hidden numbers are not
         * searchable either). A legacy code (`OPP-0042`) searches only its own module's numbers, by their start.
         */
        recordNumber(key: Col, label: string, prefix: EntityCodePrefix): SearchFieldSpec {
            return {
                ...base(key, label, 'recordNumber', { formKey: null }),
                where: ({ t, shown }) => {
                    if (!shown) return [];
                    if (t.code) return t.code.prefix === prefix ? [{ [key]: { startsWith: t.code.code } }] : [];
                    return t.text || t.digits ? [{ [key]: { contains: t.q } }] : [];
                },
                values: (row, _labelOf, { shown }) => (shown ? [[label, read(row, key)]] : []),
                display: (row, { shown }) => (shown ? read(row, key) : null),
            };
        },

        /** A GST Number: by its start (`27AAACR…`), by the PAN inside it, or by a 5+ character token of free text. */
        gstNumber(key: Col, label: string, options?: FieldOptions): SearchFieldSpec {
            const spec = base(key, label, 'taxId', options);
            return {
                ...spec,
                ...single(key, label, spec.formKey),
                where: ({ t }) => {
                    if (t.gst) return [{ [key]: { startsWith: t.gst } }];
                    if (t.pan) return [{ [key]: { contains: t.pan } }];
                    return t.text && t.token ? [{ [key]: { contains: t.token } }] : [];
                },
            };
        },

        /** A PAN column: a complete PAN exactly, or a 5+ character token of free text. */
        pan(key: Col, label: string, options?: FieldOptions): SearchFieldSpec {
            const spec = base(key, label, 'taxId', options);
            return {
                ...spec,
                ...single(key, label, spec.formKey),
                where: ({ t }) => (t.pan ? [{ [key]: t.pan }] : t.text && t.token ? [{ [key]: { contains: t.token } }] : []),
            };
        },

        /** Another tax / registration id (CIN, TAN, MSME): a 5+ character token of free text. */
        taxToken(key: Col, label: string, options?: FieldOptions): SearchFieldSpec {
            const spec = base(key, label, 'taxId', options);
            return { ...spec, ...single(key, label, spec.formKey), where: ({ t }) => (t.text && t.token ? [{ [key]: { contains: t.token } }] : []) };
        },

        /** A number kept as digits (bank account, HSN): any part of 3+ digits (1+ on the results page). */
        digits(key: Col, label: string, options?: FieldOptions & { mask?: boolean }): SearchFieldSpec {
            const spec = base(key, label, 'number', options);
            const show = options?.mask ? maskAccount : undefined;
            return {
                ...spec,
                where: ({ t }) => (t.digits ? [{ [key]: { contains: t.digits } }] : []),
                values: (row, labelOf) => [[labelOf(spec.formKey, label), read(row, key), show]],
                display: (row) => {
                    const value = read(row, key);
                    return value && show ? show(value) : value;
                },
            };
        },

        /** A number that may hold letters (invoice, Tally serial): free text, or its digits when the text is a number. */
        textOrDigits(key: Col, label: string, options?: FieldOptions): SearchFieldSpec {
            const spec = base(key, label, 'number', options);
            return {
                ...spec,
                ...single(key, label, spec.formKey),
                // Often all digits, which read as a phone number rather than text.
                where: ({ t }) => (t.text ? [{ [key]: { contains: t.q } }] : t.digits ? [{ [key]: { contains: t.digits } }] : []),
            };
        },
    };
}

const emailSelect = { select: { email: true, isPrimary: true }, orderBy: { sortOrder: 'asc' } } as const;

// ── Leads ───────────────────────────────────────────────────────────────────

const LEAD_SELECT = {
    id: true,
    name: true,
    organizationName: true,
    tradeName: true,
    mailingName: true,
    leadCode: true,
    status: true,
    mobile: true,
    otherPhone: true,
    gstNumber: true,
    designation: true,
    department: true,
    primaryCity: true,
    referredBy: true,
    partnerCompany: true,
    emailAddress: emailSelect,
} satisfies Prisma.LeadSelect;
type LeadRow = Prisma.LeadGetPayload<{ select: typeof LEAD_SELECT }>;
const lead = fieldKit<Prisma.LeadWhereInput, LeadRow>();

// ── Opportunities ───────────────────────────────────────────────────────────

const OPPORTUNITY_SELECT = {
    id: true,
    opportunityCode: true,
    organizationName: true,
    contact: true,
    contactNumber: true,
    contactEmail: true,
    salesStage: true,
    invoiceNo: true,
    referredBy: true,
    partnerCompany: true,
    leadGivenBy: true,
    panNumber: true,
    subOpportunities: { where: { isDeleted: false }, select: { subOpportunityCode: true, invoiceNo: true }, orderBy: { sequence: 'asc' } },
} satisfies Prisma.OpportunitySelect;
type OpportunityRow = Prisma.OpportunityGetPayload<{ select: typeof OPPORTUNITY_SELECT }>;
const opportunity = fieldKit<Prisma.OpportunityWhereInput, OpportunityRow>();
const subsOf = (row: Row) => (Array.isArray(row.subOpportunities) ? (row.subOpportunities as OpportunityRow['subOpportunities']) : []);

// ── Quotations ──────────────────────────────────────────────────────────────

const QUOTATION_SELECT = {
    id: true,
    quotationCode: true,
    organizationName: true,
    contact: true,
    preparedFor: true,
    contactEmail: true,
    contactNumber: true,
    gstNumber: true,
    quoteStage: true,
    mailingName: true,
    billingCity: true,
} satisfies Prisma.QuotationSelect;
type QuotationRow = Prisma.QuotationGetPayload<{ select: typeof QUOTATION_SELECT }>;
const quotation = fieldKit<Prisma.QuotationWhereInput, QuotationRow>();

// ── Organizations ───────────────────────────────────────────────────────────

const ORGANIZATION_SELECT = {
    id: true,
    accountCode: true,
    organizationName: true,
    tradeName: true,
    mailingName: true,
    billingCity: true,
    shippingCity: true,
    accountStatus: true,
    sapCodeTallyId: true,
    gstNumber: true,
    panNumber: true,
    cinNo: true,
    tanNumber: true,
    msmeRegnNumber: true,
    accountNo: true,
} satisfies Prisma.OrganizationSelect;
type OrganizationRow = Prisma.OrganizationGetPayload<{ select: typeof ORGANIZATION_SELECT }>;
const organization = fieldKit<Prisma.OrganizationWhereInput, OrganizationRow>();

// ── Contacts ────────────────────────────────────────────────────────────────

const CONTACT_SELECT = {
    id: true,
    contactCode: true,
    name: true,
    organizationName: true,
    designation: true,
    department: true,
    mobile: true,
    officePhone: true,
    phone3: true,
    phone4: true,
    phone5: true,
    emailAddress: emailSelect,
} satisfies Prisma.ContactSelect;
type ContactRow = Prisma.ContactGetPayload<{ select: typeof CONTACT_SELECT }>;
const contact = fieldKit<Prisma.ContactWhereInput, ContactRow>();

// ── Tickets ─────────────────────────────────────────────────────────────────

const TICKET_SELECT = {
    id: true,
    ticketNumber: true,
    ticketSubject: true,
    organizationName: true,
    contact: true,
    contactNumber: true,
    contactEmail: true,
    ticketStatus: true,
    natureOfCall: true,
} satisfies Prisma.TicketSelect;
type TicketRow = Prisma.TicketGetPayload<{ select: typeof TICKET_SELECT }>;
const ticket = fieldKit<Prisma.TicketWhereInput, TicketRow>();

// ── Contracts ───────────────────────────────────────────────────────────────

const CONTRACT_SELECT = {
    id: true,
    contractNumber: true,
    contractTitle: true,
    organizationName: true,
    contact: true,
    opportunity: true,
    tallySerialNo: true,
    invoiceNo: true,
    status: true,
} satisfies Prisma.ContractSelect;
type ContractRow = Prisma.ContractGetPayload<{ select: typeof CONTRACT_SELECT }>;
const contract = fieldKit<Prisma.ContractWhereInput, ContractRow>();

// ── Products ────────────────────────────────────────────────────────────────

const PRODUCT_SELECT = {
    id: true,
    productCode: true,
    productName: true,
    productCategory: true,
    manufacturer: true,
    hsnCode: true,
    contractTitle: true,
    status: true,
} satisfies Prisma.ProductSelect;
type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;
const product = fieldKit<Prisma.ProductWhereInput, ProductRow>();

const off = { on: false } as const;
const withCustom = <S extends object>(select: S, custom: boolean) => ({ ...select, customDataJson: custom });

export const SEARCH_MODULES: Record<GlobalSearchCategory, SearchModuleSpec> = {
    leads: {
        category: 'leads',
        entity: 'Lead',
        series: 'lead',
        singular: 'Lead',
        fields: [
            lead.text('name', 'Name'),
            lead.text('organizationName', 'Organization Name'),
            lead.recordNumber('leadCode', 'Lead No.', 'LD'),
            lead.text('tradeName', 'Trade Name'),
            lead.text('mailingName', 'Mailing Name'),
            lead.emails('emailAddress', 'Email Address'),
            lead.phones(['mobile'], 'Mobile'),
            lead.phones(['otherPhone'], 'Other Phone'),
            lead.gstNumber('gstNumber', 'GST Number'),
            lead.text('designation', 'Designation', off),
            lead.text('department', 'Department', off),
            lead.text('primaryCity', 'City', off),
            lead.text('referredBy', 'Referred By', off),
            lead.text('partnerCompany', 'Partner Company', off),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.lead.findMany({ where: where as Prisma.LeadWhereInput, select: withCustom(LEAD_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.lead.findMany({ where: where as Prisma.LeadWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => ({ title: str(row.name) ?? '', subtitle: joinParts(str(row.organizationName), shown ? str(row.leadCode) : '') }),
        builtInLabels: { title: 'Name', subtitle: 'Organization Name • Lead No.' },
        meta: (row) => str(row.status) ?? undefined,
        href: (id) => `/leads/${id}`,
    },

    opportunities: {
        category: 'opportunities',
        entity: 'Opportunity',
        series: 'opportunity',
        singular: 'Opportunity',
        fields: [
            opportunity.recordNumber('opportunityCode', 'Opportunity No.', 'OPP'),
            opportunity.text('organizationName', 'Organization name'),
            opportunity.text('contact', 'Contact'),
            opportunity.phones(['contactNumber'], 'Contact Number'),
            opportunity.email('contactEmail', 'Contact Email'),
            opportunity.textOrDigits('invoiceNo', 'Invoice No'),
            // A sub-opportunity's number (`OPP-0042-S1`) and Invoice No (CRM-474) find its opportunity, with the match.
            {
                key: 'subOpportunityCode',
                label: 'Sub-opportunity No.',
                formKey: null,
                from: 'Sub-opportunities',
                kind: 'recordNumber',
                series: 'subOpportunity',
                on: true,
                where: ({ t, shown }) =>
                    shown && (t.text || t.digits) ? [{ subOpportunities: { some: { isDeleted: false, subOpportunityCode: { contains: t.q } } } }] : [],
                values: (row) => subsOf(row).map((sub): Candidate => ['Sub-opportunity', sub.subOpportunityCode]),
            },
            {
                key: 'subInvoiceNo',
                label: 'Sub-opportunity Invoice No',
                formKey: null,
                from: 'Sub-opportunities',
                kind: 'number',
                on: true,
                where: ({ t }) => {
                    const text = t.text ? t.q : t.digits;
                    return text ? [{ subOpportunities: { some: { isDeleted: false, invoiceNo: { contains: text } } } }] : [];
                },
                values: (row, labelOf) =>
                    subsOf(row).map((sub): Candidate => [labelOf('invoiceNo', 'Invoice No'), sub.invoiceNo ?? '', (value) => `${value} (${sub.subOpportunityCode})`]),
            },
            opportunity.text('referredBy', 'Referred By', off),
            opportunity.text('partnerCompany', 'Partner Company', off),
            opportunity.text('leadGivenBy', 'Lead Given By', off),
            opportunity.pan('panNumber', 'PAN Number', off),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.opportunity.findMany({ where: where as Prisma.OpportunityWhereInput, select: withCustom(OPPORTUNITY_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.opportunity.findMany({ where: where as Prisma.OpportunityWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => {
            const org = str(row.organizationName);
            const person = str(row.contact);
            return shown
                ? { title: str(row.opportunityCode) ?? '', subtitle: joinParts(org, person) }
                : { title: org || person || '', subtitle: org ? (person ?? '') : '' };
        },
        builtInLabels: { title: 'Opportunity No. (Organization Name while numbers are hidden)', subtitle: 'Organization Name • Contact' },
        meta: (row) => str(row.salesStage) ?? undefined,
        href: (id) => `/opportunities/${id}`,
    },

    quotations: {
        category: 'quotations',
        entity: 'Quotation',
        series: 'quotation',
        singular: 'Quotation',
        fields: [
            quotation.recordNumber('quotationCode', 'Quotation No.', 'QT'),
            quotation.text('organizationName', 'Organization Name'),
            quotation.text('contact', 'Contact'),
            quotation.text('preparedFor', 'Prepared For'),
            quotation.email('contactEmail', 'Contact Email'),
            quotation.phones(['contactNumber'], 'Contact Number'),
            quotation.gstNumber('gstNumber', 'GST Number'),
            quotation.text('mailingName', 'Mailing Name', off),
            quotation.text('billingCity', 'Billing City', { ...off, formKey: null }),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.quotation.findMany({ where: where as Prisma.QuotationWhereInput, select: withCustom(QUOTATION_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.quotation.findMany({ where: where as Prisma.QuotationWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => {
            const org = str(row.organizationName);
            const person = str(row.contact);
            return shown
                ? { title: str(row.quotationCode) ?? '', subtitle: joinParts(org, person) }
                : { title: org || person || '', subtitle: org ? (person ?? '') : '' };
        },
        builtInLabels: { title: 'Quotation No. (Organization Name while numbers are hidden)', subtitle: 'Organization Name • Contact' },
        meta: (row) => str(row.quoteStage) ?? undefined,
        href: (id) => `/quotations/${id}`,
    },

    organizations: {
        category: 'organizations',
        entity: 'Organization',
        series: 'organization',
        singular: 'Organization',
        fields: [
            organization.text('organizationName', 'Organization Name'),
            organization.text('tradeName', 'Trade Name'),
            organization.text('billingCity', 'Billing City', { formKey: null }),
            organization.recordNumber('accountCode', 'Organization No.', 'ORG'),
            organization.pan('panNumber', 'PAN Number'),
            organization.gstNumber('gstNumber', 'GST Number'),
            organization.digits('accountNo', 'Account No', { mask: true }),
            organization.taxToken('cinNo', 'CIN No'),
            organization.text('mailingName', 'Mailing Name'),
            organization.text('sapCodeTallyId', 'SAP Code / Tally ID'),
            organization.text('shippingCity', 'Shipping City', { ...off, formKey: null }),
            organization.taxToken('tanNumber', 'TAN Number', off),
            organization.taxToken('msmeRegnNumber', 'MSME Regn. Number', off),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.organization.findMany({ where: where as Prisma.OrganizationWhereInput, select: withCustom(ORGANIZATION_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.organization.findMany({ where: where as Prisma.OrganizationWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => {
            const name = str(row.organizationName) ?? '';
            const trade = str(row.tradeName);
            return { title: name, subtitle: joinParts(trade && trade !== name ? trade : '', str(row.billingCity), shown ? str(row.accountCode) : '') };
        },
        builtInLabels: { title: 'Organization Name', subtitle: 'Trade Name • Billing City • Organization No.' },
        meta: (row) => str(row.accountStatus) ?? undefined,
        href: (id) => `/organizations/${id}`,
    },

    contacts: {
        category: 'contacts',
        entity: 'Contact',
        series: 'contact',
        singular: 'Contact',
        fields: [
            contact.text('name', 'Name'),
            contact.text('organizationName', 'Organization Name'),
            contact.recordNumber('contactCode', 'Contact No.', 'CON'),
            contact.phones(['mobile'], 'Mobile'),
            contact.phones(['officePhone'], 'Office Phone'),
            contact.phones(['phone3', 'phone4', 'phone5'], 'Phone 3, 4 and 5', { key: 'otherPhones', labels: ['Phone 3', 'Phone 4', 'Phone 5'] }),
            contact.emails('emailAddress', 'Email Address'),
            contact.text('designation', 'Designation', off),
            contact.text('department', 'Department', off),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.contact.findMany({ where: where as Prisma.ContactWhereInput, select: withCustom(CONTACT_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.contact.findMany({ where: where as Prisma.ContactWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => {
            const emails = Array.isArray(row.emailAddress) ? (row.emailAddress as EmailRow[]) : [];
            const email = (emails.find((e) => e.isPrimary) ?? emails[0])?.email;
            return { title: str(row.name) ?? '', subtitle: joinParts(email, str(row.organizationName), shown ? str(row.contactCode) : '') };
        },
        builtInLabels: { title: 'Name', subtitle: 'Primary Email • Organization Name • Contact No.' },
        meta: (row) => str(row.designation) ?? undefined,
        href: (id) => `/contacts/${id}`,
    },

    tickets: {
        category: 'tickets',
        entity: 'Ticket',
        series: 'ticket',
        singular: 'Ticket',
        fields: [
            ticket.recordNumber('ticketNumber', 'Ticket No.', 'TKT'),
            ticket.text('ticketSubject', 'Ticket Subject'),
            ticket.text('organizationName', 'Organization Name'),
            ticket.text('contact', 'Contact'),
            ticket.phones(['contactNumber'], 'Contact Number'),
            ticket.email('contactEmail', 'Contact Email'),
            ticket.text('natureOfCall', 'Nature Of Call', off),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.ticket.findMany({ where: where as Prisma.TicketWhereInput, select: withCustom(TICKET_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.ticket.findMany({ where: where as Prisma.TicketWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => {
            const subject = str(row.ticketSubject);
            const org = str(row.organizationName);
            return shown
                ? { title: str(row.ticketNumber) ?? '', subtitle: joinParts(subject, org) }
                : { title: subject || org || '', subtitle: subject ? (org ?? '') : '' };
        },
        builtInLabels: { title: 'Ticket No. (Ticket Subject while numbers are hidden)', subtitle: 'Ticket Subject • Organization Name' },
        meta: (row) => str(row.ticketStatus) ?? undefined,
        href: (id) => `/tickets/${id}`,
    },

    contracts: {
        category: 'contracts',
        entity: 'Contract',
        series: 'contract',
        singular: 'Contract',
        fields: [
            contract.recordNumber('contractNumber', 'Contract No.', 'CTR'),
            contract.text('contractTitle', 'Contract Title'),
            contract.text('organizationName', 'Organization Name'),
            contract.text('contact', 'Contact Person'),
            contract.text('opportunity', 'Opportunity'),
            contract.textOrDigits('tallySerialNo', 'Tally Serial No'),
            contract.textOrDigits('invoiceNo', 'Invoice No'),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.contract.findMany({ where: where as Prisma.ContractWhereInput, select: withCustom(CONTRACT_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.contract.findMany({ where: where as Prisma.ContractWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => {
            const title = str(row.contractTitle) ?? '';
            const org = str(row.organizationName) ?? '';
            return shown ? { title: str(row.contractNumber) ?? '', subtitle: joinParts(title, org) } : { title, subtitle: org };
        },
        builtInLabels: { title: 'Contract No. (Contract Title while numbers are hidden)', subtitle: 'Contract Title • Organization Name' },
        meta: (row) => str(row.status) ?? undefined,
        href: (id) => `/contracts/${id}`,
    },

    products: {
        category: 'products',
        entity: 'Product',
        series: 'product',
        singular: 'Product',
        fields: [
            product.text('productName', 'Product Name'),
            product.recordNumber('productCode', 'Product No.', 'PRD'),
            product.text('productCategory', 'Product Category'),
            product.text('manufacturer', 'Manufacturer'),
            product.digits('hsnCode', 'HSN Code'),
            product.text('contractTitle', 'Contract Title', off),
        ],
        find: (where, { skip, take }, custom) =>
            prisma.product.findMany({ where: where as Prisma.ProductWhereInput, select: withCustom(PRODUCT_SELECT, custom), orderBy: recent, skip, take }),
        findIds: (where, take) => prisma.product.findMany({ where: where as Prisma.ProductWhereInput, select: { id: true }, orderBy: recent, take }),
        labels: (row, shown) => ({ title: str(row.productName) ?? '', subtitle: joinParts(shown ? str(row.productCode) : '', str(row.productCategory)) }),
        builtInLabels: { title: 'Product Name', subtitle: 'Product No. • Product Category' },
        // Products carry a Status (Active / Inactive) instead of an isActive flag.
        meta: (row) => (row.status === 'Active' ? undefined : (str(row.status) ?? undefined)),
        href: (id) => `/products/${id}`,
    },
};

/** A module's built-in field by its setting key. */
export function findSearchField(category: GlobalSearchCategory, key: string): SearchFieldSpec | undefined {
    return SEARCH_MODULES[category].fields.find((field) => field.key === key);
}

/**
 * "Phone 3", "Phone 4", "Phone 5" → "Phone 3, 4 and 5": labels that share their first word name it once; others are
 * listed whole ("Mobile and Office Phone").
 */
export function joinLabels(labels: readonly string[]): string {
    if (labels.length <= 1) return labels[0] ?? '';
    const first = labels[0].split(' ')[0];
    const shared = labels.every((l) => l.startsWith(`${first} `));
    const parts = shared ? labels.map((l, i) => (i === 0 ? l : l.slice(first.length + 1))) : [...labels];
    return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * A built-in field as the module's form has it now (CRM-597): gone when the Form Builder deleted the field it searches
 * (`deleted`: the module's deleted built-in field keys), narrowed to the rest when it searches several and only some
 * were deleted. Fields not named by a form field (`formKey` null: submodule fields, cities) always stay.
 */
export function searchFieldOnForm(field: SearchFieldSpec, deleted: ReadonlySet<string>): SearchFieldSpec | null {
    if (deleted.size === 0) return field;
    if (field.parts) {
        const kept = field.parts.formKeys.filter((key) => !deleted.has(key));
        if (kept.length === 0) return null;
        return kept.length === field.parts.formKeys.length ? field : field.parts.narrow(kept);
    }
    return field.formKey && deleted.has(field.formKey) ? null : field;
}
