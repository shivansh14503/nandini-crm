import { DEFAULT_THEME, DOCUMENT_VERSION, type Style } from '../document/index.js';
import { address, box, caption, details, field, group, logo, make, section, standardFooter, text, title, type SystemTemplate } from './types.js';

const card: Style = { background: '#f8fafc', border: { width: 1, style: 'solid' as const, color: '#e2e8f0', radius: 6, sides: { top: true, right: true, bottom: true, left: true } }, padding: box(3) };

/** The built-in Contract template (CRM-433): parties, contract and billing details, the description, bank details and both signatures. */
export const contractTemplate: SystemTemplate = {
    key: 'contract-standard',
    module: 'CONTRACT',
    name: 'Contract',
    description: 'Company and contract details, customer and contract manager, term, value and billing, the description, bank details and signatures of both parties.',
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
                        title(['CONTRACT'], 1, { textAlign: 'right', color: 'accent', fontSize: 20, letterSpacing: 2, margin: box(0, 0, 1, 0) }),
                        details([['contract.contractNumber', 'Contract No.'], ['contract.status', 'Status'], ['contract.startDate', 'Start Date'], ['contract.endDate', 'End Date']], { labelWidthPct: 45 }),
                    ],
                ],
                { padding: box(0, 0, 2, 0), border: { width: 2, style: 'solid', color: 'accent', radius: 0, sides: { top: false, right: false, bottom: true, left: false } } },
            ),
            section([100], [[title([{ field: 'contract.contractTitle' }], 2, { fontSize: 14, margin: box(4, 0, 0, 0) })]]),
            section(
                [47, 6, 47],
                [
                    [
                        group([
                        caption('Customer'),
                        title([{ field: 'customer.organizationName' }], 3, { fontSize: 10.5, margin: box(0) }),
                        address('billing', ''),
                        field('customer.gstNo', 'GSTIN'),
                        field('customer.contactName', 'Contact Person', { margin: box(1.5, 0, 0, 0) }),
                        field('customer.contactMobile', 'Mobile'),
                        field('customer.contactEmail', 'Email'),
                        ], card),
                    ],
                    [],
                    [
                        group([
                        caption('Contract Manager'),
                        title([{ field: 'contractManager.fullName' }], 3, { fontSize: 10.5, margin: box(0) }),
                        field('contractManager.phone', 'Phone'),
                        field('contractManager.email', 'Email'),
                        ], card),
                    ],
                ],
                { margin: box(3, 0, 0, 0) },
            ),
            section(
                [47, 6, 47],
                [
                    [
                        caption('Term'),
                        details(
                            [
                                ['contract.contractType', 'Contract Type'],
                                ['contract.contractPeriod', 'Contract Period'],
                                ['contract.startDate', 'Start Date'],
                                ['contract.endDate', 'End Date'],
                                ['contract.renewalReminderDate', 'Renewal Reminder'],
                                ['contract.tallySerialNo', 'Tally Serial No'],
                            ],
                            { labelWidthPct: 45, valueBold: false },
                        ),
                    ],
                    [],
                    [
                        caption('Value and Billing'),
                        details(
                            [
                                ['contract.contractValue', 'Contract Value'],
                                ['contract.billNumber', 'Bill Number'],
                                ['contract.billDate', 'Bill Date'],
                                ['contract.billAmount', 'Bill Amount'],
                                ['contract.opportunity', 'Opportunity'],
                            ],
                            { labelWidthPct: 45, valueBold: false },
                        ),
                    ],
                ],
                { margin: box(4, 0, 0, 0) },
            ),
            section([100], [[caption('Description', { margin: box(4, 0, 0.8, 0) }), field('contract.description', 'Description', {}, { showLabel: false })]]),
            section([100], [[make('customFields', (b) => ({ ...b, props: { ...b.props, title: 'Other Details' } }))]]),
            section([100], [[make('bankDetails', (b) => ({ ...b, style: { ...b.style, margin: box(4, 0, 0, 0) } }))]]),
            section(
                [47, 6, 47],
                [
                    [text([['For ', { field: 'company.companyName', bold: true }]]), make('signature', (b) => ({ ...b, props: { ...b.props, source: 'salesPerson', caption: 'Contract Manager', align: 'left' } }))],
                    [],
                    [text([['For ', { field: 'customer.organizationName', bold: true }]]), make('signature', (b) => ({ ...b, props: { ...b.props, caption: 'Customer signature, name and date', align: 'left' } }))],
                ],
                { margin: box(8, 0, 0, 0), avoidPageBreak: true },
            ),
        ],
        footer: standardFooter('*This is a computer generated contract document*'),
    }),
};
