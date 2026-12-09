import type { ContextBuildInput } from './contexts/contextTypes.js';
import { assembleQuotationContext, sampleCustomValues, type QuotationLineProduct, type QuotationSource } from './contexts/quotationContext.js';
import type { PdfContext } from './pdf.types.js';
import { lineItemTotals } from '../shared/lineItemMath.js';

/**
 * Realistic dummy data for template previews when no record is picked. Goes through the same assembler as
 * real records, so formatting, visibility and columns behave identically.
 */

export const SAMPLE_QUOTATION: Omit<QuotationSource, 'customValues' | 'totals'> = {
    id: 'sample',
    code: 'QT-00042',
    subject: 'Supply and installation of managed switches and Wi-Fi access points',
    date: '2026-11-05',
    validUntil: '2026-12-05',
    stage: 'Confirmed',
    opportunityCode: 'OP-00117',
    preparedFor: 'Mr. Rakesh Mehta',
    otherRef: 'RFQ/IT/2026/118',
    validationPeriod: '30 Days',
    issuingCompany: 'Nandini Infosys Pvt. Ltd.',
    bankAccounts: [
        {
            id: 'sample-bank-1',
            accountName: 'Nandini Infosys Pvt. Ltd.',
            bankName: 'HDFC Bank',
            accountNo: '50200012345678',
            ifscCode: 'HDFC0001234',
            typeOfAccount: 'Current Account',
            bankAddress: 'Sector 14 Branch, Gurugram, Haryana - 122001',
            upiId: 'nandiniinfosys@hdfcbank',
            swiftCode: 'HDFCINBBXXX',
            isDefault: true,
            isActive: true,
        },
        {
            id: 'sample-bank-2',
            accountName: 'Nandini Infosys Pvt. Ltd.',
            bankName: 'State Bank of India',
            accountNo: '39876543210',
            ifscCode: 'SBIN0004567',
            typeOfAccount: 'Current Account',
            bankAddress: 'Connaught Place Branch, New Delhi - 110001',
            upiId: '',
            swiftCode: '',
            isDefault: false,
            isActive: true,
        },
    ],
    currency: 'INR',
    exchangeRate: 1,
    remarks: 'Installation will be scheduled within 7 working days of the purchase order.\nSite readiness to be confirmed by the customer.',
    organizationName: 'Shree Ganesh Textiles Pvt. Ltd.',
    mailingName: 'Shree Ganesh Textiles Pvt. Ltd.',
    gstNo: '24AAKCS1234M1Z5',
    contactName: 'Rakesh Mehta',
    contactMobile: '+91 98250 12345',
    contactEmail: 'rakesh.mehta@sgtextiles.example',
    billing: { street: 'Plot 14, GIDC Industrial Estate, Phase II', city: 'Surat', state: 'Gujarat', postalCode: '394230', country: 'India' },
    shipping: { street: 'Unit 3, Textile Market, Ring Road', city: 'Surat', state: 'Gujarat', postalCode: '395002', country: 'India' },
    salesPerson: { username: 'priya.s', fullName: 'Priya Sharma', phone: '+91 99099 88776', email: 'priya.sharma@nandini.example' },
    terms: {
        paymentTerms: '50% Advance, 50% on Delivery',
        paymentTermsDescription: '50% advance along with the purchase order.\nBalance 50% within 7 days of delivery.',
        termsAndCondition: 'Standard Terms',
        termsAndConditionDescription:
            'Prices are inclusive of GST as applicable.\nDelivery within 2–3 weeks from the date of the purchase order.\nWarranty as per the manufacturer’s terms.\nSubject to Surat jurisdiction.',
    },
    lineItems: [
        {
            product: { productCode: 'PR-00007', hsnCode: '85176290', productCategory: 'Networking', type: 'Product', manufacturer: 'Cisco', customValues: {} },
            productName: '24-Port Managed Gigabit Switch',
            description: 'Layer 2+ managed switch with 4 × SFP uplinks, rack mountable',
            note: '',
            quantity: 4,
            rate: 38000,
            grossAmount: 152000,
            discount: 5,
            discountAmount: 7600,
            taxRate: '18%',
            taxableAmount: 144400,
        },
        {
            product: { productCode: 'PR-00012', hsnCode: '85176290', productCategory: 'Networking', type: 'Product', manufacturer: 'Ubiquiti', customValues: {} },
            productName: 'Wi-Fi 6 Access Point (Ceiling Mount)',
            description: 'Dual-band 802.11ax, PoE+ powered, cloud managed',
            note: 'Includes mounting kit',
            quantity: 10,
            rate: 12500,
            grossAmount: 125000,
            // An Amount discount (the other lines use a Percentage).
            discount: 6250,
            discountType: 'amount',
            discountAmount: 6250,
            taxRate: '18%',
            taxableAmount: 118750,
        },
        {
            product: { productCode: 'PR-00031', hsnCode: '998732', productCategory: 'Services', type: 'Service', manufacturer: '', customValues: {} },
            productName: 'Installation & Configuration',
            description: 'On-site installation, VLAN configuration and handover documentation',
            note: '',
            quantity: 1,
            rate: 11000,
            grossAmount: 11000,
            discount: 0,
            discountAmount: 0,
            taxRate: '18%',
            taxableAmount: 11000,
        },
    ],
};

/** The Summary Breakdown of the sample lines: a same-state (CGST + SGST) customer with a lump sum, rounded off. */
export const SAMPLE_TOTAL_OPTIONS = { lumpSumDiscount: 1200, roundOff: true, gstType: 'CGST_SGST' } as const;
const SAMPLE_TOTALS: QuotationSource['totals'] = { ...lineItemTotals(SAMPLE_QUOTATION.lineItems, SAMPLE_TOTAL_OPTIONS), ...SAMPLE_TOTAL_OPTIONS };

export function buildSampleQuotationContext(input: ContextBuildInput): PdfContext {
    // Each sample product shows a sample value in every product custom field.
    const productValues = sampleCustomValues(input.productCustomFields);
    const lineItems = SAMPLE_QUOTATION.lineItems.map((item) => ({ ...item, product: item.product ? ({ ...item.product, customValues: productValues } satisfies QuotationLineProduct) : null }));
    return assembleQuotationContext({ ...SAMPLE_QUOTATION, lineItems, totals: SAMPLE_TOTALS, customValues: sampleCustomValues(input.customFields) }, input);
}
