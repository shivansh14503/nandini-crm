import { ACTIVITY_REMINDERS, ACTIVITY_STATUSES } from '../activities/activity.schedule.js';
import { DEV_PROJECT_STATUSES, TALLY_RELEASES } from '../development-projects/devProject.constants.js';
import { BUILT_IN_QUOTE_STAGES, QUOTE_STAGE_DESCRIPTION, QUOTE_STAGE_RULES, QUOTE_STAGE_RULE_META_KEY } from '../quotations/quotation.stageOptions.js';
import { MAX_DISCOUNT_OPTIONS } from '../shared/discountBenefit.js';

/**
 * Default dropdown categories / options and built-in form field definitions, seeded by `formConfig.seed.ts`.
 *
 * Option lists mirror frontend-crm/src/types/*.types.ts and frontend-crm/src/components/organizations/constants.ts
 * (the frontend keeps them as fallbacks while the configuration loads). Field definitions mirror the fields the
 * hand-built forms render; `fieldKey` is the React Hook Form name, so overrides apply to the matching control.
 *
 * Yes / No dropdowns (Left Job, Contract Create, Add Document, Commission), the activity Status and Reminder, and the
 * referral and product Status (Active / Inactive) have built-in lists like every other dropdown, but with fixed options
 * (FIXED_OPTION_CATEGORY_KEYS): the API only accepts those values. The organization's Provide Support switch stays a fixed toggle.
 */

/** In Sales navbar order (leads → opportunities → quotations → organizations → contacts), then the other forms. */
export const CRM_MODULES = [
    'leads',
    'opportunities',
    'quotations',
    'organizations',
    'contacts',
    'products',
    'tickets',
    'contracts',
    'development-projects',
    'activities',
    'referrals',
] as const;
export type CrmModuleKey = (typeof CRM_MODULES)[number];

/** Category owners: a module, or `shared` for lists several forms use. */
export const CATEGORY_MODULES = ['shared', ...CRM_MODULES] as const;

export const CUSTOM_FIELD_TYPES = [
    'text',
    'textarea',
    'number',
    'amount',
    'percentage',
    'phone',
    'email',
    'date',
    'select',
    'multiselect',
    'checkbox',
    'uppercase',
    'pincode',
    /** A record of another module (`validationRules.linkModule`), stored as `{ id, label }` (Jira CRM-395). */
    'recordlink',
] as const;
/** Built-in fields can additionally be rendered as lookups or date + time pickers. */
export const FIELD_TYPES = [...CUSTOM_FIELD_TYPES, 'lookup', 'datetime', 'file'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_SIZES = ['xs', 'sm', 'md', 'lg', 'full'] as const;

/** Form tabs per module (ids match each form's `*_FORM_TABS`). Custom fields can be placed on any of them. */
export const MODULE_TABS: Record<CrmModuleKey, { key: string; label: string }[]> = {
    organizations: [
        { key: 'overview', label: 'Overview' },
        { key: 'address', label: 'Address Information' },
        { key: 'tax_bank', label: 'Tax & Bank Details' },
    ],
    contacts: [{ key: 'overview', label: 'Overview' }],
    leads: [
        { key: 'overview', label: 'Overview' },
        { key: 'address', label: 'Address Information' },
    ],
    opportunities: [
        { key: 'basic', label: 'Basic' },
        { key: 'line_items', label: 'Line Items' },
    ],
    quotations: [
        { key: 'overview', label: 'Overview' },
        { key: 'line_items', label: 'Line Items' },
        { key: 'address', label: 'Address Information' },
    ],
    products: [{ key: 'overview', label: 'Overview' }],
    tickets: [{ key: 'overview', label: 'Overview' }],
    contracts: [{ key: 'overview', label: 'Overview' }],
    'development-projects': [{ key: 'overview', label: 'Overview' }],
    activities: [{ key: 'overview', label: 'Overview' }],
    referrals: [{ key: 'overview', label: 'Overview' }],
};

/** `PIPELINE & FOLLOW-UP` → `pipeline_follow_up`. Must match `sectionKeyFromLabel` in the frontend. */
export function sectionKeyFromLabel(label: string): string {
    return label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80);
}

// ── Dropdown categories ──────────────────────────────────────────────────────

export interface DefaultOption {
    value: string;
    label?: string;
    isSystem?: boolean;
    meta?: Record<string, unknown>;
}

export interface DefaultCategory {
    key: string;
    label: string;
    module: (typeof CATEGORY_MODULES)[number];
    description?: string;
    options: (string | DefaultOption)[];
}

/** Marks the listed values as system options (they drive backend logic). */
const withSystem = (values: string[], system: string[]): DefaultOption[] =>
    values.map((value) => ({ value, isSystem: system.includes(value) }));

/**
 * Built-in dropdowns that CRM screens read directly by key, outside the configurable forms (lead conversion,
 * organization quick-create, quotation term templates, lead status logic). They can't be deleted: those screens
 * would silently fall back to their hard-coded lists. Keep in sync with the frontend's `getOptions('…')` /
 * `useDropdownOptions('…')` / `useDropdownOptionMeta('…')` calls.
 */
export const APP_REQUIRED_CATEGORY_KEYS: ReadonlySet<string> = new Set([
    'lead_status',
    'shared_product_category',
    'shared_lead_source',
    'shared_followup_type',
    // Customer Response: one list per module (see CUSTOMER_RESPONSE_CATEGORY_KEYS).
    'lead_customer_response',
    'opportunity_customer_response',
    'activity_customer_response',
    'opportunity_type',
    'opportunity_commission_type',
    'org_nature_of_business',
    'org_type_of_entity',
    'org_customer_type',
    'partner_nature',
    'contact_designation',
    'contact_department',
    'contact_communication_type',
    'quote_terms_template',
    'quote_payment_terms',
    // The calendar filters and the activity drawer read them by key.
    'activity_status',
    'activity_reminder',
    // The Products list pills (one per Status option) and the Status field read it by key.
    'product_status',
    // The product form offers its options as Manufacturer suggestions; saving a product adds a new manufacturer to it.
    'product_manufacturer',
    // Its Service option decides how a line is billed on sub-opportunities (by amount, CRM-614).
    'product_type',
    // The Development Projects list cards and status chips read it by key.
    'dev_project_status',
]);

/**
 * Built-in dropdowns whose options are fixed: the records' API validates the value against exactly these options
 * (Yes / No fields, activity Status and Reminder, referral Status). Admins can reorder them, rename how they read and
 * pick the default, but not add options.
 */
export const FIXED_OPTION_CATEGORY_KEYS: ReadonlySet<string> = new Set([
    // Issuing Company: one option per company of Admin › Company Details (Jira CRM-195), added there, not here.
    'quote_company',
    'shared_left_job',
    'product_contract_create',
    'product_show_tally_serial',
    'product_tally_serial_required',
    'product_multiple_tally_serials',
    // The Discount Policy reads these values (CRM-669).
    'product_max_discount',
    'opportunity_add_document',
    'opportunity_commission',
    'opportunity_commission_type',
    'activity_status',
    'activity_reminder',
    'referral_status',
    'product_status',
    'dev_project_status',
    'dev_project_advance_received',
]);

/**
 * System options of shared_followup_type offered only on Activities: Lead/Opportunity/Convert forms hide them, they
 * can't be the dropdown default, and their APIs refuse them. Mirrors frontend-crm/src/types/activity.types.ts.
 */
export const ACTIVITY_ONLY_FOLLOWUP_TYPES = ['Task', 'Note'] as const;

/**
 * The quotation's Issuing Company dropdown: its options are the companies of Admin › Company Details (principal and
 * branch companies, Jira CRM-195), kept in step by company-settings/company.service.ts.
 */
export const ISSUING_COMPANY_CATEGORY_KEY = 'quote_company';

/** The Followup Type dropdown, shared by Leads, Opportunities and Activities. */
export const FOLLOWUP_TYPE_CATEGORY_KEY = 'shared_followup_type';

/**
 * Customer Response is a deliberate exception to "same field key = same field" (docs/build-plan.md, field rules):
 * Leads, Opportunities and Activities each have their own Customer Response field with its own list, so each can be
 * configured on its own in the Form Builder (lead options set the Rating, opportunity options the Sales Stages they
 * fit). The key stays `customerResponse` on every module (each record keeps its own column); only the list differs.
 * An activity related to a lead / opportunity offers that record's list (the follow-up it logs records it).
 */
export const CUSTOMER_RESPONSE_CATEGORY_KEYS = {
    leads: 'lead_customer_response',
    opportunities: 'opportunity_customer_response',
    activities: 'activity_customer_response',
} as const;

/** The single list all three modules used before the split; start-up seeding splits it (formConfig.seed.ts). */
export const LEGACY_CUSTOMER_RESPONSE_CATEGORY_KEY = 'shared_customer_response';

const yesNo = (first: 'No' | 'Yes'): DefaultOption[] => withSystem(first === 'No' ? ['No', 'Yes'] : ['Yes', 'No'], ['Yes', 'No']);

