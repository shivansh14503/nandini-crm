import { prisma } from '../../config/prisma.js';
import { isFieldTombstoned } from '../form-configs/formConfig.defaults.js';
import { RECORD_BLOCKS, TABLE_ROW_NO_KEY, type RecordBlockType, type RecordFieldDefaults } from './document/index.js';
import type { LineItemColumnDefinition, PdfFieldDefinition, PdfFieldGroup, PdfFieldRegistry, PdfFieldType, PdfListDefinition, PdfListFieldDefinition, PdfModule } from './pdf.types.js';

/**
 * Printable fields per PDF module. `key` drives visibility (`show.<key>` / `{{#ifShow "key"}}`), `path` is
 * what the "Insert field" picker inserts (`{{path}}`). Paths point at preformatted strings; raw numbers
 * stay available next to them (`totals.grandTotal` vs `totals.grandTotalFormatted`).
 *
 * To add a module: add its static fields + line-item columns here, a context builder in
 * contexts/<module>Context.ts, and register both in moduleAdapters.ts.
 */

const f = (key: string, path: string, label: string, group: PdfFieldGroup, type: PdfFieldType = 'text', defaultVisible = true): PdfFieldDefinition => ({
    key,
    path,
    label,
    group,
    type,
    defaultVisible,
});

const COMPANY_FIELDS: PdfFieldDefinition[] = [
    f('companyLogo', 'company.logoDataUri', 'Logo', 'Company', 'image'),
    f('companyName', 'company.companyName', 'Company Name', 'Company'),
    f('companyAddress', 'company.companyAddress', 'Company Address', 'Company', 'multiline'),
    f('companyPhone', 'company.companyPhone', 'Company Phone', 'Company'),
    f('companyEmail', 'company.companyEmail', 'Company Email', 'Company'),
    f('companyGstin', 'company.companyGstin', 'Company GSTIN', 'Company'),
    f('companyWebsite', 'company.companyWebsite', 'Company Website', 'Company', 'text', false),
    f('companyPan', 'company.companyPan', 'Company PAN', 'Company', 'text', false),
    f('companyState', 'company.companyState', 'Company State', 'Company', 'text', false),
];

/** The issuing company's default bank account (Jira CRM-350); the Bank Details block prints one or all accounts. */
const COMPANY_BANK_FIELDS: PdfFieldDefinition[] = [
    f('bankAccountName', 'company.bank.accountName', 'Account Name', 'Company Bank'),
    f('bankName', 'company.bank.bankName', 'Bank Name', 'Company Bank'),
    f('bankAccountNo', 'company.bank.accountNo', 'Account No', 'Company Bank'),
    f('bankIfscCode', 'company.bank.ifscCode', 'IFSC Code', 'Company Bank'),
    f('bankTypeOfAccount', 'company.bank.typeOfAccount', 'Type Of Account', 'Company Bank', 'text', false),
    f('bankAddress', 'company.bank.bankAddress', 'Bank Address', 'Company Bank', 'multiline', false),
    f('bankUpiId', 'company.bank.upiId', 'UPI ID', 'Company Bank', 'text', false),
    f('bankSwiftCode', 'company.bank.swiftCode', 'SWIFT Code', 'Company Bank', 'text', false),
];

const address = (prefix: 'billing' | 'shipping', group: PdfFieldGroup, defaultVisible: boolean): PdfFieldDefinition[] => {
    const label = prefix === 'billing' ? 'Billing' : 'Shipping';
    return [
        f(`${prefix}Address`, `${prefix}.full`, `${label} Address (block)`, group, 'multiline', defaultVisible),
        f(`${prefix}Street`, `${prefix}.street`, `${label} Street`, group, 'multiline'),
        f(`${prefix}City`, `${prefix}.city`, `${label} City`, group),
        f(`${prefix}State`, `${prefix}.state`, `${label} State`, group),
        f(`${prefix}PostalCode`, `${prefix}.postalCode`, `${label} Postal Code`, group),
        f(`${prefix}Country`, `${prefix}.country`, `${label} Country`, group),
    ];
};

