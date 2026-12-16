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
    f('companyGstNumber', 'company.companyGstNumber', 'Company GST Number', 'Company'),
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
    f('gstNumber', 'customer.gstNumber', 'Customer GST Number', 'Customer'),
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
    f('invoiceNo', 'contract.invoiceNo', 'Invoice No', 'Contract', 'text', false),
    f('invoiceDate', 'contract.invoiceDate', 'Invoice Date', 'Contract', 'date', false),
    f('billAmount', 'contract.billAmount', 'Bill Amount', 'Contract', 'currency', false),
    f('description', 'contract.description', 'Description', 'Contract', 'multiline'),
    f('organizationName', 'customer.organizationName', 'Organization', 'Customer'),
    f('mailingName', 'customer.mailingName', 'Mailing Name', 'Customer', 'text', false),
    f('gstNumber', 'customer.gstNumber', 'Customer GST Number', 'Customer'),
    f('contactName', 'customer.contactName', 'Contact Person', 'Customer'),
    f('contactMobile', 'customer.contactMobile', 'Contact Mobile', 'Customer'),
    f('contactEmail', 'customer.contactEmail', 'Contact Email', 'Customer'),
    ...address('billing', 'Billing Address', true),
    f('contractManagerName', 'contractManager.fullName', 'Contract Manager', 'Contract Manager'),
    f('contractManagerPhone', 'contractManager.phone', 'Contract Manager Phone', 'Contract Manager'),
    f('contractManagerEmail', 'contractManager.email', 'Contract Manager Email', 'Contract Manager'),
];

/** The Customer group of a record that prints an organization and its contact person (CRM-442). */
const CUSTOMER_FIELDS: PdfFieldDefinition[] = [
    f('organizationName', 'customer.organizationName', 'Organization', 'Customer'),
    f('mailingName', 'customer.mailingName', 'Mailing Name', 'Customer', 'text', false),
    f('gstNumber', 'customer.gstNumber', 'Customer GST Number', 'Customer'),
    f('contactName', 'customer.contactName', 'Contact Person', 'Customer'),
    f('contactMobile', 'customer.contactMobile', 'Contact Mobile', 'Customer'),
    f('contactEmail', 'customer.contactEmail', 'Contact Email', 'Customer'),
];

/** The record's owner under `alias` (`assignedTo.fullName`), labelled as on its form ("Assigned to", "Developer"). */
const ownerFields = (alias: string, label: string, group: PdfFieldGroup): PdfFieldDefinition[] => [
    f(`${alias}Name`, `${alias}.fullName`, label, group),
    f(`${alias}Phone`, `${alias}.phone`, `${label} Phone`, group),
    f(`${alias}Email`, `${alias}.email`, `${label} Email`, group),
];

/** `alias.key` fields of one group, labelled as on the record's form: [key, label, type?, defaultVisible?]. */
const recordFields = (alias: string, group: PdfFieldGroup, rows: [key: string, label: string, type?: PdfFieldType, defaultVisible?: boolean][]): PdfFieldDefinition[] =>
    rows.map(([key, label, type = 'text', defaultVisible = true]) => f(`${alias}.${key}`, `${alias}.${key}`, label, group, type, defaultVisible));

/** The quotation's totals without its terms: what an opportunity's line items add up to (CRM-442). */
const TOTALS_FIELDS = QUOTATION_FIELDS.filter((field) => field.group === 'Totals');

