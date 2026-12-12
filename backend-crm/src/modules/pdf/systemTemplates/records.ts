import { OPPORTUNITY_LINE_ITEM_COLUMNS } from '../fieldRegistry.js';
import { createBlock, DEFAULT_THEME, DOCUMENT_VERSION, lineItemColumnFrom, withDescriptionUnderName, type Block, type Section, type ShowRule, type Style } from '../document/index.js';
import type { PdfModule } from '../pdf.types.js';
import { address, box, caption, details, field, group, logo, make, section, standardFooter, text, title, type SystemTemplate } from './types.js';

/**
 * The built-in templates of the record modules added in CRM-442 (opportunity, lead, organization, contact, ticket,
 * development project), all on one layout as the Contract one: company and record details, the customer and the
 * record's owner side by side, the record's details in two columns, its long texts, custom fields and signatures.
 */

type Rows = [path: string, label: string][];

interface RecordLayout {
    key: string;
    module: PdfModule;
    name: string;
    description: string;
    /** The big heading top right (`TICKET`). */
    heading: string;
    /** The record's number, date… under the heading. */
    headerRows: Rows;
    /** A line under the header (subject, name), if any. */
    subtitle?: string;
    /** The owner card's caption and context key (`assignedTo`). */
    owner: { caption: string; alias: string };
    /** Two columns of captioned details. */
    left: [caption: string, rows: Rows];
    right: [caption: string, rows: Rows];
    /** Long texts, each under its caption (printed only when filled). */
    texts: [path: string, label: string][];
    /** Blocks right under the customer and owner (an opportunity's products). */
    middle?: Section[];
    footerNote: string;
    /** The owner's signature caption ("Support Engineer"). */
    signatureCaption: string;
}

const card: Style = { background: '#f8fafc', border: { width: 1, style: 'solid' as const, color: '#e2e8f0', radius: 6, sides: { top: true, right: true, bottom: true, left: true } }, padding: box(3) };
const detailsProps = { labelWidthPct: 45, valueBold: false } as const;

function customerCard(): Block {
    return group(
        [
            caption('Customer'),
            title([{ field: 'customer.organizationName' }], 3, { fontSize: 10.5, margin: box(0) }),
            address('billing', ''),
            field('customer.gstNo', 'GSTIN'),
            field('customer.contactName', 'Contact Person', { margin: box(1.5, 0, 0, 0) }),
            field('customer.contactMobile', 'Mobile'),
            field('customer.contactEmail', 'Email'),
        ],
        card,
    );
}

function ownerCard(owner: RecordLayout['owner']): Block {
    return group(
        [
            caption(owner.caption),
            title([{ field: `${owner.alias}.fullName` }], 3, { fontSize: 10.5, margin: box(0) }),
            field(`${owner.alias}.phone`, 'Phone'),
            field(`${owner.alias}.email`, 'Email'),
        ],
        card,
    );
}

/** A captioned long text that drops out with its caption when the record has none (a show rule on the group). */
function longText(path: string, label: string): Block {
    const filled: ShowRule = { action: 'show', when: { match: 'all', conditions: [{ field: path, op: 'not_empty' }] } };
    return group([caption(label, { margin: box(0, 0, 0.8, 0) }), field(path, label, {}, { showLabel: false })], { padding: box(3, 0, 0, 0) }, filled);
}