const QUOTATION_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    f('quotationCode', 'quotation.code', 'Quotation No.', 'Quotation'),
    f('quotationSubject', 'quotation.subject', 'Subject', 'Quotation'),
    f('quotationDate', 'quotation.date', 'Quotation Date', 'Quotation', 'date'),
    f('validUntil', 'quotation.validUntil', 'Valid Until', 'Quotation', 'date'),
    f('quoteStage', 'quotation.stage', 'Stage', 'Quotation', 'text', false),
    f('opportunityCode', 'quotation.opportunityCode', 'Opportunity No.', 'Quotation', 'text', false),
    f('preparedFor', 'quotation.preparedFor', 'Prepared For', 'Quotation', 'text', false),
    f('otherRef', 'quotation.otherRef', 'Other Reference', 'Quotation', 'text', false),
    f('validationPeriod', 'quotation.validationPeriod', 'Validation Period', 'Quotation', 'text', false),
    f('issuingCompany', 'quotation.issuingCompany', 'Issuing Company', 'Quotation', 'text', false),
    f('currency', 'quotation.currency', 'Currency', 'Quotation', 'text', false),
    // `1 USD = ₹84.25` on a quotation in another currency than INR; blank for INR (CRM-291).
    f('exchangeRate', 'quotation.exchangeRate', 'Exchange Rate', 'Quotation', 'text', false),
    f('remarks', 'quotation.remarks', 'Remarks', 'Quotation', 'multiline'),
    f('organizationName', 'customer.organizationName', 'Organization', 'Customer'),
    f('mailingName', 'customer.mailingName', 'Mailing Name', 'Customer', 'text', false),
    f('gstNo', 'customer.gstNo', 'Customer GSTIN', 'Customer'),
    f('contactName', 'customer.contactName', 'Contact Person', 'Customer'),
    f('contactMobile', 'customer.contactMobile', 'Contact Mobile', 'Customer'),
    f('contactEmail', 'customer.contactEmail', 'Contact Email', 'Customer'),
    ...address('billing', 'Billing Address', true),
    ...address('shipping', 'Shipping Address', false),
    f('salesPersonName', 'salesPerson.fullName', 'Sales Person', 'Sales Person'),
    f('salesPersonPhone', 'salesPerson.phone', 'Sales Person Phone', 'Sales Person'),
    f('salesPersonEmail', 'salesPerson.email', 'Sales Person Email', 'Sales Person'),
    f('totalAmount', 'totals.totalAmountFormatted', 'Gross Amount', 'Totals', 'currency', false),
    f('totalDiscount', 'totals.totalDiscountFormatted', 'Discount', 'Totals', 'currency'),
    f('lumpSumDiscount', 'totals.lumpSumDiscountFormatted', 'Lump Sum Discount', 'Totals', 'currency'),
    f('subtotal', 'totals.subtotalFormatted', 'Total Taxable Amount', 'Totals', 'currency'),
    f('actualBeforeTax', 'totals.actualBeforeTaxFormatted', 'Actual (Before Tax)', 'Totals', 'currency'),
    f('gstType', 'totals.gstTypeLabel', 'GST Type (IGST / CGST + SGST)', 'Totals', 'text', false),
    f('igst', 'totals.igstFormatted', 'IGST', 'Totals', 'currency', false),
    f('cgst', 'totals.cgstFormatted', 'CGST', 'Totals', 'currency', false),
    f('sgst', 'totals.sgstFormatted', 'SGST', 'Totals', 'currency', false),
    f('totalTax', 'totals.totalTaxFormatted', 'GST', 'Totals', 'currency'),
    f('roundOffAmount', 'totals.roundOffAmountFormatted', 'Round Off', 'Totals', 'currency'),
    f('grandTotal', 'totals.grandTotalFormatted', 'Grand Total', 'Totals', 'currency'),
    f('amountInWords', 'totals.amountInWords', 'Amount in Words', 'Totals'),
    f('paymentTerms', 'terms.paymentTerms', 'Payment Terms', 'Terms'),
    f('paymentTermsDescription', 'terms.paymentTermsDescription', 'Payment Terms Details', 'Terms', 'multiline'),
    f('termsAndCondition', 'terms.termsAndCondition', 'Terms & Conditions', 'Terms', 'text', false),
    f('termsAndConditionDescription', 'terms.termsAndConditionDescription', 'Terms & Conditions Details', 'Terms', 'multiline'),
];