const OPPORTUNITY_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    ...recordFields('opportunity', 'Opportunity', [
        ['opportunityCode', 'Opportunity No.'],
        // Printed from a sub-opportunity only (CRM-474): its own number, e.g. OP-00117-S1.
        ['subOpportunityCode', 'Sub-opportunity No.', 'text', false],
        ['opportunityName', 'Opportunity Name'],
        ['createdAt', 'Created On', 'date'],
        ['salesStage', 'Sales Stage'],
        ['type', 'Type'],
        ['leadSource', 'Lead Source'],
        ['referredBy', 'Referred By', 'text', false],
        ['partnerCompany', 'Partner Company', 'text', false],
        ['leadGivenBy', 'Lead Given By', 'text', false],
        ['productCategory', 'Product Category'],
        ['actualBeforeTax', 'Actual (Before Tax)', 'currency', false],
        ['advanceAmount', 'Advance Amount', 'currency', false],
        ['followupType', 'Followup Type', 'text', false],
        ['customerResponse', 'Customer Response', 'text', false],
        ['nextFollowupDate', 'Next Followup Date', 'date', false],
        ['invoiceNo', 'Invoice No', 'text', false],
        ['invoiceDate', 'Invoice Date', 'date', false],
        ['remarks', 'Remarks', 'multiline'],
        ['description', 'Description', 'multiline', false],
    ]),
    ...CUSTOMER_FIELDS,
    ...address('billing', 'Billing Address', true),
    ...address('shipping', 'Shipping Address', false),
    f('salesPersonName', 'salesPerson.fullName', 'Assigned to', 'Sales Person'),
    f('salesPersonPhone', 'salesPerson.phone', 'Assigned to Phone', 'Sales Person'),
    f('salesPersonEmail', 'salesPerson.email', 'Assigned to Email', 'Sales Person'),
    ...TOTALS_FIELDS,
];

const LEAD_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    ...recordFields('lead', 'Lead', [
        ['leadCode', 'Lead No.'],
        ['name', 'Name'],
        ['mobile', 'Mobile'],
        ['otherPhone', 'Other Phone', 'text', false],
        ['emailAddress', 'Email Address'],
        ['designation', 'Designation'],
        ['department', 'Department', 'text', false],
        ['organizationName', 'Organization Name'],
        ['tradeName', 'Trade Name', 'text', false],
        ['mailingName', 'Mailing Name', 'text', false],
        ['registrationType', 'Registration Type', 'text', false],
        ['gstNumber', 'GST Number'],
        ['turnover', 'Turnover', 'text', false],
        ['noOfEmployee', 'No of Employee', 'text', false],
        ['leadSource', 'Lead Source'],
        ['leadType', 'Lead Type'],
        ['status', 'Status'],
        ['rating', 'Rating', 'text', false],
        ['referredBy', 'Referred By', 'text', false],
        ['partnerCompany', 'Partner Company', 'text', false],
        ['followupType', 'Followup Type', 'text', false],
        ['customerResponse', 'Customer Response', 'text', false],
        ['nextFollowupDate', 'Next Followup Date', 'date'],
        ['productCategory', 'Product Category'],
        ['remarks', 'Remarks', 'multiline'],
        ['description', 'Description', 'multiline', false],
    ]),
    ...CUSTOMER_FIELDS,
    ...address('billing', 'Billing Address', true),
    ...address('shipping', 'Shipping Address', false),
    ...ownerFields('assignedTo', 'Assigned to', 'Assigned To'),
];

const ORGANIZATION_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    ...recordFields('organization', 'Organization', [
        ['accountCode', 'Organization No.'],
        ['organizationName', 'Organization Name'],
        ['tradeName', 'Trade Name'],
        ['mailingName', 'Mailing Name', 'text', false],
        ['emailAddress', 'Email Address'],
        ['natureOfBusiness', 'Nature of Business'],
        ['typeOfEntity', 'Type of Entity'],
        ['customerType', 'Customer Type'],
        ['natureOfPartner', 'Nature of Partner', 'text', false],
        ['accountStatus', 'Account Status'],
        ['sapCodeTallyId', 'SAP Code / Tally ID', 'text', false],
        ['showroomBranchCode', 'Showroom / Branch Code', 'text', false],
        ['leadSource', 'Lead Source', 'text', false],
        ['annualTurnover', 'Annual Turnover', 'text', false],
        ['numberOfEmployees', 'Number of Employees', 'text', false],
        ['memberOf', 'Member of (Parent Corporation)', 'text', false],
        ['activeAmc', 'Active AMC', 'text', false],
        ['activeCloud', 'Active Cloud', 'text', false],
        ['tallySerialNos', 'Tally Serial Numbers'],
        ['addDescriptionAndScope', 'Add Description & Scope', 'multiline'],
    ]),
    ...recordFields('organization', 'Tax & Bank', [
        ['registrationType', 'Registration Type'],
        ['gstNumber', 'GST Number'],
        ['panNumber', 'PAN Number'],
        ['tanNumber', 'TAN Number', 'text', false],
        ['cinNo', 'CIN No', 'text', false],
        ['msmeRegnNumber', 'MSME Regn. Number', 'text', false],
        ['accountName', 'Account Name', 'text', false],
        ['bankName', 'Bank Name', 'text', false],
        ['typeOfAccount', 'Type Of Account', 'text', false],
        ['accountNo', 'Account No', 'text', false],
        ['ifscCode', 'IFSC Code', 'text', false],
        ['bankAddress', 'Bank Address', 'multiline', false],
    ]),
    ...CUSTOMER_FIELDS,
    ...address('billing', 'Billing Address', true),
    ...address('shipping', 'Shipping Address', true),
    ...ownerFields('assignedTo', 'Assigned to (Account Executive)', 'Assigned To'),
];