// Customer Response defaults: the lead Rating rule and the opportunity Sales Stages of each option. Leads and
// Opportunities start from the same values, each in its own list (CUSTOMER_RESPONSE_CATEGORY_KEYS).
const [QUAL, DEMO, QUOTE, NEGO, HOLD, PO, ADVANCE, LOST] = ['Qualification', 'Demo', 'Proposal/Price Quote', 'Negotiation', 'On Hold', 'PO', 'Advance Received', 'Closed Lost'];
const COLD = { rule: 'always', rating: 'Cold' } as const;
interface ResponseDefault {
    value: string;
    ratingRule: Record<string, unknown>;
    /** null = every open stage and Closed Lost (no `opportunityStages` key, so stages added later offer it too). */
    stages: string[] | null;
    noFollowUp?: boolean;
}
const response = (value: string, ratingRule: Record<string, unknown>, stages: string[] | null, extra: { noFollowUp?: boolean } = {}): ResponseDefault => ({
    value,
    ratingRule,
    stages,
    ...extra,
});
const CUSTOMER_RESPONSE_DEFAULTS: ResponseDefault[] = [
    response('Interested', { rule: 'followUpGap', hot: 7, warm: 30 }, [QUAL, DEMO, QUOTE, HOLD, LOST]),
    response('Need More Information', { rule: 'followUpGap', hot: 3, warm: 15 }, [QUAL, DEMO, QUOTE, NEGO, HOLD, PO, ADVANCE, LOST]),
    response('Requested Quotation', { rule: 'daysSinceResponse', hot: 10, warm: 30 }, [QUAL, DEMO, QUOTE, NEGO, LOST]),
    response('Requested Demo', { rule: 'followUpGap', hot: 7, warm: 21 }, [QUAL, DEMO, QUOTE, LOST]),
    response('Under Discussion', { rule: 'daysSinceResponse', hot: 7, warm: 21 }, [QUAL, DEMO, QUOTE, NEGO, HOLD, PO, ADVANCE, LOST]),
    response('Call Back Later', { rule: 'followUpGap', hot: 3, warm: 30 }, null),
    response('Not Interested', COLD, [QUAL, DEMO, QUOTE, NEGO, HOLD, LOST]),
    response('Price Issue', { rule: 'followUpGap', hot: null, warm: 15 }, [QUOTE, NEGO, HOLD, LOST]),
    response('Using Other Software', COLD, [QUAL, DEMO, QUOTE, NEGO, HOLD, LOST]),
    response('No Requirement', COLD, [QUAL, DEMO, HOLD, LOST]),
    response('Requirement in Future', { rule: 'followUpGap', hot: null, warm: 60 }, [QUAL, DEMO, QUOTE, HOLD, LOST]),
    // Unanswered attempts share one counter on leads (lead.unansweredCalls): Hot for 2, Warm up to 4, Cold from the 5th.
    response('No Response', { rule: 'unansweredCalls', hot: 2, warm: 4 }, null),
    response('Wrong Number', COLD, [QUAL, HOLD, LOST]),
    response('Not Reachable', { rule: 'unansweredCalls', hot: 2, warm: 4 }, null),
    response('Do Not Contact', COLD, null, { noFollowUp: true }),
];

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
    // ── Shared ──
    {
        key: 'shared_lead_source',
        label: 'Lead Source',
        module: 'shared',
        description: 'Where a lead, opportunity or organization came from (Leads, Opportunities, Organizations).',
        options: [
            'Client Referral',
            'Website Enquiry',
            'Cold Call',
            'Email Campaign',
            'Exhibition / Trade Show',
            'LinkedIn / Social Media',
            'Partner Referral',
            'Tally Partner Network',
            'Direct Walk-in',
            'Google Search / Ad',
            'Other',
            // System: the starting Field Rules show Referred By for CA / Reference and Partner Company for Partner (CRM-410).
            { value: 'CA', isSystem: true },
            { value: 'Reference', isSystem: true },
            { value: 'Partner', isSystem: true },
            // System: the leads IndiaMART enquiries create (INT-01, modules/integrations/indiamart.mapper.ts).
            { value: 'IndiaMART', isSystem: true },
        ],
    },
    {
        key: 'shared_product_category',
        label: 'Product Category',
        module: 'shared',
        description: 'Product lines (Leads, Opportunities, Products).',
        // The product lines of the Product Catalog sheet (Jira CRM-15) as well as the earlier list.
        options: [
            'Acronis',
            'AMC',
            'Biz Analyst',
            'BizDarpan',
            'Connect 21',
            'CredFlow',
            'CRM',
            'Data Implementation',
            'Data Warehouse',
            'DMS',
            'Dox2U',
            'E-Invoice Module',
            'E-way Bill Module',
            'Garruda ERP',
            'GoEffortless',
            'GST Software',
            'HRMS Software',
            'Livekeeping',
            'MAssist',
            'Tally AMC',
            'Tally Customization',
            'Tally on AWS',
            'Tally On Cloud',
            'Tally Service',
            'Tally Software Service (TSS)',
            'Tally Training',
            'Tally Upgrade',
            'TallyDrive',
            'TallyPrime',
            'TallyPrime On Rent',
            'TallyPrime Server',
            'TallyPrime with WhatsApp',
            'Teramind',
            'TVU',
            'WhatsApp Module',
            'Zoho',
        ],
    },
    {
        key: 'shared_followup_type',
        label: 'Followup Type',
        module: 'shared',
        description: 'How the follow-up or activity happens (Leads, Opportunities, Activities). Task and Note are offered on Activities only.',
        // Option meta: the activity's default length in minutes and its icon (kept on the option, so a rename keeps
        // them). Task and Note are system options: activities give them code-level rules (activity.schedule.ts).
        // `videoMeeting: true` offers the Video meeting field on that type (Calendar Phase 3, P3-1).
        options: [
            { value: 'Call', meta: { durationMinutes: 15, icon: 'call' } },
            { value: 'Meeting', meta: { durationMinutes: 60, icon: 'meeting', videoMeeting: true } },
            { value: 'Demo / Presentation', meta: { durationMinutes: 60, icon: 'presentation', videoMeeting: true } },
            { value: 'Email', meta: { durationMinutes: 0, icon: 'email' } },
            { value: 'WhatsApp', meta: { durationMinutes: 0, icon: 'whatsapp' } },
            { value: 'Site Visit', meta: { durationMinutes: 120, icon: 'visit' } },
            { value: 'Task', isSystem: true, meta: { durationMinutes: 0, icon: 'task' } },
            { value: 'Note', isSystem: true, meta: { icon: 'note' } },
        ],
    },
    {
        key: 'shared_registration_type',
        label: 'Registration Type',
        module: 'shared',
        description: "GST registration of a lead or organization (Leads, Organizations). 'Registered' requires a GST Number.",
        options: withSystem(
            ['Registered', 'Unregistered', 'Composition Scheme', 'Consumer', 'Overseas / Export', 'Special Economic Zone (SEZ)'],
            ['Registered', 'Unregistered'],
        ),
    },
    {
        key: 'shared_left_job',
        label: 'Left Job',
        module: 'shared',
        description: 'Whether the contact has left the organization (Contacts, Tickets). Fixed options: No / Yes.',
        options: yesNo('No'),
    },

    // ── Leads ──
    {
        key: 'lead_customer_response',
        label: 'Customer Response',
        module: 'leads',
        description: 'What the customer said on the last follow-up of a lead. Each option sets the Rating (Rating Rules). Separate from the Opportunities list.',
        // Option meta: `ratingRule` (docs/lead-rating-rules.md 2.3).
        options: CUSTOMER_RESPONSE_DEFAULTS.map((r) => ({ value: r.value, meta: { ratingRule: r.ratingRule } })),
    },
    {
        key: 'lead_status',
        label: 'Status',
        module: 'leads',
        description:
            "'New' is the default and 'Converted' is set by the Convert action. Editing a lead still in 'New' moves it to 'In Process'. Statuses with 'Closes the lead' on mark a lead Lost.",
        options: withSystem(
            ['New', 'In Process', 'Contacted', 'In Discussion', 'Demo Scheduled', 'Proposal Sent', 'Qualified', 'Negotiation', 'Converted', 'Unqualified / Lost'],
            ['New', 'In Process', 'Converted'],
        ).map((o) => (o.value === 'Unqualified / Lost' ? { ...o, meta: { closesLead: true } } : o)),
    },
    // Lead Type is how the lead came in. Hot / Warm / Cold is the lead's Rating (`Lead.rating`, set by the system).
    { key: 'lead_type', label: 'Lead Type', module: 'leads', options: ['Inbound', 'Outbound', 'Marketing'] },
    {
        key: 'lead_designation',
        label: 'Designation',
        module: 'leads',
        options: [
            'Managing Director / MD',
            'Director / Partner',
            'Chief Executive Officer (CEO)',
            'Chief Financial Officer (CFO)',
            'Purchase Head / Manager',
            'Accounts & Finance Head',
            'IT Manager / Systems Head',
            'Sales & Marketing Head',
            'Operations Manager',
            'Proprietor / Owner',
            'Senior Accountant',
            'Other',
        ],
    },
    {
        key: 'lead_department',
        label: 'Department',
        module: 'leads',
        options: [
            'Executive Management',
            'Procurement & Purchase',
            'Finance & Accounts',
            'Information Technology (IT)',
            'Sales & Marketing',
            'Operations',
            'Human Resources (HR)',
            'Administration',
            'Other',
        ],
    },
    {
        key: 'lead_turnover',
        label: 'Turnover',
        module: 'leads',
        options: [
            'Below ₹25 Lakhs',
            '₹25 Lakhs – ₹1 Cr',
            '₹1 Cr – ₹1.5 Cr',
            '₹1.5 Cr – ₹5 Cr',
            '₹5 Cr – ₹25 Cr',
            '₹25 Cr – ₹100 Cr',
            'Above ₹100 Cr',
        ],
    },
    {
        key: 'lead_employee_range',
        label: 'No of Employee',
        module: 'leads',
        options: ['1 – 10 Staff Members', '11 – 50 Staff Members', '51 – 200 Staff Members', '201 – 500 Staff Members', '500+ Staff Members'],
    },

    // ── Organizations ──
    {
        key: 'org_nature_of_business',
        label: 'Nature of Business',
        module: 'organizations',
        options: [
            'Agriculture & Food Processing',
            'Apparel & Textiles',
            'Association / Society / NGO / Trust',
            'Automobile & Auto Components',
            'Biotechnology & Pharmaceuticals',
            'CA Firm / Accounting & Taxation',
            'Chemicals',
            'Communications & Telecommunications',
            'Construction & Real Estate',
            'Consulting & Professional Services',
            'Distributor / Trading / Wholesale',
            'E-commerce / Online Business',
            'Education & Training',
            'Electronics & Electricals',
            'Energy & Utilities',
            'Engineering',
            'Entertainment & Recreation',
            'Environmental Services',
            'Finance & Banking',
            'Government / Public Sector',
            'Healthcare & Medical',
            'Hospitality / Hotel / Restaurant',
            'Import / Export',
            'Insurance',
            'Jewellery & Gems',
            'Logistics & Warehousing',
            'Machinery & Industrial Equipment',
            'Manufacturing',
            'Media / Advertising / Marketing',
            'Printing / Packaging / Publishing',
            'Retail',
            'Technology / IT & Software',
            'Transportation & Logistics',
        ],
    },
    {
        key: 'org_account_status',
        label: 'Account Status',
        module: 'organizations',
        description: "'Active' / 'Inactive' drive bulk status changes and the inactivity-reason prompt.",
        options: withSystem(['Active', 'Inactive'], ['Active', 'Inactive']),
    },
    {
        key: 'org_type_of_entity',
        label: 'Type of Entity',
        module: 'organizations',
        options: [
            'Association',
            'Government',
            'HUF',
            'LLP',
            'NGO',
            'Partnership',
            'Private Limited',
            'Proprietorship',
            'PSU',
            'Public Limited',
            'RWA',
            'Section 8 Company',
            'Society',
            'Trust',
        ],
    },
    {
        key: 'org_customer_type',
        label: 'Customer Type',
        module: 'organizations',
        options: ['BMW', 'CEAT', 'End User', 'GAIA', 'IFFCO', 'Luxottica', 'Partner', 'Samsung', 'Usha', 'Valvoline', 'ValvolineSFDC'],
    },
    {
        key: 'org_annual_turnover',
        label: 'Annual Turnover',
        module: 'organizations',
        options: ['Less than 1.5 crore', '1.5 crore to 5 crore', '5 crore to 10 crore', 'Greater than 10 crore'],
    },
    {
        key: 'org_employee_count',
        label: 'Number of Employees',
        module: 'organizations',
        options: ['Less than 20', '21 To 50', '51 To 100', '101 To 250', '251 To 500', '501 To 1000', '1001 & Above'],
    },
    // Organizations' Lead Source (leadSource) and Registration Type share the lead form's dropdowns
    // ('shared_lead_source', 'shared_registration_type').
    {
        key: 'org_account_type',
        label: 'Bank Account Type',
        module: 'organizations',
        options: ['Current Account', 'Savings Account', 'Cash Credit (CC)', 'Overdraft (OD)', 'Escrow Account', 'Other'],
    },

    // ── Contacts ──
    {
        key: 'contact_designation',
        label: 'Designation',
        module: 'contacts',
        options: [
            'Managing Director / MD',
            'Director / Partner',
            'Chief Executive Officer (CEO)',
            'Chief Financial Officer (CFO)',
            'Chief Technology Officer (CTO)',
            'General Manager (GM)',
            'Vice President (VP)',
            'Purchase Head / Manager',
            'Accounts & Finance Head',
            'IT Manager / Systems Head',
            'Sales & Marketing Head',
            'Operations Manager',
            'Senior Executive',
            'Consultant / Advisor',
            'Proprietor / Owner',
            'Other',
        ],
    },
    {
        key: 'contact_department',
        label: 'Department',
        module: 'contacts',
        options: [
            'Executive Management',
            'Procurement & Purchase',
            'Finance & Accounts',
            'Information Technology (IT)',
            'Sales & Business Development',
            'Operations & Supply Chain',
            'Marketing & PR',
            'Human Resources (HR)',
            'Customer Support & Service',
            'Legal & Compliance',
            'Administration',
            'Other',
        ],
    },
    { key: 'contact_communication_type', label: 'Communication Type', module: 'contacts', options: ['Call', 'Email', 'Meeting', 'WhatsApp'] },

    // ── Opportunities ──
    {
        key: 'opportunity_customer_response',
        label: 'Customer Response',
        module: 'opportunities',
        description: 'What the customer said on the last follow-up of an opportunity. Each option lists the Sales Stages it fits (Response Rules). Separate from the Leads list.',
        // Option meta: `opportunityStages` (none = every open stage and Closed Lost) and `noFollowUp` (the next follow-up is cleared).
        // See opportunity.followUp.ts.
        options: CUSTOMER_RESPONSE_DEFAULTS.map((r) => ({
            value: r.value,
            ...(r.stages || r.noFollowUp ? { meta: { ...(r.stages ? { opportunityStages: r.stages } : {}), ...(r.noFollowUp ? { noFollowUp: true } : {}) } } : {}),
        })),
    },
    {
        key: 'opportunity_sales_stage',
        label: 'Sales Stage',
        module: 'opportunities',
        description:
            "A quotation sets 'Proposal/Price Quote'; 'Closed Won' / 'Closed Lost' close the deal; 'PO' needs a document; 'Approval Pending' is a Closed Won deal waiting for approval. Negotiation / On Hold / Closed Won / Closed Lost move the quotations to Negotiation / On Hold / Confirmed / Closed Lost.",
        options: withSystem(
            ['Qualification', 'Demo', 'Proposal/Price Quote', 'Negotiation', 'On Hold', 'Closed Won', 'Closed Lost', 'PO', 'Advance Received', 'Approval Pending'],
            // Advance Received (with PO and Closed Won) offers "Create Development Project" (CRM-315).
            ['Proposal/Price Quote', 'Negotiation', 'On Hold', 'Closed Won', 'Closed Lost', 'PO', 'Advance Received', 'Approval Pending'],
        ),
    },
    {
        key: 'opportunity_type',
        label: 'Type',
        module: 'opportunities',
        options: ['Existing Business', 'New Business', 'Upgrade / Renewal', 'Add-on Module', 'Cloud Migration', 'Customization & Training'],
    },
    {
        key: 'opportunity_commission',
        label: 'Commission',
        module: 'opportunities',
        description: 'Whether the opportunity pays a commission; Yes asks for the Commission Amount. Fixed options: No / Yes.',
        options: yesNo('No'),
    },
    {
        key: 'opportunity_commission_type',
        label: 'Commission Type',
        module: 'opportunities',
        description: 'Who the commission is paid to, filled in from the Commission Amount by the Field Rules (Self up to 1,000, Other above it, which asks for bank details). Fixed options: Self / Other.',
        options: withSystem(['Self', 'Other'], ['Self', 'Other']),
    },
    { key: 'opportunity_add_document', label: 'Add Document', module: 'opportunities', description: 'Fixed options: No / Yes.', options: yesNo('No') },

    // ── Quotations ──
    {
        key: 'quote_stage',
        label: 'Quote Stage',
        module: 'quotations',
        description: QUOTE_STAGE_DESCRIPTION,
        // Not locked (CRM-239): an admin may rename, delete and add options. The stage rules find each built-in
        // option by its `quoteStageRule`, which stays with it when renamed (quotation.stageRules.ts).
        options: QUOTE_STAGE_RULES.map((rule) => ({ value: BUILT_IN_QUOTE_STAGES[rule], meta: { [QUOTE_STAGE_RULE_META_KEY]: rule } })),
    },
    { key: 'quote_company', label: 'Issuing Company', module: 'quotations', options: ['Nandini Infosystems', 'Nandini Infosys Pvt. Ltd.'] },
    {
        key: 'quote_validation_period',
        label: 'Validation Period',
        module: 'quotations',
        description: 'Use the form "<n> Days" so Valid Until can be calculated.',
        options: ['7 Days', '15 Days', '30 Days', '45 Days', '60 Days', '90 Days'],
    },
    {
        key: 'quote_terms_template',
        label: 'Terms & Condition Template',
        module: 'quotations',
        description: "Each option's description pre-fills the Terms & Condition Description.",
        options: [
            {
                value: 'Standard Terms & Conditions',
                meta: {
                    description:
                        '1. Prices are subject to applicable GST taxes unless indicated otherwise.\n2. Payment terms as agreed upon quotation confirmation.\n3. Software license keys will be electronically delivered within 24-48 business hours after realization of payment.',
                },
            },
            {
                value: 'Software Licensing Terms',
                meta: {
                    description:
                        '1. Annual software licenses and TSS subscriptions are non-refundable once activated.\n2. Remote technical installation and basic configuration are included.\n3. Upgrades and updates are covered during the active TSS subscription validity period.',
                },
            },
            {
                value: 'AMC / Support Terms',
                meta: {
                    description:
                        '1. Annual Maintenance Contract includes periodic software maintenance, database re-indexing, and priority issue resolution.\n2. Critical server incidents will be addressed within 24 hours of escalation.\n3. Hardware replacement and cabling are excluded from software AMC.',
                },
            },
            { value: 'Custom Terms', meta: { description: '1. Custom agreed terms and conditions between Nandini Infosystems and client.' } },
        ],
    },
    {
        key: 'quote_payment_terms',
        label: 'Payment Terms',
        module: 'quotations',
        description: "Each option's description pre-fills the Payment Terms Description.",
        options: [
            {
                value: '100% Advance',
                meta: { description: '100% Advance payment required prior to software delivery, license provisioning, or deployment commencement.' },
            },
            {
                value: '50% Advance & 50% on Delivery',
                meta: {
                    description:
                        '50% Advance along with purchase order confirmation, remaining 50% upon successful delivery and software deployment.',
                },
            },
            { value: 'Net 15 Days', meta: { description: 'Payment due within 15 calendar days from the date of final invoice delivery.' } },
            { value: 'Net 30 Days', meta: { description: 'Payment due within 30 calendar days from the date of final invoice delivery.' } },
            { value: 'Against Delivery', meta: { description: 'Full payment required immediately upon delivery and handover of software licensing.' } },
        ],
    },

    // ── Products ──
    { key: 'product_contract_create', label: 'Contract Create', module: 'products', description: 'Fixed options: Yes / No.', options: yesNo('Yes') },
    {
        key: 'product_show_tally_serial',
        label: 'Show Tally Serial No',
        module: 'products',
        description: 'Fixed options: Yes / No. Yes: an opportunity line item with the product shows a Tally Serial No.',
        options: yesNo('Yes'),
    },
    {
        key: 'product_tally_serial_required',
        label: 'Tally Serial Required',
        module: 'products',
        description: 'Fixed options: Yes / No. Yes: a shown Tally Serial No (Show Tally Serial No = Yes) is needed at every save.',
        options: yesNo('Yes'),
    },
    {
        key: 'product_multiple_tally_serials',
        label: 'Multiple Tally Serials',
        module: 'products',
        description: 'Fixed options: Yes / No. Yes: an opportunity line item with the product may hold several Tally Serial Nos.',
        options: yesNo('Yes'),
    },
    {
        key: 'product_max_discount',
        label: 'Maximum Discount',
        module: 'products',
        description:
            'Fixed options. How the Discount Policy checks an opportunity line with the product: Follow the policy (its default permissible discount), Own limit (the product\'s Maximum Discount (%) instead) or Exempted (left out of the policy).',
        options: withSystem([...MAX_DISCOUNT_OPTIONS], [...MAX_DISCOUNT_OPTIONS]),
    },
    {
        key: 'product_type',
        label: 'Product Type',
        module: 'products',
        // System: a Service product's opportunity lines are billed on sub-opportunities by amount, others by quantity (CRM-614).
        options: withSystem(['Product', 'Software', 'Service', 'Bundle', 'Subscription', 'License', 'Other'], ['Service']),
    },
    {
        key: 'product_manufacturer',
        label: 'Manufacturer',
        module: 'products',
        description: 'Manufacturers of the product catalog. A new manufacturer typed on a product is added here when the product is saved.',
        options: [
            'Acronis',
            'Agrya FinLabs Pvt Ltd',
            'Biz Analyst',
            'Computax',
            'CredFlow',
            'DMS',
            'Enjay IT Solutions',
            'Greytip Software Private Limited',
            'Inthink Technology',
            'Livekeeping Technologies Private Limited',
            'Nandini Infosystems',
            'Privet Ventures Pvt Ltd',
            'Tally Solutions Private Limited',
            'Teramind',
            'TS Plus',
            'Zoho Corporation',
        ],
    },
    { key: 'product_tax_rate', label: 'Tax Rate', module: 'products', options: ['0%', '5%', '12%', '18%', '28%'] },
    {
        key: 'product_status',
        label: 'Status',
        module: 'products',
        description:
            'Fixed options: Active / Inactive. Only Admins change it, giving a reason for Inactive; only Active products are offered in opportunity and quotation line items.',
        options: withSystem(['Active', 'Inactive'], ['Active', 'Inactive']),
    },

    // ── Tickets ──
    {
        key: 'ticket_status',
        label: 'Ticket Status',
        module: 'tickets',
        description: "'Resolved' and 'Closed' count as finished work (never overdue).",
        options: withSystem(['New', 'Assigned', 'In Progress', 'Pending Customer', 'Escalated', 'Resolved', 'Closed'], ['New', 'Resolved', 'Closed']),
    },
    {
        key: 'ticket_priority',
        label: 'Ticket Priority',
        module: 'tickets',
        description: 'Suggested from the Nature of Call master priority.',
        options: withSystem(['Low', 'Normal', 'High', 'Urgent'], ['Low', 'Normal', 'High', 'Urgent']),
    },
    { key: 'ticket_source', label: 'Ticket Source', module: 'tickets', options: ['Call', 'Email', 'Web Portal', 'Chat', 'In-Person', 'WhatsApp'] },
    { key: 'ticket_support_type', label: 'Support Type', module: 'tickets', options: ['Free', 'Paid', 'AMC', 'Warranty'] },
    {
        key: 'ticket_support_mode',
        label: 'Support Mode',
        module: 'tickets',
        options: ['Offsite Support', 'Onsite Support', 'Remote Support (AnyDesk/TeamViewer)', 'Phone Consultation'],
    },

    // ── Contracts ──
    {
        key: 'contract_status',
        label: 'Contract Status',
        module: 'contracts',
        description: "'Not Started' is the starting status; 'Expired' contracts are left out of Expiring Soon.",
        options: withSystem(['Not Started', 'In Progress', 'Signed', 'Expired'], ['Not Started', 'Expired']),
    },
    {
        key: 'contract_period',
        label: 'Contract Period',
        module: 'contracts',
        description: "A period such as '2 Years' or '6 Months' sets the End Date from the Start Date.",
        options: ['1 Year', '13 Months', 'Other'],
    },
    { key: 'contract_type', label: 'Contract Type', module: 'contracts', options: ['No of Visit', 'Remote Support'] },

    // ── Development Projects ──
    {
        key: 'dev_project_status',
        label: 'Project Status',
        module: 'development-projects',
        description: "Set by the project's actions (create, start development, send and test versions, deploy, close). Fixed options.",
        options: withSystem([...DEV_PROJECT_STATUSES], [...DEV_PROJECT_STATUSES]),
    },
    {
        key: 'dev_project_tally_release',
        label: 'Tally Release',
        module: 'development-projects',
        description: 'The Tally release the customer runs, which the customization must work on.',
        options: [...TALLY_RELEASES],
    },
    {
        key: 'dev_project_advance_received',
        label: 'Advance Received',
        module: 'development-projects',
        description: 'Whether the customer paid an advance; Yes asks for the Advance Amount. Fixed options: No / Yes.',
        options: yesNo('No'),
    },

    // ── Activities ──
    {
        key: 'activity_customer_response',
        label: 'Customer Response',
        module: 'activities',
        description: "What the customer said, recorded on an activity. Activities related to a lead or an opportunity offer that module's list instead.",
        options: CUSTOMER_RESPONSE_DEFAULTS.map((r) => r.value),
    },
    {
        key: 'activity_status',
        label: 'Activity Status',
        module: 'activities',
        description: "'Planned' activities get reminders and can be overdue; 'Completed' and 'Cancelled' close them. Fixed options.",
        options: withSystem([...ACTIVITY_STATUSES], [...ACTIVITY_STATUSES]),
    },
    {
        key: 'activity_reminder',
        label: 'Reminder',
        module: 'activities',
        description: 'When the owner and invited colleagues get an in-app reminder before the start. Fixed options.',
        options: withSystem([...ACTIVITY_REMINDERS], [...ACTIVITY_REMINDERS]),
    },

    // ── Partners ──
    {
        key: 'partner_nature',
        label: 'Nature of Partner',
        module: 'shared',
        description: 'Kind of partner (Organizations whose Customer Type is Partner).',
        options: ['ISODA', 'TALLY-REFERRAL PARTNER', 'TALLY-3STAR', 'TALLY-3STAR PARTNER', 'TALLY-5STAR-SS', 'TALLY-5STARSI', 'TALLY-AP', 'Other'],
    },

    // ── Referrals ──
    {
        key: 'referral_status',
        label: 'Status',
        module: 'referrals',
        description: "Fixed options: Active / Inactive. Only Active referrals are offered as Referred By on leads and opportunities.",
        options: withSystem(['Active', 'Inactive'], ['Active', 'Inactive']),
    },
];