/** A contract's fields (CRM-433), labelled as on the contract form; its organization and contact print as the Customer. */
const CONTRACT_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    f('contractNumber', 'contract.contractNumber', 'Contract Number', 'Contract'),
    f('contractTitle', 'contract.contractTitle', 'Contract Title', 'Contract'),
    f('contractStatus', 'contract.status', 'Status', 'Contract'),
    f('contractValue', 'contract.contractValue', 'Contract Value', 'Contract', 'currency'),
    f('contractType', 'contract.contractType', 'Contract Type', 'Contract'),
    f('startDate', 'contract.startDate', 'Contract Start Date', 'Contract', 'date'),
    f('endDate', 'contract.endDate', 'Contract End Date', 'Contract', 'date'),
    f('contractPeriod', 'contract.contractPeriod', 'Contract Period', 'Contract'),
    f('renewalReminderDate', 'contract.renewalReminderDate', 'Renewal Reminder Date', 'Contract', 'date', false),
    f('opportunity', 'contract.opportunity', 'Opportunity', 'Contract', 'text', false),
    f('tallySerialNo', 'contract.tallySerialNo', 'Tally Serial No', 'Contract', 'text', false),
    f('billNumber', 'contract.billNumber', 'Bill Number', 'Contract', 'text', false),
    f('billDate', 'contract.billDate', 'Bill Date', 'Contract', 'date', false),
    f('billAmount', 'contract.billAmount', 'Bill Amount', 'Contract', 'currency', false),
    f('description', 'contract.description', 'Description', 'Contract', 'multiline'),
    f('organizationName', 'customer.organizationName', 'Organization', 'Customer'),
    f('mailingName', 'customer.mailingName', 'Mailing Name', 'Customer', 'text', false),
    f('gstNo', 'customer.gstNo', 'Customer GSTIN', 'Customer'),
    f('contactName', 'customer.contactName', 'Contact Person', 'Customer'),
    f('contactMobile', 'customer.contactMobile', 'Contact Mobile', 'Customer'),
    f('contactEmail', 'customer.contactEmail', 'Contact Email', 'Customer'),
    ...address('billing', 'Billing Address', true),
    f('contractManagerName', 'contractManager.fullName', 'Contract Manager', 'Contract Manager'),
    f('contractManagerPhone', 'contractManager.phone', 'Contract Manager Phone', 'Contract Manager'),
    f('contractManagerEmail', 'contractManager.email', 'Contract Manager Email', 'Contract Manager'),
];

/**
 * Line-item column catalogue. The first ten (default order = array order) make up a new Line items block; the rest are
 * added from the builder's Add column picker (Jira CRM-368). Labels follow the quotation form and the Product Catalog.
 */