const CONTACT_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    ...recordFields('contact', 'Contact', [
        ['contactCode', 'Contact No.'],
        ['name', 'Name'],
        ['mobile', 'Mobile'],
        ['officePhone', 'Office Phone'],
        ['phone3', 'Phone 3', 'text', false],
        ['phone4', 'Phone 4', 'text', false],
        ['phone5', 'Phone 5', 'text', false],
        ['emailAddress', 'Email Address'],
        ['organizationName', 'Organization Name'],
        ['designation', 'Designation'],
        ['department', 'Department'],
        ['leftJob', 'Left Job', 'text', false],
        ['isPrimaryContact', 'Is Primary Contact', 'text', false],
        ['communicationType', 'Communication Type', 'text', false],
        ['doNotCall', 'Do Not Call (DND)', 'text', false],
        ['addDescription', 'Add Description', 'multiline'],
    ]),
    ...CUSTOMER_FIELDS,
    ...address('billing', 'Billing Address', true),
    ...address('shipping', 'Shipping Address', false),
    ...ownerFields('assignedTo', 'Assigned to', 'Assigned To'),
];

const TICKET_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    ...recordFields('ticket', 'Ticket', [
        ['ticketNumber', 'Ticket No.'],
        ['ticketSubject', 'Ticket Subject'],
        ['createdAt', 'Created On', 'date'],
        ['organizationName', 'Organization Name'],
        ['contact', 'Contact'],
        ['contactNumber', 'Contact Number'],
        ['contactEmail', 'Contact Email'],
        ['leftJob', 'Left Job', 'text', false],
        ['natureOfCall', 'Nature Of Call'],
        ['ticketPriority', 'Ticket Priority'],
        ['ticketStatus', 'Ticket Status'],
        ['source', 'Source'],
        ['supportType', 'Support Type'],
        ['supportMode', 'Support Mode'],
        ['dueDate', 'Due Date', 'date'],
        ['team', 'Helpdesk Team', 'text', false],
        ['amcFlag', 'AMC', 'text', false],
        ['cloudFlag', 'Cloud', 'text', false],
        ['accountAddress', 'Account Address', 'multiline', false],
        ['problemReported', 'Problem Reported', 'multiline'],
        ['problemObserved', 'Problem Observed', 'multiline'],
        ['rca', 'RCA (Root Cause Analysis)', 'multiline'],
        ['resolution', 'Resolution', 'multiline'],
        ['reasonForEscalatedCalls', 'Reason For Escalated Calls', 'multiline', false],
        ['addDescription', 'Add Description', 'multiline', false],
    ]),
    ...CUSTOMER_FIELDS,
    ...address('billing', 'Billing Address', true),
    ...address('shipping', 'Shipping Address', false),
    ...ownerFields('assignedTo', 'Assigned to', 'Assigned To'),
];

