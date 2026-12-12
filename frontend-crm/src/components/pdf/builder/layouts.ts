import { createBlock, createSection, rich, type Band, type BlockFactoryInput, type BlockOf, type RecordBlockType, type Section, type Style } from '@/lib/pdf-document';
import type { PdfFieldRegistry, PdfModule } from '@/types/pdfTemplate.types';

/** Pre-built sections offered in the Sections tab (each insert builds a fresh copy with new ids). */

/** The words and fields a layout prints for its module. */
interface LayoutInput {
    factory: BlockFactoryInput;
    /** "QUOTATION" / "CONTRACT": the header title. */
    heading: string;
    /** "Quotation" / "Contract": before the number in the running header. */
    recordName: string;
    /** Field path of the record's number. */
    numberPath: string;
    /** Caption and field group of the record's owner (sales person / contract manager). */
    ownerCaption: string;
    ownerGroup: string;
    footerNote: string;
}

type Wording = string | ((input: LayoutInput) => string);

interface LayoutRecipe {
    key: string;
    label: Wording;
    description: Wording;
    /** Where it belongs; dropping elsewhere is still allowed when its blocks permit it. */
    band: Band;
    /** Record blocks it holds: offered only in modules that have them. */
    needs?: RecordBlockType[];
    build: (input: LayoutInput) => Section;
}

export interface PrebuiltLayout {
    key: string;
    label: string;
    description: string;
    band: Band;
    /** A fresh copy (new ids), called by the layout's name in the Layers panel. */
    build: () => Section;
}

const MODULE_WORDS: Record<PdfModule, Omit<LayoutInput, 'factory' | 'numberPath'>> = {
    QUOTATION: { heading: 'QUOTATION', recordName: 'Quotation', ownerCaption: 'Sales Person', ownerGroup: 'salesPerson', footerNote: '*This is computer generated Quotation and does not require any stamp or signature*' },
    CONTRACT: { heading: 'CONTRACT', recordName: 'Contract', ownerCaption: 'Contract Manager', ownerGroup: 'contractManager', footerNote: '*This is a computer generated contract document*' },
    OPPORTUNITY: { heading: 'OPPORTUNITY', recordName: 'Opportunity', ownerCaption: 'Assigned to', ownerGroup: 'salesPerson', footerNote: '*This is a computer generated document*' },
    LEAD: { heading: 'LEAD', recordName: 'Lead', ownerCaption: 'Assigned to', ownerGroup: 'assignedTo', footerNote: '*This is a computer generated document*' },
    ORGANIZATION: { heading: 'ORGANIZATION', recordName: 'Organization', ownerCaption: 'Account Executive', ownerGroup: 'assignedTo', footerNote: '*This is a computer generated document*' },
    CONTACT: { heading: 'CONTACT', recordName: 'Contact', ownerCaption: 'Assigned to', ownerGroup: 'assignedTo', footerNote: '*This is a computer generated document*' },
    TICKET: { heading: 'SERVICE REPORT', recordName: 'Ticket', ownerCaption: 'Support Engineer', ownerGroup: 'assignedTo', footerNote: '*This is a computer generated service report*' },
    DEVELOPMENT_PROJECT: { heading: 'DEVELOPMENT PROJECT', recordName: 'Project', ownerCaption: 'Developer', ownerGroup: 'developer', footerNote: '*This is a computer generated document*' },
};

const box = (top: number, right = top, bottom = top, left = right) => ({ top, right, bottom, left });
const caption = (input: LayoutInput, label: string): BlockOf<'text'> => ({
    ...createBlock('text', input.factory),
    style: { fontSize: 7.5, fontWeight: 'bold', color: 'accent', letterSpacing: 1, textTransform: 'uppercase', margin: box(0, 0, 0.8, 0) },
    props: { content: rich([label]) },
});
const field = (input: LayoutInput, path: string, label: string): BlockOf<'field'> => {
    const b = createBlock('field', input.factory);
    return { ...b, props: { ...b.props, path, label } };
};
const heading = (input: LayoutInput, path: string, style: Style = {}): BlockOf<'title'> => ({
    ...createBlock('title', input.factory),
    style: { fontSize: 10.5, margin: box(0), ...style },
    props: { level: 3, content: rich([{ field: path }]) },
});

