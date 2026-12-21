import { SUB_OPPORTUNITY_PARENT_ONLY_FIELDS, type DrawerLayoutModule } from '@/lib/drawer-layout';
import { DEFAULT_CURRENCY, toLineItem, totalsOf } from '@/lib/line-items';

/**
 * Made-up records the Drawer Layout builder previews with until the admin picks a real one: every built-in field
 * filled, so each part of the layout shows something.
 */

const SAMPLE_LEAD: Record<string, unknown> = {
    id: '__sample',
    leadCode: 'LD-00042',
    name: 'Rohan Sharma',
    mobile: '+919876543210',
    otherPhone: '+912240001234',
    emailAddress: [
        { id: 'e1', email: 'rohan.sharma@sunrisedairy.in', isPrimary: true, isOptedOut: false },
        { id: 'e2', email: 'accounts@sunrisedairy.in', isPrimary: false, isOptedOut: false },
    ],
    organizationName: 'Sunrise Dairy Products Pvt Ltd',
    mailingName: 'Sunrise Dairy',
    tradeName: 'Sunrise',
    designation: 'Purchase Manager',
    department: 'Procurement',
    turnover: '25 - 50 Cr',
    noOfEmployee: '201 - 500',
    // Referred By goes with Lead Source CA / Reference.
    leadSource: 'Reference',
    referredBy: 'Anita Desai',
    productCategory: ['TallyPrime', 'Tally On Cloud', 'Biz Analyst'],
    followupType: 'Demo / Presentation',
    nextFollowupDate: '2026-11-28',
    nextFollowupTime: '11:30',
    remarks: 'Wants a demo of multi-branch billing for their 3 plants before the new financial year.',
    customerResponse: 'Interested',
    leadType: 'Inbound',
    rating: 'Hot',
    ratingReason: 'Demo booked within 7 days',
    status: 'In Discussion',
    assignedTo: 'Priya Mehta',
    description: 'Met at the Dairy Expo, Pune.',
    registrationType: 'Regular',
    gstNumber: '27AAACS1234F1ZS',
    primaryAddress: 'Plot 14, MIDC Industrial Area\nBhosari',
    primaryCity: 'Pune',
    primaryState: 'Maharashtra',
    primaryPostalCode: '411026',
    primaryCountry: 'IN',
    otherAddress: 'Warehouse 3, Chakan Road',
    otherCity: 'Chakan',
    otherState: 'Maharashtra',
    otherPostalCode: '410501',
    otherCountry: 'IN',
    customFields: {},
};

const email = (address: string, isPrimary = true) => ({ id: address, email: address, isPrimary, isOptedOut: false });

const SAMPLE_CONTACT: Record<string, unknown> = {
    id: '__sample',
    contactCode: 'CT-00118',
    name: 'Anita Desai',
    mobile: '+919820012345',
    officePhone: '+912266001122',
    phone3: '+919930055667',
    emailAddress: [email('anita.desai@sunrisedairy.in'), email('anita.d@gmail.com', false)],
    organizationName: 'Sunrise Dairy Products Pvt Ltd',
    leftJob: 'No',
    isPrimaryContact: true,
    designation: 'Finance Head',
    department: 'Accounts',
    assignedTo: 'Priya Mehta',
    communicationType: ['Call', 'WhatsApp'],
    doNotCall: false,
    addDescription: 'Signs off every purchase above ₹5 lakh. Prefers calls after 4 PM.',
    customFields: {},
};

const address = (prefix: string, street: string, city: string, state: string, pin: string) => ({
    [`${prefix}Address`]: street,
    [`${prefix}City`]: city,
    [`${prefix}State`]: state,
    [`${prefix}PostalCode`]: pin,
    [`${prefix}Country`]: 'IN',
});