/**
 * Options pre-selected on new records (`DropdownOption.isDefault`), matching what the hand-built forms used to
 * hard-code. Applied when the seed creates a category; existing databases got the same rows flagged by the
 * 20261112010000_dropdown_option_default migration. Admins change them in Form Builder › Dropdowns: a dropdown
 * without a default leaves the field empty, so it shows its placeholder.
 */
export const DEFAULT_SELECTED_OPTIONS: Readonly<Record<string, readonly string[]>> = {
    shared_lead_source: ['Website Enquiry'],
    shared_product_category: ['Biz Analyst'],
    shared_followup_type: ['Call'],
    lead_status: ['New'],
    lead_department: ['Executive Management'],
    contact_communication_type: ['Call', 'Email'],
    shared_left_job: ['No'],
    product_contract_create: ['No'],
    product_show_tally_serial: ['No'],
    product_tally_serial_required: ['No'],
    product_multiple_tally_serials: ['No'],
    product_max_discount: ['Follow the policy'],
    opportunity_add_document: ['No'],
    org_account_status: ['Active'],
    opportunity_type: ['New Business'],
    opportunity_sales_stage: ['Qualification'],
    opportunity_commission: ['No'],
    opportunity_commission_type: ['Self'],
    quote_stage: ['Draft'],
    quote_company: ['Nandini Infosystems'],
    quote_validation_period: ['30 Days'],
    quote_terms_template: ['Standard Terms & Conditions'],
    quote_payment_terms: ['50% Advance & 50% on Delivery'],
    ticket_priority: ['Normal'],
    ticket_status: ['New'],
    ticket_source: ['Call'],
    ticket_support_type: ['Free'],
    ticket_support_mode: ['Offsite Support'],
    contract_status: ['Not Started'],
    activity_status: ['Planned'],
    activity_reminder: ['15 minutes before'],
    referral_status: ['Active'],
    product_status: ['Active'],
    dev_project_status: ['Project Created'],
    dev_project_advance_received: ['No'],
};