export const QUOTATION_LINE_ITEM_COLUMNS: LineItemColumnDefinition[] = [
    { key: 'srNo', label: 'Sr. No.', group: 'Line item', defaultVisible: true, align: 'center', widthPct: 6 },
    { key: 'productName', label: 'Item Name', group: 'Line item', defaultVisible: true, align: 'left' },
    { key: 'description', label: 'Description', group: 'Line item', defaultVisible: true, align: 'left' },
    { key: 'note', label: 'Note', group: 'Line item', defaultVisible: false, align: 'left' },
    // Same fields, labels, order and left alignment as the line items on the quotation form (Jira CRM-111).
    { key: 'quantity', label: 'Qty', group: 'Line item', defaultVisible: true, align: 'left', widthPct: 7 },
    { key: 'rate', label: 'Rate', group: 'Line item', defaultVisible: true, align: 'left', widthPct: 12 },
    { key: 'grossAmount', label: 'Gross Amount', group: 'Line item', defaultVisible: true, align: 'left', widthPct: 12 },
    { key: 'discount', label: 'Discount', group: 'Line item', defaultVisible: true, align: 'left', widthPct: 8 },
    { key: 'taxRate', label: 'GST', group: 'GST', defaultVisible: true, align: 'left', widthPct: 7 },
    { key: 'taxableAmount', label: 'Taxable Amount', group: 'Line item', defaultVisible: true, align: 'left', widthPct: 13 },
    { key: 'discountAmount', label: 'Discount Amount', group: 'Line item', defaultVisible: true, align: 'left', widthPct: 12, inNewTables: false },
    { key: 'productCode', label: 'Product No.', group: 'Product', defaultVisible: true, align: 'left', widthPct: 10, inNewTables: false },
    { key: 'hsnCode', label: 'HSN Code', group: 'Product', defaultVisible: true, align: 'left', widthPct: 10, inNewTables: false },
    { key: 'productCategory', label: 'Product Category', group: 'Product', defaultVisible: true, align: 'left', inNewTables: false },
    { key: 'productType', label: 'Type', group: 'Product', defaultVisible: true, align: 'left', inNewTables: false },
    { key: 'manufacturer', label: 'Manufacturer', group: 'Product', defaultVisible: true, align: 'left', inNewTables: false },
    { key: 'gstAmount', label: 'GST Amount', group: 'GST', defaultVisible: true, align: 'left', widthPct: 12, inNewTables: false },
    { key: 'cgstRate', label: 'CGST Rate', group: 'GST', defaultVisible: true, align: 'left', widthPct: 7, inNewTables: false },
    { key: 'cgst', label: 'CGST', group: 'GST', defaultVisible: true, align: 'left', widthPct: 11, inNewTables: false },
    { key: 'sgstRate', label: 'SGST Rate', group: 'GST', defaultVisible: true, align: 'left', widthPct: 7, inNewTables: false },
    { key: 'sgst', label: 'SGST', group: 'GST', defaultVisible: true, align: 'left', widthPct: 11, inNewTables: false },
    { key: 'igstRate', label: 'IGST Rate', group: 'GST', defaultVisible: true, align: 'left', widthPct: 7, inNewTables: false },
    { key: 'igst', label: 'IGST', group: 'GST', defaultVisible: true, align: 'left', widthPct: 11, inNewTables: false },
    { key: 'amountWithGst', label: 'Amount with GST', group: 'GST', defaultVisible: true, align: 'left', widthPct: 13, inNewTables: false },
];

/** Column key of a custom field of the line's product (Product Catalog's own custom fields). */
export const PRODUCT_CUSTOM_COLUMN_PREFIX = 'productCustom.';

// ─── Lists (Table block rows that repeat, Jira CRM-371) ─────────────────────────

/** Every list's first field: the repeated row's number after sorting and the limit. */
const ROW_NO_FIELD: PdfListFieldDefinition = { key: TABLE_ROW_NO_KEY, label: 'Row No.', type: 'number' };

/** Line-item values that are numbers (amounts are in the quotation's currency); the rest print as text. */
const LINE_ITEM_FIELD_TYPES: Readonly<Record<string, PdfListFieldDefinition['type']>> = {
    srNo: 'number',
    description: 'multiline',
    note: 'multiline',
    quantity: 'number',
    rate: 'currency',
    grossAmount: 'currency',
    discountAmount: 'currency',
    taxableAmount: 'currency',
    gstAmount: 'currency',
    cgst: 'currency',
    sgst: 'currency',
    igst: 'currency',
    amountWithGst: 'currency',
};