const SAMPLE_ORGANIZATION: Record<string, unknown> = {
    id: '__sample',
    accountCode: 'AC-00057',
    organizationName: 'Sunrise Dairy Products Pvt Ltd',
    tradeName: 'Sunrise',
    mailingName: 'Sunrise Dairy',
    natureOfBusiness: 'Manufacturing',
    typeOfEntity: 'Private Limited',
    customerType: 'Partner',
    natureOfPartner: 'TALLY-3STAR PARTNER',
    accountStatus: 'Active',
    sapCodeTallyId: 'TLY-48213',
    showroomBranchCode: 'PUN-02',
    leadSource: 'Exhibition / Trade Show',
    referredBy: '',
    partnerCompany: '',
    annualTurnover: '25 - 50 Cr',
    numberOfEmployees: '201 - 500',
    memberOf: 'Sunrise Group',
    assignedTo: 'Priya Mehta',
    addDescriptionAndScope: 'Three plants around Pune. Runs TallyPrime on 40 seats with a cloud backup.',
    accountVerified: true,
    activeAmc: true,
    activeCloud: false,
    registrationType: 'Regular',
    gstNumber: '27AAACS1234F1ZS',
    panNumber: 'AAACS1234F',
    tanNumber: 'PNES12345A',
    cinNo: 'U15200MH2004PTC123456',
    msmeRegnNumber: 'UDYAM-MH-26-0012345',
    accountName: 'Sunrise Dairy Products Pvt Ltd',
    bankName: 'HDFC Bank',
    typeOfAccount: 'Current',
    accountNo: '50200012345678',
    ifscCode: 'HDFC0000123',
    bankAddress: 'FC Road, Shivajinagar, Pune',
    ...address('billing', 'Plot 14, MIDC Industrial Area\nBhosari', 'Pune', 'Maharashtra', '411026'),
    ...address('shipping', 'Warehouse 3, Chakan Road', 'Chakan', 'Maharashtra', '410501'),
    customFields: {},
};

// Same line item shape and math as the forms (Jira CRM-111).
const LINE_ITEMS = [
    toLineItem({ id: 'li1', productName: 'TallyPrime Gold (Multi-user)', description: 'Perpetual licence with 1 year TSS', quantity: 2, rate: 64800, discount: 10, taxRate: '18%' }),
    toLineItem({ id: 'li2', productName: 'Tally On Cloud', description: '10 users, yearly plan', quantity: 1, rate: 48000, discount: 0, taxRate: '18%' }),
];
const LUMP_SUM_DISCOUNT = 2000;
const SUMMARY_OPTIONS = { lumpSumDiscount: LUMP_SUM_DISCOUNT, roundOff: true, gstType: 'IGST' } as const;
const TOTALS = { lineItems: LINE_ITEMS, ...SUMMARY_OPTIONS, ...totalsOf(LINE_ITEMS, SUMMARY_OPTIONS) };

/** Two made-up sub-opportunities and the Billing summary they give the sample opportunity (CRM-633). */
const sampleSub = (n: number, status: string, grandTotal: number, invoiceNo: string, invoiceDate: string) => ({
    id: `__sample-sub-${n}`,
    subOpportunityCode: `OP-00031-S${n}`,
    opportunityId: '__sample',
    opportunityCode: 'OP-00031',
    status,
    invoiceNo,
    invoiceDate,
    grandTotal,
});
// Half the deal Closed Won, a fifth In Process, the rest left (newest first, as the Billing card lists them).
const SAMPLE_CLOSED_WON = Math.round(TOTALS.grandTotal * 0.5);
const SAMPLE_IN_PROCESS = Math.round(TOTALS.grandTotal * 0.2);
const SAMPLE_SUBS = [sampleSub(2, 'In Process', SAMPLE_IN_PROCESS, '', ''), sampleSub(1, 'Closed Won', SAMPLE_CLOSED_WON, 'INV-2026-0415', '2026-11-24')];
const SAMPLE_BILLING = {
    subOpportunityNos: SAMPLE_SUBS.map((sub) => sub.subOpportunityCode),
    billingStatus: 'Partly billed',
    closedWonAmount: SAMPLE_CLOSED_WON,
    inProcessAmount: SAMPLE_IN_PROCESS,
    leftToBill: TOTALS.grandTotal - SAMPLE_CLOSED_WON - SAMPLE_IN_PROCESS,
    subOpportunities: SAMPLE_SUBS,
};