// ── Built-in field definitions ───────────────────────────────────────────────

export interface DefaultField {
    module: CrmModuleKey;
    fieldKey: string;
    label: string;
    fieldType: FieldType;
    tabKey: string;
    sectionLabel: string;
    sortOrder: number;
    isRequired: boolean;
    /** Required by the API / form schema or a record identifier: can't be hidden or made optional. */
    isCoreLocked: boolean;
    dropdownCategoryKey?: string;
}

interface FieldSpec {
    key: string;
    label: string;
    type: FieldType;
    /** Locked and required: the system depends on it (identity, relation, ownership, logic). */
    req?: boolean;
    /** Locked without being required (e.g. conditionally required, or an identity the system falls back from). */
    lock?: boolean;
    /** Required by default, but an admin may make it optional or hide it (docs/field-locking-policy.md). */
    soft?: boolean;
    cat?: string;
}

const t = (key: string, label: string, opts: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type: 'text', ...opts });
const sel = (key: string, label: string, cat: string | undefined, opts: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type: 'select', cat, ...opts });

function section(module: CrmModuleKey, tabKey: string, sectionLabel: string, fields: FieldSpec[]): DefaultField[] {
    return fields.map((f, index) => ({
        module,
        fieldKey: f.key,
        label: f.label,
        fieldType: f.type,
        tabKey,
        sectionLabel,
        sortOrder: 0, // assigned per module below
        isRequired: Boolean(f.req || f.soft),
        isCoreLocked: Boolean(f.req || f.lock),
        dropdownCategoryKey: f.cat,
    }));
}