const DEVELOPMENT_PROJECT_FIELDS: PdfFieldDefinition[] = [
    ...COMPANY_FIELDS,
    ...COMPANY_BANK_FIELDS,
    ...recordFields('developmentProject', 'Development Project', [
        ['projectNumber', 'Project No.'],
        ['status', 'Status'],
        ['createdAt', 'Created On', 'date'],
        ['organizationName', 'Organization Name'],
        ['contact', 'Contact Person'],
        ['contactNumber', 'Contact Number'],
        ['contactEmail', 'Contact Email'],
        ['expectedCloseDate', 'Expected Close Date', 'date'],
        ['tallyRelease', 'Tally Release'],
        ['tallySerialNo', 'Tally Serial No'],
        ['projectAmount', 'Project Amount', 'currency'],
        ['advanceReceived', 'Advance Received'],
        ['advanceAmount', 'Advance Amount', 'currency'],
        ['requirements', 'Customization Requirement Checklist', 'multiline'],
        ['requirementNotes', 'Requirement Notes', 'multiline'],
        ['statusReason', 'Status Reason', 'multiline', false],
        ['deployedOn', 'Deployed On', 'date', false],
        ['deploymentNotes', 'Deployment Notes', 'multiline', false],
        ['closureDate', 'Closure Date', 'date', false],
        ['finalCustomizationList', 'Final Developed Customization List', 'multiline', false],
        ['finalRemarks', 'Final Remarks', 'multiline', false],
    ]),
    ...CUSTOMER_FIELDS,
    ...address('billing', 'Billing Address', true),
    ...ownerFields('developer', 'Developer', 'Developer'),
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

/** An opportunity's line items: the quotation's columns and the line's Tally Serial No (CRM-390, CRM-442). */
export const OPPORTUNITY_LINE_ITEM_COLUMNS: LineItemColumnDefinition[] = [
    ...QUOTATION_LINE_ITEM_COLUMNS,
    { key: 'tallySerialNo', label: 'Tally Serial No', group: 'Line item', defaultVisible: true, align: 'left', widthPct: 12, inNewTables: false },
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

/** A module without line items (contracts' shape, CRM-442): bank accounts and custom fields are its lists. */
function recordModule(formModule: string, fields: PdfFieldDefinition[], recordFields: RecordFieldDefaults, ownerLabel: string): ModuleFieldConfig {
    return { formModule, fields, lineItemColumns: [], lists: () => [BANK_ACCOUNT_LIST, CUSTOM_FIELD_LIST], recordBlocks: [], recordFields, ownerLabel };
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
    OPPORTUNITY: {
        formModule: 'opportunities',
        fields: OPPORTUNITY_FIELDS,
        lineItemColumns: OPPORTUNITY_LINE_ITEM_COLUMNS,
        productModule: 'products',
        lists: quotationLists,
        // Its products, their totals and the amount in words; an opportunity has no terms.
        recordBlocks: ['lineItems', 'totals', 'amountInWords'],
        recordFields: { number: { path: 'opportunity.opportunityCode', label: 'Opportunity No.' }, date: { path: 'opportunity.createdAt', label: 'Date' }, until: { path: 'opportunity.salesStage', label: 'Sales Stage' } },
        ownerLabel: 'Assigned to',
    },
    LEAD: recordModule('leads', LEAD_FIELDS, { number: { path: 'lead.leadCode', label: 'Lead No.' }, date: { path: 'lead.status', label: 'Status' }, until: { path: 'lead.nextFollowupDate', label: 'Next Followup' } }, 'Assigned to'),
    ORGANIZATION: recordModule(
        'organizations',
        ORGANIZATION_FIELDS,
        { number: { path: 'organization.accountCode', label: 'Organization No.' }, date: { path: 'organization.accountStatus', label: 'Status' }, until: { path: 'organization.gstNumber', label: 'GST Number' } },
        'Assigned to',
    ),
    CONTACT: recordModule('contacts', CONTACT_FIELDS, { number: { path: 'contact.contactCode', label: 'Contact No.' }, date: { path: 'contact.designation', label: 'Designation' }, until: { path: 'contact.organizationName', label: 'Organization' } }, 'Assigned to'),
    TICKET: recordModule('tickets', TICKET_FIELDS, { number: { path: 'ticket.ticketNumber', label: 'Ticket No.' }, date: { path: 'ticket.createdAt', label: 'Date' }, until: { path: 'ticket.ticketStatus', label: 'Status' } }, 'Assigned to'),
    DEVELOPMENT_PROJECT: recordModule(
        'development-projects',
        DEVELOPMENT_PROJECT_FIELDS,
        { number: { path: 'developmentProject.projectNumber', label: 'Project No.' }, date: { path: 'developmentProject.createdAt', label: 'Date' }, until: { path: 'developmentProject.expectedCloseDate', label: 'Expected Close' } },
        'Developer',
    ),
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