const SAMPLE_OPPORTUNITY: Record<string, unknown> = {
    id: '__sample',
    opportunityCode: 'OP-00031',
    organizationName: 'Sunrise Dairy Products Pvt Ltd',
    contact: 'Rohan Sharma',
    contactNumber: '+919876543210',
    contactEmail: 'rohan.sharma@sunrisedairy.in',
    referredBy: 'Anita Desai',
    leadGivenBy: 'Priya Mehta',
    type: 'New Business',
    // Referred By goes with Lead Source CA / Reference.
    leadSource: 'Reference',
    salesStage: 'Negotiation',
    advanceAmount: 25000,
    followupType: 'Demo / Presentation',
    customerResponse: 'Interested',
    nextFollowupDate: '2026-11-28',
    nextFollowupTime: '11:30',
    assignedTo: 'Priya Mehta',
    productCategory: ['TallyPrime', 'Tally On Cloud'],
    remarks: 'Send the revised price with the cloud bundle before Friday.',
    description: 'Move all three plants onto one company with branch-wise billing.',
    invoiceNo: 'INV-2026-0412',
    invoiceDate: '2026-11-20',
    commission: 'Yes',
    commissionAmount: 12500,
    commissionType: 'Other',
    accountName: 'Rohit Verma',
    accountNo: '50200012345678',
    bankName: 'HDFC Bank',
    ifscCode: 'HDFC0001234',
    panNumber: 'ABCPV1234K',
    addDocument: 'Yes',
    documentNo: 'PO-2026-0188',
    documentDate: '2026-11-18',
    documentFile: { id: '__sample', fileName: 'Sunrise-Dairy-PO.pdf', mimeType: 'application/pdf', sizeBytes: 248320, url: '' },
    ...TOTALS,
    // Opportunity lines carry a Tally Serial No (CRM-390).
    lineItems: LINE_ITEMS.map((line, index) => (index === 0 ? { ...line, tallySerialNo: '780012345' } : line)),
    ...SAMPLE_BILLING,
    customFields: {},
};

const SAMPLE_QUOTATION: Record<string, unknown> = {
    id: '__sample',
    quotationCode: 'QT-00019',
    opportunity: 'Sunrise Dairy · Multi-branch billing',
    productCategory: ['TallyPrime', 'Tally On Cloud'],
    company: 'Nandini Infosystems',
    quotationDate: '2026-11-21',
    validationPeriod: '30 Days',
    validUntil: '2026-12-21',
    quoteStage: 'Negotiation',
    preparedFor: 'Rohan Sharma',
    assignedTo: 'Priya Mehta',
    otherRef: 'PO-REQ-778',
    termsAndCondition: 'Standard Terms',
    termsAndConditionDescription: 'Prices exclude on-site training beyond 2 days.',
    paymentTerms: '50% Advance',
    paymentTermsDescription: 'Balance within 15 days of installation.',
    remarks: 'Customer asked for the cloud plan to start in January.',
    organizationName: 'Sunrise Dairy Products Pvt Ltd',
    tradeName: 'Sunrise',
    mailingName: 'Sunrise Dairy',
    gstNumber: '27AAACS1234F1ZS',
    contact: 'Rohan Sharma',
    contactNumber: '+919876543210',
    contactEmail: 'rohan.sharma@sunrisedairy.in',
    ...address('billing', 'Plot 14, MIDC Industrial Area\nBhosari', 'Pune', 'Maharashtra', '411026'),
    ...address('shipping', 'Warehouse 3, Chakan Road', 'Chakan', 'Maharashtra', '410501'),
    currency: DEFAULT_CURRENCY,
    ...TOTALS,
    customFields: {},
};

const SAMPLE_PRODUCT: Record<string, unknown> = {
    id: '__sample',
    productCode: 'PR-00007',
    productName: 'TallyPrime Gold (Multi-user)',
    productCategory: 'TallyPrime',
    type: 'License',
    manufacturer: 'Tally Solutions',
    hsnCode: '997331',
    cost: '52000',
    mrp: '64800',
    msp: '58000',
    taxRate: '18%',
    discount: '10',
    contractCreate: 'Yes',
    contractTitle: 'Tally AMC',
    showTallySerial: 'Yes',
    tallySerialRequired: 'Yes',
    multipleTallySerials: 'No',
    description: 'Unlimited users on one LAN, with remote access and a year of Tally Software Services.',
    termsAndConditions: 'Licence is non-transferable once activated.',
    customFields: {},
};