/**
 * Country / State / City / PIN / Street of one address column (the shared address block of the forms).
 * `locked`: required and locked; `soft`: required by default, an admin may relax it; `optional`: free.
 */
function addressFields(prefix: string, mode: 'locked' | 'soft' | 'optional'): FieldSpec[] {
    const required: Partial<FieldSpec> = mode === 'locked' ? { req: true } : mode === 'soft' ? { soft: true } : {};
    // A locked State is locked without the config flag (the backend requires it); a soft one is a plain default.
    const state: Partial<FieldSpec> = mode === 'locked' ? { lock: true } : required;
    return [
        sel(`${prefix}Country`, 'Country', undefined, required),
        sel(`${prefix}State`, 'State / Region', undefined, state),
        t(`${prefix}City`, 'City', required),
        t(`${prefix}PostalCode`, 'PIN / Postal Code', { type: 'pincode', ...required }),
        t(`${prefix}Address`, 'Street', { type: 'textarea', ...required }),
    ];
}

const RAW_DEFAULT_FIELDS: DefaultField[] = [
    // ── Leads ──
    ...section('leads', 'overview', 'CONTACT PERSON', [
        t('name', 'Name', { req: true }),
        t('mobile', 'Mobile', { type: 'phone', soft: true }),
        t('otherPhone', 'Other Phone', { type: 'phone' }),
        sel('designation', 'Designation', 'lead_designation'),
        sel('department', 'Department', 'lead_department'),
        // Repeatable email list (one row per address, with Primary / Opted out flags).
        t('emailAddress', 'Email Address', { type: 'email' }),
    ]),
    ...section('leads', 'overview', 'ORGANIZATION', [
        t('organizationName', 'Organization Name'),
        t('tradeName', 'Trade Name'),
        t('mailingName', 'Mailing Name'),
        sel('registrationType', 'Registration Type', 'shared_registration_type'),
        t('gstNumber', 'GST Number', { type: 'uppercase', lock: true }),
        sel('turnover', 'Turnover', 'lead_turnover'),
        sel('noOfEmployee', 'No of Employee', 'lead_employee_range'),
    ]),
    ...section('leads', 'overview', 'PIPELINE & FOLLOW-UP', [
        sel('leadSource', 'Lead Source', 'shared_lead_source', { soft: true }),
        sel('leadType', 'Lead Type', 'lead_type', { soft: true }),
        sel('status', 'Status', 'lead_status'),
        // Referred By is shown, and required, for Lead Source CA / Reference; Partner Company (an organization whose
        // Customer Type is Partner, picked from the organization picker) for Lead Source Partner: starting Field Rules
        // (fieldRules.setting.ts, CRM-410) the admin can edit.
        t('referredBy', 'Referred By', { type: 'lookup', lock: true }),
        t('partnerCompany', 'Partner Company', { type: 'lookup', lock: true }),
        sel('followupType', 'Followup Type', 'shared_followup_type'),
        // What the customer said on the last follow-up; records a follow-up and sets the Rating (own list, not shared).
        sel('customerResponse', 'Customer Response', CUSTOMER_RESPONSE_CATEGORY_KEYS.leads),
        // Locked and required: every open lead needs its next follow-up (date and time) to be rated.
        t('nextFollowupDate', 'Next Followup Date', { type: 'datetime', req: true }),
        t('assignedTo', 'Assigned to', { type: 'lookup', req: true }),
        { key: 'productCategory', label: 'Product Category', type: 'multiselect', cat: 'shared_product_category', soft: true },
    ]),
    ...section('leads', 'overview', 'NOTES', [
        t('remarks', 'Remarks', { type: 'textarea', soft: true }),
    ]),
    ...section('leads', 'address', 'BILLING ADDRESS', addressFields('primary', 'optional')),
    ...section('leads', 'address', 'SHIPPING ADDRESS', addressFields('other', 'optional')),

    // ── Contacts ──
    ...section('contacts', 'overview', 'Contact Details & Association', [
        t('name', 'Name', { req: true }),
        t('mobile', 'Mobile', { type: 'phone', req: true }),
        t('officePhone', 'Office Phone', { type: 'phone' }),
        t('organizationName', 'Organization Name', { type: 'lookup', req: true }),
        sel('leftJob', 'Left Job', 'shared_left_job'),
        t('isPrimaryContact', 'Is Primary Contact', { type: 'checkbox' }),
    ]),
    ...section('contacts', 'overview', 'Alternate Communication Channels', [
        t('phone3', 'Phone 3', { type: 'phone' }),
        t('phone4', 'Phone 4', { type: 'phone' }),
        t('phone5', 'Phone 5', { type: 'phone' }),
        t('emailAddress', 'Email Address', { type: 'email', soft: true }),
    ]),
    ...section('contacts', 'overview', 'Internal Assignment & Department Role', [
        sel('designation', 'Designation', 'contact_designation'),
        sel('department', 'Department', 'contact_department'),
        t('assignedTo', 'Assigned to', { type: 'lookup', req: true }),
        { key: 'communicationType', label: 'Communication Type', type: 'multiselect', cat: 'contact_communication_type' },
        t('doNotCall', 'Do Not Call (DND)', { type: 'checkbox' }),
    ]),
    ...section('contacts', 'overview', 'Notes', [t('addDescription', 'Add Description', { type: 'textarea' })]),

    // ── Organizations ──
    ...section('organizations', 'overview', 'Organization Details', [
        t('organizationName', 'Organization Name', { req: true }),
        t('tradeName', 'Trade Name'),
        t('mailingName', 'Mailing Name'),
        sel('natureOfBusiness', 'Nature of Business', 'org_nature_of_business', { soft: true }),
        sel('typeOfEntity', 'Type of Entity', 'org_type_of_entity', { soft: true }),
        sel('customerType', 'Customer Type', 'org_customer_type', { soft: true }),
        // Shown, and required, when Customer Type is Partner: a starting Field Rule (CRM-410).
        sel('natureOfPartner', 'Nature of Partner', 'partner_nature', { lock: true }),
        sel('accountStatus', 'Account Status', 'org_account_status'),
        t('sapCodeTallyId', 'SAP Code / Tally ID'),
        t('showroomBranchCode', 'Showroom / Branch Code'),
        sel('leadSource', 'Lead Source', 'shared_lead_source'),
        // As on leads (CRM-657): Referred By for Lead Source CA / Reference, Partner Company for Partner (starting Field
        // Rules the admin can edit, fieldRules.setting.ts).
        t('referredBy', 'Referred By', { type: 'lookup', lock: true }),
        t('partnerCompany', 'Partner Company', { type: 'lookup', lock: true }),
        sel('annualTurnover', 'Annual Turnover', 'org_annual_turnover'),
        sel('numberOfEmployees', 'Number of Employees', 'org_employee_count'),
        t('memberOf', 'Member of (Parent Corporation)', { type: 'lookup' }),
        t('assignedTo', 'Assigned to (Account Executive)', { type: 'lookup', req: true }),
        t('addDescriptionAndScope', 'Add Description & Scope', { type: 'textarea' }),
    ]),
    ...section('organizations', 'address', 'Billing Address', addressFields('billing', 'soft')),
    ...section('organizations', 'address', 'Shipping Address', addressFields('shipping', 'optional')),
    ...section('organizations', 'tax_bank', 'Tax Identification & Compliance', [
        sel('registrationType', 'Registration Type', 'shared_registration_type', { req: true }),
        t('gstNumber', 'GST Number', { type: 'uppercase', lock: true }),
        t('panNumber', 'PAN Number', { type: 'uppercase' }),
        t('tanNumber', 'TAN Number', { type: 'uppercase' }),
        t('cinNo', 'CIN No', { type: 'uppercase' }),
        t('msmeRegnNumber', 'MSME Regn. Number', { type: 'uppercase' }),
    ]),
    ...section('organizations', 'tax_bank', 'Bank Account Details', [
        t('accountName', 'Account Name'),
        t('bankName', 'Bank Name'),
        sel('typeOfAccount', 'Type Of Account', 'org_account_type'),
        t('accountNo', 'Account No'),
        t('ifscCode', 'IFSC Code', { type: 'uppercase' }),
        t('bankAddress', 'Bank Address'),
    ]),

    // ── Opportunities ──
    ...section('opportunities', 'basic', 'Primary Opportunity Details', [
        // Plain text (no picker); the API links the organization of that name when there is one.
        t('organizationName', 'Organization name', { req: true }),
        t('contact', 'Contact', { type: 'lookup', req: true }),
        t('contactNumber', 'Contact Number', { type: 'phone' }),
        t('contactEmail', 'Contact Email', { type: 'email' }),
        // As on leads: Referred By for Lead Source CA / Reference, Partner Company for Partner (starting Field Rules).
        t('referredBy', 'Referred By', { type: 'lookup', lock: true }),
        t('partnerCompany', 'Partner Company', { type: 'lookup', lock: true }),
        t('leadGivenBy', 'Lead Given By', { type: 'lookup', soft: true }),
        sel('type', 'Type', 'opportunity_type', { soft: true }),
        sel('leadSource', 'Lead Source', 'shared_lead_source', { soft: true }),
        // Shown in the detail view only (worked out from the line items, never typed in), just before Sales Stage.
        t('actualBeforeTax', 'Actual (Before Tax)', { type: 'amount', lock: true }),
        sel('salesStage', 'Sales Stage', 'opportunity_sales_stage', { req: true }),
        // Shown from Sales Stage Advance Received, required there and at most Actual (Before Tax): the form's field rules
        // (CRM-387, CRM-388; DEFAULT_FIELD_RULES in fieldRules.setting.ts), which an admin can change.
        t('advanceAmount', 'Advance Amount', { type: 'amount' }),
        sel('followupType', 'Followup Type', 'shared_followup_type'),
        // Own list (Response Rules), not the Leads one: see CUSTOMER_RESPONSE_CATEGORY_KEYS.
        sel('customerResponse', 'Customer Response', CUSTOMER_RESPONSE_CATEGORY_KEYS.opportunities),
        t('nextFollowupDate', 'Next Followup Date', { type: 'datetime', soft: true }),
        t('assignedTo', 'Assigned to', { type: 'lookup', req: true }),
        { key: 'productCategory', label: 'Product Category', type: 'multiselect', cat: 'shared_product_category', soft: true },
        t('remarks', 'Remarks', { type: 'textarea', soft: true }),
    ]),
    // Tally Serial No is on each line item since CRM-390 (not a Form Builder field of the opportunity).
    ...section('opportunities', 'basic', 'Billing Details', [
        t('invoiceNo', 'Invoice No'),
        t('invoiceDate', 'Invoice Date', { type: 'date' }),
    ]),
    ...section('opportunities', 'basic', 'Commission', [
        sel('commission', 'Commission', 'opportunity_commission', { soft: true }),
        // Shown and required while Commission is Yes, above 0: starting Field Rules (fieldRules.setting.ts, CRM-410).
        t('commissionAmount', 'Commission Amount', { type: 'amount', lock: true }),
        // Shown while Commission is Yes, and filled in and locked from the amount (Self up to 1,000, Other above): Field Rules (CRM-607).
        sel('commissionType', 'Commission Type', 'opportunity_commission_type', { lock: true }),
        // The payee's bank details, shown and required while Commission Type is Other (a starting Field Rule).
        t('accountName', 'Account Name', { lock: true }),
        t('accountNo', 'Account No', { lock: true }),
        t('bankName', 'Bank Name', { lock: true }),
        t('ifscCode', 'IFSC Code', { type: 'uppercase', lock: true }),
        t('panNumber', 'PAN Number', { type: 'uppercase', lock: true }),
    ]),
    // Last section of the Basic tab. Add Document is set to Yes and locked at Sales Stage PO (a starting Field Rule).
    ...section('opportunities', 'basic', 'Documentation', [
        sel('addDocument', 'Add Document', 'opportunity_add_document', { lock: true }),
        // Shown while Add Document is Yes (a starting Field Rule); a field hidden by a rule is never required.
        t('documentNo', 'Document No'),
        t('documentDate', 'Document Date', { type: 'date' }),
        // Required while Add Document is Yes (a starting Field Rule).
        t('documentFile', 'Upload Doc', { type: 'file', lock: true }),
    ]),

    // ── Quotations ──
    ...section('quotations', 'overview', 'OVERVIEW', [
        // Same field (label, key, dropdown, required by default) as on Opportunities: starts as the opportunity's
        // (CRM-190), editable on every quotation form, and the line items follow it (CRM-253).
        { key: 'productCategory', label: 'Product Category', type: 'multiselect', cat: 'shared_product_category', soft: true },
        sel('company', 'Company', 'quote_company', { req: true }),
        t('quotationDate', 'Quotation Date', { type: 'date', req: true }),
        sel('validationPeriod', 'Validation Period', 'quote_validation_period', { soft: true }),
        t('validUntil', 'Valid Until', { type: 'date', req: true }),
        sel('quoteStage', 'Quote Stage', 'quote_stage', { req: true }),
        // An autocomplete of CRM users by name (Jira CRM-96).
        t('preparedFor', 'Prepared For', { type: 'lookup', req: true }),
        t('assignedTo', 'Assigned to', { type: 'lookup', req: true }),
    ]),
    ...section('quotations', 'overview', 'Terms & Payment', [
        sel('termsAndCondition', 'Terms & Condition', 'quote_terms_template', { soft: true }),
        t('termsAndConditionDescription', 'Terms & Condition Description', { type: 'textarea' }),
        sel('paymentTerms', 'Payment Terms', 'quote_payment_terms', { soft: true }),
        t('paymentTermsDescription', 'Payment Terms Description', { type: 'textarea' }),
    ]),
    ...section('quotations', 'address', 'ACCOUNT & CONTACT CONTEXT', [
        t('organizationName', 'Organization Name', { type: 'lookup' }),
        // Read-only, from the linked organization (same field as the Organization form's Trade Name, CRM-242).
        t('tradeName', 'Trade Name'),
        t('mailingName', 'Mailing Name'),
        t('gstNumber', 'GST Number', { type: 'uppercase' }),
        t('contact', 'Contact', { type: 'lookup', req: true }),
        t('contactNumber', 'Contact Number', { type: 'phone' }),
        t('contactEmail', 'Contact Email', { type: 'email' }),
    ]),
    ...section('quotations', 'address', 'BILLING ADDRESS', addressFields('billing', 'locked')),
    ...section('quotations', 'address', 'SHIPPING ADDRESS', addressFields('shipping', 'optional')),

    // ── Products ──
    ...section('products', 'overview', 'Product Information', [
        t('productName', 'Product Name', { req: true }),
        // Same field (label, key, dropdown) as on Leads / Opportunities; a product has one category.
        sel('productCategory', 'Product Category', 'shared_product_category'),
        sel('type', 'Type', 'product_type'),
        // Pick a manufacturer of the dropdown or type a new one: saving the product adds it to the dropdown.
        sel('manufacturer', 'Manufacturer', 'product_manufacturer'),
        t('hsnCode', 'HSN Code'),
    ]),
    ...section('products', 'overview', 'Pricing & Tax', [
        t('cost', 'Cost (₹)', { type: 'amount' }),
        t('mrp', 'MRP (₹)', { type: 'amount' }),
        t('msp', 'MSP (₹)', { type: 'amount' }),
        sel('taxRate', 'Tax Rate', 'product_tax_rate'),
        t('discount', 'Discount (%)', { type: 'percentage' }),
        sel('contractCreate', 'Contract Create', 'product_contract_create'),
        // CRM-466: the title contracts for this product take (the contract form's Contract Title list); the form's Field
        // Rules show, require and empty it by Contract Create (CRM-607).
        t('contractTitle', 'Contract Title'),
        // CRM-537: Yes shows the opportunity line item's Tally Serial No. The form's field rule (PRODUCT_TALLY_SERIAL_RULES)
        // shows Tally Serial Required and Multiple Tally Serials only then.
        sel('showTallySerial', 'Show Tally Serial No', 'product_show_tally_serial'),
        // CRM-391 / CRM-445: Yes makes the shown Tally Serial No required at every save.
        sel('tallySerialRequired', 'Tally Serial Required', 'product_tally_serial_required'),
        // CRM-443: Yes lets that line hold several Tally Serial Nos.
        sel('multipleTallySerials', 'Multiple Tally Serials', 'product_multiple_tally_serials'),
        // CRM-669, CRM-698: how the Discount Policy checks this product's opportunity lines. The form's field rule
        // (PRODUCT_MAX_DISCOUNT_RULES) shows and requires Maximum Discount (%) only for Own limit.
        sel('maxDiscount', 'Maximum Discount', 'product_max_discount'),
        t('maxDiscountPercent', 'Maximum Discount (%)', { type: 'percentage' }),
    ]),
    ...section('products', 'overview', 'Description & Terms', [
        t('description', 'Description', { type: 'textarea' }),
        t('termsAndConditions', 'Terms and Conditions', { type: 'textarea' }),
    ]),
    // Admin only (edit form); Inactive asks for a reason. Inactive Since and the reason are set by the system: drawer
    // and view page values ("Set by the system"), not form inputs. Locked: the line item pickers depend on it.
    ...section('products', 'overview', 'Status', [sel('status', 'Status', 'product_status', { lock: true })]),

    // ── Tickets ──
    ...section('tickets', 'overview', 'Ticket Details', [
        t('ticketSubject', 'Ticket Subject', { lock: true }),
        t('organizationName', 'Organization Name', { type: 'lookup', req: true }),
        t('contact', 'Contact', { type: 'lookup', req: true }),
        t('contactNumber', 'Contact Number', { type: 'phone' }),
        t('contactEmail', 'Contact Email', { type: 'email' }),
        sel('leftJob', 'Left Job', 'shared_left_job'),
        t('natureOfCall', 'Nature Of Call', { type: 'lookup', soft: true }),
    ]),
    ...section('tickets', 'overview', 'Classification & SLA', [
        sel('ticketPriority', 'Ticket Priority', 'ticket_priority', { soft: true }),
        sel('ticketStatus', 'Ticket Status', 'ticket_status'),
        sel('source', 'Source', 'ticket_source'),
        sel('supportType', 'Support Type', 'ticket_support_type'),
        sel('supportMode', 'Support Mode', 'ticket_support_mode', { soft: true }),
        t('dueDate', 'Due Date', { type: 'datetime', req: true }),
        // The helpdesk team the ticket is with (SVC-01); Assigned to may stay empty while a team holds it.
        t('team', 'Helpdesk Team', { type: 'lookup' }),
        t('assignedTo', 'Assigned to', { type: 'lookup', req: true }),
    ]),
    ...section('tickets', 'overview', 'Problem & Resolution', [
        t('accountAddress', 'Account Address', { type: 'textarea' }),
        t('problemReported', 'Problem Reported', { type: 'textarea', req: true }),
        t('problemObserved', 'Problem Observed', { type: 'textarea' }),
        t('rca', 'RCA (Root Cause Analysis)', { type: 'textarea' }),
        t('resolution', 'Resolution', { type: 'textarea' }),
        t('reasonForEscalatedCalls', 'Reason For Escalated Calls', { type: 'textarea' }),
        t('addDescription', 'Add Description', { type: 'textarea' }),
    ]),

    // ── Contracts ──
    ...section('contracts', 'overview', 'Contract Details', [
        // No dropdown: the titles are the Product Catalog's products set to Contract Create = Yes (CRM-458).
        sel('contractTitle', 'Contract Title', undefined, { req: true }),
        sel('status', 'Status', 'contract_status', { req: true }),
        t('contractValue', 'Contract Value', { type: 'amount', soft: true }),
        t('assignedTo', 'Contract Manager', { type: 'lookup', req: true }),
        t('organizationName', 'Organization Name', { type: 'lookup', req: true }),
        t('contact', 'Contact Person', { type: 'lookup', req: true }),
        t('opportunity', 'Opportunity', { type: 'lookup' }),
        t('tallySerialNo', 'Tally Serial No'),
    ]),
    ...section('contracts', 'overview', 'Term & Renewal', [
        t('startDate', 'Contract Start Date', { type: 'date' }),
        t('endDate', 'Contract End Date', { type: 'date' }),
        sel('contractPeriod', 'Contract Period', 'contract_period', { soft: true }),
        t('renewalReminderDate', 'Renewal Reminder Date', { type: 'datetime' }),
        { key: 'contractType', label: 'Contract Type', type: 'multiselect', cat: 'contract_type', soft: true },
        // Shown for Contract Type "No of Visit" (a starting Field Rule, fieldRules.setting.ts); a field hidden by a rule
        // is never required. Whole number from 1 (DEFAULT_FIELD_CHECKS).
        t('allocatedVisits', 'Allocated Visits', { type: 'number', soft: true }),
    ]),
    ...section('contracts', 'overview', 'Billing', [
        t('invoiceNo', 'Invoice No', { soft: true }),
        t('invoiceDate', 'Invoice Date', { type: 'date', soft: true }),
        t('billAmount', 'Bill Amount', { type: 'amount', soft: true }),
        t('description', 'Description', { type: 'textarea' }),
    ]),

    // ── Development Projects ──
    ...section('development-projects', 'overview', 'Project Details', [
        t('organizationName', 'Organization Name', { type: 'lookup', req: true }),
        t('contact', 'Contact Person', { type: 'lookup', req: true }),
        t('contactNumber', 'Contact Number', { type: 'phone' }),
        t('contactEmail', 'Contact Email', { type: 'email' }),
        t('assignedTo', 'Developer', { type: 'lookup', req: true }),
        t('expectedCloseDate', 'Expected Close Date', { type: 'date', soft: true }),
        sel('tallyRelease', 'Tally Release', 'dev_project_tally_release', { soft: true }),
        t('tallySerialNo', 'Tally Serial No'),
    ]),
    ...section('development-projects', 'overview', 'Amount', [
        t('projectAmount', 'Project Amount', { type: 'amount', soft: true }),
        sel('advanceReceived', 'Advance Received', 'dev_project_advance_received'),
        // Shown, required and emptied by Advance Received Yes, and within the Project Amount: Field Rules (CRM-607).
        t('advanceAmount', 'Advance Amount', { type: 'amount', lock: true }),
    ]),
    ...section('development-projects', 'overview', 'Requirement & Customization', [
        t('requirements', 'Customization Requirement Checklist', { type: 'textarea', soft: true }),
        t('requirementNotes', 'Requirement Notes', { type: 'textarea' }),
    ]),
    ...section('development-projects', 'overview', 'Attachments', [
        t('sampleDataFiles', 'Sample Data', { type: 'file' }),
        t('lastRunningTdlFiles', 'Last Running TDLs', { type: 'file' }),
        t('excelTemplateFiles', 'Excel Template', { type: 'file' }),
    ]),

    // ── Activities ──
    ...section('activities', 'overview', 'Activity Details', [
        // Same field, key, label and list as the Lead / Opportunity Followup Type (Task and Note offered here only).
        sel('followupType', 'Followup Type', 'shared_followup_type', { req: true }),
        t('subject', 'Subject', { req: true }),
        sel('status', 'Status', 'activity_status', { req: true }),
        t('assignedTo', 'Assigned to', { type: 'lookup', req: true }),
        // The linked record (type + record picker); the Activities tabs depend on it, so it can't be hidden.
        t('relatedTo', 'Related To', { type: 'lookup', lock: true }),
        t('organizationName', 'Organization Name', { type: 'lookup' }),
        t('contact', 'Contact', { type: 'lookup' }),
    ]),
    ...section('activities', 'overview', 'Schedule', [
        // Required for every type but Note (the API enforces it): locked so it can't be hidden.
        // All-day activities send startDay / endDay instead; the form binds both modes to these two fields.
        t('startAt', 'Start', { type: 'datetime', lock: true }),
        t('endAt', 'End', { type: 'datetime' }),
        t('allDay', 'All Day', { type: 'checkbox' }),
        sel('reminder', 'Reminder', 'activity_reminder'),
        t('location', 'Location'),
        // Google Meet / Microsoft Teams link made by the owner's calendar (custom control; Calendar Phase 3, P3-1).
        // Shown only on types whose Followup Type option has meta `videoMeeting`.
        t('videoMeeting', 'Video meeting', { type: 'lookup' }),
        // Colleagues, contacts and outside emails (custom control).
        t('attendees', 'Attendees', { type: 'lookup' }),
    ]),
    ...section('activities', 'overview', 'Outcome & Notes', [
        // Same key and label as on leads and opportunities, own list; recorded only (no Rating / Sales Stage rules).
        sel('customerResponse', 'Customer Response', CUSTOMER_RESPONSE_CATEGORY_KEYS.activities),
        t('remarks', 'Remarks', { type: 'textarea' }),
    ]),

    // ── Referrals ── The Contact form's fields (same keys, labels and lists) without Left Job, Phone 3–5, Is Primary
    // Contact, Communication Type, DND and the Notes section, plus a free-text Company Name (not an organization
    // picker) and Status. One section holds them all.
    ...section('referrals', 'overview', 'Referral Details', [
        t('name', 'Name', { req: true }),
        t('mobile', 'Mobile', { type: 'phone', req: true }),
        t('officePhone', 'Office Phone', { type: 'phone' }),
        t('companyName', 'Company Name'),
        // Only Active referrals are offered as Referred By (fixed list: Active / Inactive).
        sel('status', 'Status', 'referral_status', { req: true }),
        t('emailAddress', 'Email Address', { type: 'email', soft: true }),
        sel('designation', 'Designation', 'contact_designation'),
        sel('department', 'Department', 'contact_department'),
        t('assignedTo', 'Assigned to', { type: 'lookup', req: true }),
    ]),
];