const LAYOUTS: LayoutRecipe[] = [
    {
        key: 'company-header',
        label: 'Company header',
        description: (i) => `Logo and company details beside the title and ${i.recordName.toLowerCase()} details`,
        band: 'body',
        build: (input) => {
            const logo = createBlock('image', input.factory);
            const title = createBlock('title', input.factory);
            const details = createBlock('detailsList', input.factory);
            return createSection(
                [55, 45],
                [
                    [
                        { ...logo, hideIfEmpty: true, style: { margin: box(0, 0, 1.5, 0) } },
                        heading(input, 'company.companyName', { fontSize: 12 }),
                        { ...createBlock('text', input.factory), hideIfEmpty: true, props: { content: rich([{ field: 'company.companyAddress' }], [{ field: 'company.companyPhone' }, '  ', { field: 'company.companyEmail' }]) } },
                    ],
                    [{ ...title, style: { textAlign: 'right', color: 'accent', letterSpacing: 2, margin: box(0, 0, 2, 0) }, props: { level: 1, content: rich([input.heading]) } }, details],
                ],
                { margin: box(0, 0, 3, 0) },
            );
        },
    },
    {
        key: 'parties',
        label: (i) => `Bill to & ${i.ownerCaption.toLowerCase()}`,
        description: (i) => `Customer and billing address beside the ${i.ownerCaption.toLowerCase()}`,
        band: 'body',
        build: (input) => {
            const cell: Style = { padding: box(2.5), border: { width: 1, style: 'solid', color: '#cbd5e1', radius: 0, sides: { top: true, right: true, bottom: true, left: true } } };
            const address = createBlock('address', input.factory);
            return createSection(
                [50, 50],
                [
                    [caption(input, 'Bill To'), heading(input, 'customer.organizationName'), { ...address, props: { ...address.props, title: '' } }, field(input, 'customer.contactName', 'Attn'), field(input, 'customer.contactEmail', 'Email'), field(input, 'customer.contactMobile', 'Phone')],
                    [caption(input, input.ownerCaption), heading(input, `${input.ownerGroup}.fullName`), field(input, `${input.ownerGroup}.phone`, 'Phone'), field(input, `${input.ownerGroup}.email`, 'Email')],
                ],
                { margin: box(0, 0, 3, 0) },
                [cell, cell],
            );
        },
    },
    {
        key: 'items',
        label: 'Items table',
        description: 'The line-items table, full width',
        band: 'body',
        needs: ['lineItems'],
        build: (input) => createSection([100], [[createBlock('lineItems', input.factory)]]),
    },
    {
        key: 'totals-row',
        label: 'Totals row',
        description: 'Amount in words on the left, totals on the right',
        band: 'body',
        needs: ['amountInWords', 'totals'],
        build: (input) => createSection([55, 45], [[createBlock('amountInWords', input.factory)], [createBlock('totals', input.factory)]], { margin: box(2, 0, 0, 0), avoidPageBreak: true }, [{ padding: box(0, 4, 0, 0) }, {}]),
    },
    {
        key: 'terms',
        label: 'Terms & remarks',
        description: 'Remarks, payment terms and terms & conditions',
        band: 'body',
        needs: ['terms'],
        build: (input) => createSection([100], [[createBlock('terms', input.factory)]]),
    },
    {
        key: 'signature',
        label: 'Signature row',
        description: 'A note on the left, signature on the right',
        band: 'body',
        build: (input) =>
            createSection(
                [60, 40],
                [[{ ...createBlock('text', input.factory), props: { content: rich(['Thank you for your business.']) } }], [{ ...createBlock('signature', input.factory), props: { ...createBlock('signature', input.factory).props, caption: 'For Nandini Infosys Pvt. Ltd.' } }]],
                { margin: box(8, 0, 0, 0), avoidPageBreak: true },
                [{ verticalAlign: 'bottom' }, {}],
            ),
    },
    {
        key: 'running-header',
        label: 'Running header',
        description: (i) => `Company name and ${i.recordName.toLowerCase()} number on every page`,
        band: 'header',
        build: (input) =>
            createSection(
                [50, 50],
                [[{ ...createBlock('text', input.factory), props: { content: rich([{ field: 'company.companyName' }]) } }], [{ ...createBlock('text', input.factory), style: { textAlign: 'right' }, props: { content: rich([`${input.recordName} `, { field: input.numberPath }]) } }]],
                { color: '#94a3b8', fontSize: 8 },
            ),
    },
    {
        key: 'footer',
        label: 'Footer note & page number',
        description: 'Computer-generated note and "Page X of Y"',
        band: 'footer',
        build: (input) =>
            createSection(
                [72, 28],
                [[{ ...createBlock('text', input.factory), style: { color: '#64748b', fontSize: 7.5 }, props: { content: rich([{ text: input.footerNote, italic: true }]) } }], [createBlock('pageNumber', input.factory)]],
                { border: { width: 1, style: 'solid', color: '#cbd5e1', radius: 0, sides: { top: true, right: false, bottom: false, left: false } }, padding: box(1, 0, 0, 0) },
            ),
    },
];

const worded = (text: Wording, input: LayoutInput) => (typeof text === 'string' ? text : text(input));

/** The pre-built layouts a module's templates can use, worded for it and holding only blocks it allows. */
export function layoutsFor(module: PdfModule, registry: PdfFieldRegistry, factory: BlockFactoryInput): PrebuiltLayout[] {
    const input: LayoutInput = { ...MODULE_WORDS[module], factory, numberPath: factory.recordFields?.number.path ?? 'quotation.code' };
    return LAYOUTS.filter((layout) => (layout.needs ?? []).every((type) => registry.recordBlocks.includes(type))).map((layout) => {
        const label = worded(layout.label, input);
        return { key: layout.key, label, description: worded(layout.description, input), band: layout.band, build: () => ({ ...layout.build(input), name: label }) };
    });
}