const SAMPLE_TICKET: Record<string, unknown> = {
    id: '__sample',
    ticketNumber: 'TK-00264',
    ticketSubject: 'GST returns not syncing after the update',
    organizationName: 'Sunrise Dairy Products Pvt Ltd',
    contact: 'Anita Desai',
    contactNumber: '+919820012345',
    contactEmail: 'anita.desai@sunrisedairy.in',
    leftJob: 'No',
    natureOfCall: 'Software Issue',
    ticketPriority: 'High',
    ticketStatus: 'In Progress',
    source: 'Call',
    supportType: 'AMC',
    supportMode: 'Remote',
    dueDate: '2026-11-25T18:00',
    team: 'Tally Support',
    assignedTo: 'Priya Mehta',
    accountAddress: 'Plot 14, MIDC Industrial Area, Bhosari, Pune',
    problemReported: 'GSTR-1 upload fails with a connection error since Monday.',
    problemObserved: 'Proxy settings were reset by the update.',
    rca: 'Windows update replaced the proxy configuration.',
    resolution: 'Restored the proxy and re-sent GSTR-1.',
    reasonForEscalatedCalls: '',
    addDescription: 'Customer wants a call before the next update.',
    amcFlag: true,
    cloudFlag: false,
    customFields: {},
};

const SAMPLE_CONTRACT: Record<string, unknown> = {
    id: '__sample',
    contractNumber: 'CTR-0042',
    contractTitle: 'Tally TSS',
    status: 'Signed',
    contractValue: '13500',
    assignedTo: 'Priya Mehta',
    organizationName: 'BARKYARD PRIVATE LIMITED',
    contact: 'Kavita Iyer',
    opportunity: 'TallyPrime Silver renewal',
    tallySerialNo: '780045612',
    startDate: '2026-12-01',
    endDate: '2027-12-31',
    contractPeriod: '13 Months',
    renewalReminderDate: '2027-12-16T11:00',
    contractType: ['No of Visit', 'Remote Support'],
    allocatedVisits: '4',
    invoiceNo: 'INV-2026-0518',
    invoiceDate: '2026-12-01',
    billAmount: '13500',
    description: 'Yearly TSS with four on-site visits; remote support on call during office hours.',
    customFields: {},
};

/** A sub-opportunity billing part of the sample opportunity: its details, less the parent-only fields (CRM-617). */
const SAMPLE_SUB_OPPORTUNITY: Record<string, unknown> = {
    ...Object.fromEntries(Object.entries(SAMPLE_OPPORTUNITY).filter(([key]) => !(SUB_OPPORTUNITY_PARENT_ONLY_FIELDS as readonly string[]).includes(key) && !(key in SAMPLE_BILLING))),
    subOpportunityCode: 'OP-00031-S1',
    status: 'In Process',
    invoiceNo: 'INV-2026-0415',
    invoiceDate: '2026-11-24',
};

const SAMPLE_REFERRAL: Record<string, unknown> = {
    id: '__sample',
    name: 'Rajesh Khanna',
    mobile: '+919811022334',
    officePhone: '+911141002200',
    emailAddress: [email('rajesh@khannaassociates.in')],
    companyName: 'KHANNA & ASSOCIATES',
    designation: 'Director / Partner',
    department: 'Finance & Accounts',
    assignedTo: 'Priya Mehta',
    status: 'Active',
    customFields: {},
};

export const SAMPLE_RECORDS: Record<DrawerLayoutModule, Record<string, unknown>> = {
    leads: SAMPLE_LEAD,
    contacts: SAMPLE_CONTACT,
    organizations: SAMPLE_ORGANIZATION,
    opportunities: SAMPLE_OPPORTUNITY,
    'sub-opportunities': SAMPLE_SUB_OPPORTUNITY,
    quotations: SAMPLE_QUOTATION,
    products: SAMPLE_PRODUCT,
    tickets: SAMPLE_TICKET,
    contracts: SAMPLE_CONTRACT,
    referrals: SAMPLE_REFERRAL,
};

export const SAMPLE_RECORD_ID = '__sample';