/** Built-in fields with a running sortOrder per module (10, 20, …) so sections keep their form order. */
export const DEFAULT_FIELDS: DefaultField[] = (() => {
    const counters = new Map<string, number>();
    return RAW_DEFAULT_FIELDS.map((field) => {
        const next = (counters.get(field.module) ?? 0) + 10;
        counters.set(field.module, next);
        return { ...field, sortOrder: next };
    });
})();

/**
 * Built-in fields an admin can't make Required: whether they can be filled in depends on the record, not the form
 * (P3-1: Video meeting shows only on types that offer it and needs the owner's company calendar). The Form Builder
 * refuses Required on them, and the module's save never requires them.
 */
export const NEVER_REQUIRED_FIELDS: Readonly<Partial<Record<CrmModuleKey, ReadonlySet<string>>>> = {
    activities: new Set(['videoMeeting']),
};

/**
 * Built-in fields a new record never asks for, whatever the Form Builder's Required says. Customer Response reports
 * on a follow-up, and a new lead or opportunity has none yet: their create forms don't show it, so making it Required
 * applies to edits (follow-ups) only. Holds for the API and imports too. Mirrors NOT_REQUIRED_ON_CREATE in
 * frontend-crm/src/utils/formConfig.ts.
 */
export const NOT_REQUIRED_ON_CREATE: Readonly<Partial<Record<CrmModuleKey, ReadonlySet<string>>>> = {
    leads: new Set(['customerResponse']),
    opportunities: new Set(['customerResponse']),
};