/** The issuing company's active bank accounts: the Company Bank fields, per account. */
const BANK_ACCOUNT_LIST: PdfListDefinition = {
    key: 'company.bankAccounts',
    label: 'Bank accounts',
    fields: [ROW_NO_FIELD, ...COMPANY_BANK_FIELDS.map((field): PdfListFieldDefinition => ({ key: field.path.slice('company.bank.'.length), label: field.label, type: field.type === 'multiline' ? 'multiline' : 'text' }))],
};

/** One entry per GST rate charged, split as the totals are (same keys and labels as the line items' GST columns). */
const GST_RATE_LIST: PdfListDefinition = {
    key: 'gstRates',
    label: 'GST by rate',
    fields: [
        ROW_NO_FIELD,
        { key: 'taxRate', label: 'GST', type: 'text' },
        { key: 'taxableAmount', label: 'Taxable Amount', type: 'currency' },
        { key: 'cgstRate', label: 'CGST Rate', type: 'text' },
        { key: 'cgst', label: 'CGST', type: 'currency' },
        { key: 'sgstRate', label: 'SGST Rate', type: 'text' },
        { key: 'sgst', label: 'SGST', type: 'currency' },
        { key: 'igstRate', label: 'IGST Rate', type: 'text' },
        { key: 'igst', label: 'IGST', type: 'currency' },
        { key: 'gstAmount', label: 'GST Amount', type: 'currency' },
        { key: 'amountWithGst', label: 'Amount with GST', type: 'currency' },
    ],
};

/** The totals' GST lines: "Add: IGST" (or "Add: CGST" and "Add: SGST"), each over every rate, as the Totals block prints them (CRM-374). */
const TAX_LINE_LIST: PdfListDefinition = {
    key: 'totals.taxRows',
    label: 'GST lines of the totals',
    fields: [ROW_NO_FIELD, { key: 'label', label: 'GST Line', type: 'text' }, { key: 'amount', label: 'Amount', type: 'currency' }],
};

/** The record's custom fields that have a value, in form order. */
const CUSTOM_FIELD_LIST: PdfListDefinition = {
    key: 'customList',
    label: 'Custom fields',
    fields: [ROW_NO_FIELD, { key: 'label', label: 'Field Name', type: 'text' }, { key: 'value', label: 'Value', type: 'multiline' }],
};

/** A quotation's lists; its line items carry every line-item column (product custom fields included). */
function quotationLists(lineItemColumns: readonly LineItemColumnDefinition[]): PdfListDefinition[] {
    const lineItems: PdfListDefinition = {
        key: 'lineItems',
        label: 'Line items',
        fields: [ROW_NO_FIELD, ...lineItemColumns.map((c): PdfListFieldDefinition => ({ key: c.key, label: c.label, type: LINE_ITEM_FIELD_TYPES[c.key] ?? 'text' }))],
    };
    return [lineItems, GST_RATE_LIST, TAX_LINE_LIST, BANK_ACCOUNT_LIST, CUSTOM_FIELD_LIST];
}

interface ModuleFieldConfig {
    /** FormFieldDefinition.module whose active custom fields are appended. */
    formModule: string;
    fields: PdfFieldDefinition[];
    lineItemColumns: LineItemColumnDefinition[];
    /** FormFieldDefinition.module of the line items' products, whose custom fields become `productCustom.<key>` columns. */
    productModule?: string;
    /** The lists a Table block can repeat over, given the module's line-item columns. */
    lists: (lineItemColumns: readonly LineItemColumnDefinition[]) => PdfListDefinition[];
    recordBlocks: readonly RecordBlockType[];
    /** Omitted = a quotation's (the block defaults in document/defaults.ts). */
    recordFields?: RecordFieldDefaults;
    ownerLabel: string;
}