function recordTemplate(layout: RecordLayout): SystemTemplate {
    return {
        key: layout.key,
        module: layout.module,
        name: layout.name,
        description: layout.description,
        isDefaultCandidate: true,
        build: () => ({
            version: DOCUMENT_VERSION,
            page: { size: 'A4', orientation: 'portrait', margins: { top: 12, right: 12, bottom: 18, left: 12, header: 0, footer: 5 }, headerOn: 'everyPage' },
            theme: { ...DEFAULT_THEME },
            header: [],
            body: [
                section(
                    [58, 42],
                    [
                        [
                            logo(13, { margin: box(0, 0, 1, 0) }),
                            title([{ field: 'company.companyName' }], 3, { margin: box(0, 0, 0.5, 0) }),
                            text([[{ field: 'company.companyAddress' }]], { fontSize: 8.5, color: '#475569' }, true),
                            field('company.companyPhone', 'Phone'),
                            field('company.companyEmail', 'Email'),
                            field('company.companyGstin', 'GSTIN'),
                        ],
                        [
                            // A long heading ("DEVELOPMENT PROJECT") a size smaller, so it stays on one line.
                            title([layout.heading], 1, { textAlign: 'right', color: 'accent', fontSize: layout.heading.length > 14 ? 15 : 20, letterSpacing: 2, margin: box(0, 0, 1, 0) }),
                            details(layout.headerRows, { labelWidthPct: 45 }),
                        ],
                    ],
                    { padding: box(0, 0, 2, 0), border: { width: 2, style: 'solid', color: 'accent', radius: 0, sides: { top: false, right: false, bottom: true, left: false } } },
                ),
                ...(layout.subtitle ? [section([100], [[{ ...title([{ field: layout.subtitle }], 2, { fontSize: 14, margin: box(4, 0, 0, 0) }), hideIfEmpty: true }]])] : []),
                section([47, 6, 47], [[customerCard()], [], [ownerCard(layout.owner)]], { margin: box(3, 0, 0, 0) }),
                ...(layout.middle ?? []),
                section(
                    [47, 6, 47],
                    [
                        [caption(layout.left[0]), details(layout.left[1], detailsProps)],
                        [],
                        [caption(layout.right[0]), details(layout.right[1], detailsProps)],
                    ],
                    { margin: box(4, 0, 0, 0) },
                ),
                section([100], [layout.texts.map(([path, label]) => longText(path, label))]),
                section([100], [[make('customFields', (b) => ({ ...b, props: { ...b.props, title: 'Other Details' } }))]]),
                section(
                    [47, 6, 47],
                    [
                        [text([['For ', { field: 'company.companyName', bold: true }]]), make('signature', (b) => ({ ...b, props: { ...b.props, source: 'salesPerson', caption: layout.signatureCaption, align: 'left' } }))],
                        [],
                        [text([['For ', { field: 'customer.organizationName', bold: true }]]), make('signature', (b) => ({ ...b, props: { ...b.props, caption: 'Customer signature, name and date', align: 'left' } }))],
                    ],
                    { margin: box(8, 0, 0, 0), avoidPageBreak: true },
                ),
            ],
            footer: standardFooter(layout.footerNote),
        }),
    };
}

/** The opportunity's products: the line items with each line's Tally Serial No, then the amount in words and the totals. */
function opportunityProducts(): Section[] {
    const input = { lineItemColumns: OPPORTUNITY_LINE_ITEM_COLUMNS };
    const items = createBlock('lineItems', input);
    const serial = OPPORTUNITY_LINE_ITEM_COLUMNS.find((c) => c.key === 'tallySerialNo')!;
    // The serial beside the item name; Gross Amount left out so the name has room (Qty × Rate is beside it).
    const columns = items.props.columns.flatMap((c) => (c.key === 'productName' ? [c, { ...lineItemColumnFrom(serial), widthPct: 11 }] : c.key === 'grossAmount' ? [{ ...c, visible: false }] : [c]));
    return [
        section([100], [[caption('Products', { margin: box(5, 0, 1, 0) }), { ...items, props: { ...items.props, columns: withDescriptionUnderName(columns) } }]]),
        section([55, 45], [[createBlock('amountInWords', input)], [createBlock('totals', input)]], { margin: box(2, 0, 0, 0), avoidPageBreak: true }, [{ padding: box(0, 4, 0, 0) }, {}]),
    ];
}