/** The records a lead conversion creates: their fields can be shown on the Convert Lead form. */
export const CONVERT_MODULES = ['contacts', 'organizations', 'opportunities'] as const;
export type ConvertModuleKey = (typeof CONVERT_MODULES)[number];
export const isConvertModule = (module: string): module is ConvertModuleKey => (CONVERT_MODULES as readonly string[]).includes(module);

/**
 * Built-in fields the Convert Lead form has its own inputs for (fieldKey → the convert form's field name). They are
 * shown there by default. Mirrors CONVERT_FIELD_NAMES in frontend-crm/src/validations/convertLead.schema.ts.
 */
export const CONVERT_FIELD_NAMES: Readonly<Record<ConvertModuleKey, Readonly<Record<string, string>>>> = {
    contacts: {
        name: 'contactName',
        mobile: 'contactMobile',
        phone3: 'contactPhone3',
        organizationName: 'organizationName',
        emailAddress: 'contactEmails',
        isPrimaryContact: 'isPrimaryContact',
        designation: 'designation',
        department: 'department',
        communicationType: 'communicationType',
        doNotCall: 'doNotCall',
        addDescription: 'contactDescription',
    },
    organizations: {
        organizationName: 'organizationName',
        mailingName: 'mailingName',
        natureOfBusiness: 'natureOfBusiness',
        typeOfEntity: 'typeOfEntity',
        customerType: 'customerType',
        natureOfPartner: 'natureOfPartner',
        leadSource: 'leadSource',
        memberOf: 'memberOf',
        addDescriptionAndScope: 'organizationDescription',
    },
    opportunities: {
        productCategory: 'productCategory',
        organizationName: 'organizationName',
        referredBy: 'referredBy',
        partnerCompany: 'opportunityPartnerCompany',
        type: 'type',
        leadSource: 'opportunityLeadSource',
        nextFollowupDate: 'nextFollowupDate',
        followupType: 'followupType',
        remarks: 'opportunityDescription',
    },
};