const MODULE_FIELDS: Record<PdfModule, ModuleFieldConfig> = {
    QUOTATION: {
        formModule: 'quotations',
        fields: QUOTATION_FIELDS,
        lineItemColumns: QUOTATION_LINE_ITEM_COLUMNS,
        productModule: 'products',
        lists: quotationLists,
        recordBlocks: RECORD_BLOCKS,
        ownerLabel: 'Sales person',
    },
    CONTRACT: {
        formModule: 'contracts',
        fields: CONTRACT_FIELDS,
        lineItemColumns: [],
        lists: () => [BANK_ACCOUNT_LIST, CUSTOM_FIELD_LIST],
        recordBlocks: [],
        recordFields: { number: { path: 'contract.contractNumber', label: 'Contract No.' }, date: { path: 'contract.startDate', label: 'Start Date' }, until: { path: 'contract.endDate', label: 'End Date' } },
        ownerLabel: 'Contract manager',
    },
};

const CUSTOM_TYPE_MAP: Record<string, PdfFieldType> = {
    textarea: 'multiline',
    number: 'number',
    amount: 'currency',
    percentage: 'number',
    date: 'date',
    checkbox: 'boolean',
};

/** The static part of a module's registry (no database). */
export function getStaticFieldRegistry(module: PdfModule): PdfFieldRegistry {
    const config = MODULE_FIELDS[module];
    return {
        module,
        fields: [...config.fields],
        lineItemColumns: [...config.lineItemColumns],
        lists: config.lists(config.lineItemColumns),
        recordBlocks: [...config.recordBlocks],
        ...(config.recordFields ? { recordFields: config.recordFields } : {}),
        ownerLabel: config.ownerLabel,
    };
}

export interface CustomFieldMeta {
    fieldKey: string;
    label: string;
    fieldType: string;
}

/**
 * The admin-defined custom fields a module's PDFs can print: the record's own (`custom.<fieldKey>` fields) and those of
 * its line items' products (`productCustom.<fieldKey>` columns, Jira CRM-368).
 */
export interface PdfCustomFields {
    record: CustomFieldMeta[];
    product: CustomFieldMeta[];
}

/** Active admin-defined custom fields of a form module, in form order. */
async function loadFormCustomFields(formModule: string): Promise<CustomFieldMeta[]> {
    const rows = await prisma.formFieldDefinition.findMany({
        where: { module: formModule, isActive: true, isSystem: false },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
        select: { fieldKey: true, label: true, fieldType: true, validationRulesJson: true },
    });
    return rows.filter((r) => !isFieldTombstoned(r.validationRulesJson)).map(({ fieldKey, label, fieldType }) => ({ fieldKey, label, fieldType }));
}

/** The module's custom fields and its line items' products' custom fields. */
export async function loadCustomFieldMeta(module: PdfModule): Promise<PdfCustomFields> {
    const { formModule, productModule } = MODULE_FIELDS[module];
    const [record, product] = await Promise.all([loadFormCustomFields(formModule), productModule ? loadFormCustomFields(productModule) : Promise.resolve([])]);
    return { record, product };
}

/** Static fields + `custom.<fieldKey>` entries (hidden by default) + a `productCustom.<fieldKey>` column per product custom field. */
export function buildFieldRegistry(module: PdfModule, customFields: PdfCustomFields): PdfFieldRegistry {
    const base = getStaticFieldRegistry(module);
    const custom = customFields.record.map((c) => f(c.fieldKey, `custom.${c.fieldKey}`, c.label, 'Custom Fields', CUSTOM_TYPE_MAP[c.fieldType] ?? 'text', false));
    const productColumns = customFields.product.map(
        (c): LineItemColumnDefinition => ({
            key: `${PRODUCT_CUSTOM_COLUMN_PREFIX}${c.fieldKey}`,
            label: c.label,
            group: 'Product',
            defaultVisible: true,
            align: 'left',
            inNewTables: false,
        }),
    );
    const lineItemColumns = [...base.lineItemColumns, ...productColumns];
    return { ...base, fields: [...base.fields, ...custom], lineItemColumns, lists: MODULE_FIELDS[module].lists(lineItemColumns) };
}

export async function getFieldRegistry(module: PdfModule): Promise<PdfFieldRegistry> {
    return buildFieldRegistry(module, await loadCustomFieldMeta(module));
}