export const opportunityTemplate = recordTemplate({
    key: 'opportunity-standard',
    module: 'OPPORTUNITY',
    name: 'Opportunity',
    description: 'Company and opportunity details, customer and owner, sales details, the products with their Tally serial numbers, totals and amount in words, remarks and signatures.',
    heading: 'OPPORTUNITY',
    headerRows: [
        ['opportunity.opportunityCode', 'Opportunity No.'],
        ['opportunity.createdAt', 'Date'],
        ['opportunity.salesStage', 'Sales Stage'],
    ],
    subtitle: 'opportunity.opportunityName',
    owner: { caption: 'Assigned to', alias: 'salesPerson' },
    left: [
        'Opportunity',
        [
            ['opportunity.type', 'Type'],
            ['opportunity.leadSource', 'Lead Source'],
            ['opportunity.productCategory', 'Product Category'],
            ['opportunity.nextFollowupDate', 'Next Followup'],
        ],
    ],
    right: [
        'Billing',
        [
            ['opportunity.actualBeforeTax', 'Actual (Before Tax)'],
            ['opportunity.advanceAmount', 'Advance Amount'],
            ['opportunity.invoiceNo', 'Invoice No'],
            ['opportunity.invoiceDate', 'Invoice Date'],
        ],
    ],
    middle: opportunityProducts(),
    texts: [
        ['opportunity.remarks', 'Remarks'],
        ['opportunity.description', 'Description'],
    ],
    footerNote: '*This is a computer generated document*',
    signatureCaption: 'Assigned to',
});

export const leadTemplate = recordTemplate({
    key: 'lead-standard',
    module: 'LEAD',
    name: 'Lead',
    description: 'Company and lead details, the contact person and organization, pipeline and follow-up, product categories and remarks.',
    heading: 'LEAD',
    headerRows: [
        ['lead.leadCode', 'Lead No.'],
        ['lead.status', 'Status'],
        ['lead.leadSource', 'Lead Source'],
    ],
    owner: { caption: 'Assigned to', alias: 'assignedTo' },
    left: [
        'Contact Person',
        [
            ['lead.name', 'Name'],
            ['lead.designation', 'Designation'],
            ['lead.department', 'Department'],
            ['lead.mobile', 'Mobile'],
            ['lead.otherPhone', 'Other Phone'],
            ['lead.emailAddress', 'Email Address'],
        ],
    ],
    right: [
        'Pipeline & Follow-up',
        [
            ['lead.leadType', 'Lead Type'],
            ['lead.productCategory', 'Product Category'],
            ['lead.turnover', 'Turnover'],
            ['lead.noOfEmployee', 'No of Employee'],
            ['lead.followupType', 'Followup Type'],
            ['lead.nextFollowupDate', 'Next Followup Date'],
        ],
    ],
    texts: [['lead.remarks', 'Remarks']],
    footerNote: '*This is a computer generated document*',
    signatureCaption: 'Assigned to',
});

export const organizationTemplate = recordTemplate({
    key: 'organization-standard',
    module: 'ORGANIZATION',
    name: 'Organization',
    description: 'Company and organization details, addresses, tax registrations, Tally serial numbers, the primary contact and account executive.',
    heading: 'ORGANIZATION',
    headerRows: [
        ['organization.accountCode', 'Organization No.'],
        ['organization.accountStatus', 'Status'],
        ['organization.customerType', 'Customer Type'],
    ],
    subtitle: 'organization.organizationName',
    owner: { caption: 'Account Executive', alias: 'assignedTo' },
    left: [
        'Organization Details',
        [
            ['organization.tradeName', 'Trade Name'],
            ['organization.natureOfBusiness', 'Nature of Business'],
            ['organization.typeOfEntity', 'Type of Entity'],
            ['organization.emailAddress', 'Email Address'],
            ['organization.tallySerialNos', 'Tally Serial Numbers'],
            ['shipping.full', 'Shipping Address'],
        ],
    ],
    right: [
        'Tax Identification',
        [
            ['organization.registrationType', 'Registration Type'],
            ['organization.gstNumber', 'GST Number'],
            ['organization.panNumber', 'PAN Number'],
            ['organization.tanNumber', 'TAN Number'],
            ['organization.cinNo', 'CIN No'],
            ['organization.msmeRegnNumber', 'MSME Regn. Number'],
        ],
    ],
    texts: [['organization.addDescriptionAndScope', 'Description & Scope']],
    footerNote: '*This is a computer generated document*',
    signatureCaption: 'Account Executive',
});