/**
 * Built-in fields the conversion fills in itself (from the lead or the linked records), so they can't be shown there.
 * Assigned To is the lead's own Assigned To on every new record. Mirrors frontend-crm utils/convertLeadFields.ts.
 */
const CONVERT_FILLED_FIELDS: Readonly<Record<ConvertModuleKey, ReadonlySet<string>>> = {
    contacts: new Set(['assignedTo']),
    organizations: new Set(['assignedTo']),
    opportunities: new Set(['contact', 'contactNumber', 'contactEmail', 'leadGivenBy', 'assignedTo']),
};

/**
 * Why a field of a conversion record can't be shown on the Convert Lead form, or null when it can. Fields with their
 * own Convert Lead input always can; any other field needs a control the form can draw from its configuration alone
 * (pickers and dropdowns without a list need their record's own form). Mirrors convertFieldUnavailableReason in
 * frontend-crm/src/validations/convertLead.schema.ts.
 */
export function convertFieldUnavailableReason(
    module: ConvertModuleKey,
    field: { fieldKey: string; fieldType: string; isSystem: boolean; dropdownCategoryKey?: string | null; dropdownCategoryId?: string | null },
): string | null {
    if (field.isSystem && field.fieldKey in CONVERT_FIELD_NAMES[module]) return null;
    if (field.isSystem && CONVERT_FILLED_FIELDS[module].has(field.fieldKey)) return 'Filled in by the conversion';
    if (field.fieldType === 'lookup' || field.fieldType === 'datetime' || field.fieldType === 'file') return 'Picker fields can only be set on their own form';
    const hasList = Boolean(field.dropdownCategoryKey ?? field.dropdownCategoryId);
    if ((field.fieldType === 'select' || field.fieldType === 'multiselect') && !hasList) return 'Needs its own form (no dropdown list)';
    return null;
}

/**
 * True when a built-in field row was deleted by an admin: the row stays as a tombstone
 * (`validationRulesJson: {"_deleted":true}`) so start-up seeding does not recreate it and the
 * hand-built form hides its input.
 */
export function isFieldTombstoned(validationRulesJson: string | null | undefined): boolean {
    if (!validationRulesJson) return false;
    try {
        return Boolean(JSON.parse(validationRulesJson)?._deleted);
    } catch {
        return false;
    }
}