export const contactTemplate = recordTemplate({
    key: 'contact-standard',
    module: 'CONTACT',
    name: 'Contact',
    description: 'Company and contact details, the organization and its address, phones and emails, designation and notes.',
    heading: 'CONTACT',
    headerRows: [
        ['contact.contactCode', 'Contact No.'],
        ['contact.designation', 'Designation'],
    ],
    subtitle: 'contact.name',
    owner: { caption: 'Assigned to', alias: 'assignedTo' },
    left: [
        'Contact Details',
        [
            ['contact.mobile', 'Mobile'],
            ['contact.officePhone', 'Office Phone'],
            ['contact.emailAddress', 'Email Address'],
            ['contact.department', 'Department'],
            ['contact.communicationType', 'Communication Type'],
        ],
    ],
    right: [
        'Status',
        [
            ['contact.isPrimaryContact', 'Is Primary Contact'],
            ['contact.leftJob', 'Left Job'],
            ['contact.doNotCall', 'Do Not Call (DND)'],
        ],
    ],
    texts: [['contact.addDescription', 'Notes']],
    footerNote: '*This is a computer generated document*',
    signatureCaption: 'Assigned to',
});

export const ticketTemplate = recordTemplate({
    key: 'ticket-service-report',
    module: 'TICKET',
    name: 'Service Report',
    description: 'A service report: company and ticket details, customer and engineer, classification, the problem, root cause and resolution, and signatures of both parties.',
    heading: 'SERVICE REPORT',
    headerRows: [
        ['ticket.ticketNumber', 'Ticket No.'],
        ['ticket.createdAt', 'Date'],
        ['ticket.ticketStatus', 'Status'],
    ],
    subtitle: 'ticket.ticketSubject',
    owner: { caption: 'Support Engineer', alias: 'assignedTo' },
    left: [
        'Ticket',
        [
            ['ticket.natureOfCall', 'Nature Of Call'],
            ['ticket.ticketPriority', 'Priority'],
            ['ticket.source', 'Source'],
            ['ticket.dueDate', 'Due Date'],
        ],
    ],
    right: [
        'Support',
        [
            ['ticket.supportType', 'Support Type'],
            ['ticket.supportMode', 'Support Mode'],
            ['ticket.team', 'Helpdesk Team'],
        ],
    ],
    texts: [
        ['ticket.problemReported', 'Problem Reported'],
        ['ticket.problemObserved', 'Problem Observed'],
        ['ticket.rca', 'RCA (Root Cause Analysis)'],
        ['ticket.resolution', 'Resolution'],
    ],
    footerNote: '*This is a computer generated service report*',
    signatureCaption: 'Support Engineer',
});

export const developmentProjectTemplate = recordTemplate({
    key: 'development-project-standard',
    module: 'DEVELOPMENT_PROJECT',
    name: 'Development Project',
    description: 'Company and project details, customer and developer, Tally release and serial, amounts, the customization requirement checklist and notes.',
    heading: 'DEVELOPMENT PROJECT',
    headerRows: [
        ['developmentProject.projectNumber', 'Project No.'],
        ['developmentProject.createdAt', 'Date'],
        ['developmentProject.status', 'Status'],
    ],
    owner: { caption: 'Developer', alias: 'developer' },
    left: [
        'Project',
        [
            ['developmentProject.tallyRelease', 'Tally Release'],
            ['developmentProject.tallySerialNo', 'Tally Serial No'],
            ['developmentProject.expectedCloseDate', 'Expected Close Date'],
            ['developmentProject.deployedOn', 'Deployed On'],
        ],
    ],
    right: [
        'Amount',
        [
            ['developmentProject.projectAmount', 'Project Amount'],
            ['developmentProject.advanceReceived', 'Advance Received'],
            ['developmentProject.advanceAmount', 'Advance Amount'],
        ],
    ],
    texts: [
        ['developmentProject.requirements', 'Customization Requirement Checklist'],
        ['developmentProject.requirementNotes', 'Requirement Notes'],
        ['developmentProject.finalCustomizationList', 'Final Developed Customization List'],
        ['developmentProject.finalRemarks', 'Final Remarks'],
    ],
    footerNote: '*This is a computer generated document*',
    signatureCaption: 'Developer',
});

export const RECORD_TEMPLATES: readonly SystemTemplate[] = [opportunityTemplate, leadTemplate, organizationTemplate, contactTemplate, ticketTemplate, developmentProjectTemplate];
