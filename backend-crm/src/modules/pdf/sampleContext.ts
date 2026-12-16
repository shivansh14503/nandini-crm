import type { ContextBuildInput } from './contexts/contextTypes.js';
import { assembleQuotationContext, sampleCustomValues, type QuotationLineProduct, type QuotationSource, type QuotationSourceLineItem } from './contexts/quotationContext.js';
import type { PdfContext, PdfSampleKey } from './pdf.types.js';
import { lineItemAmounts, lineItemTotals, type LineItemTotalsOptions } from '../shared/lineItemMath.js';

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
    gstNumber: '24AAKCS1234M1Z9',
    contactName: 'Rakesh Mehta',
    contactMobile: '+91 98250 12345',
    contactEmail: 'rakesh.mehta@sgtextiles.example',
    billing: { street: 'Plot 14, GIDC Industrial Estate, Phase II', city: 'Surat', state: 'Gujarat', postalCode: '394230', country: 'India' },
    shipping: { street: 'Unit 3, Textile Market, Ring Road', city: 'Surat', state: 'Gujarat', postalCode: '395002', country: 'India' },
    salesPerson: { username: 'priya.s', fullName: 'Priya Sharma', phone: '+91 99099 88776', email: 'priya.sharma@nandini.example', signatureAssetKey: '' },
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

type SourceWithoutTotals = Omit<QuotationSource, 'totals'>;

const withTotals = (source: SourceWithoutTotals, options: Required<Pick<LineItemTotalsOptions, 'lumpSumDiscount' | 'roundOff' | 'gstType'>>): QuotationSource => ({
    ...source,
    totals: { ...lineItemTotals(source.lineItems, options), lumpSumDiscount: options.lumpSumDiscount ?? 0, roundOff: options.roundOff ?? true, gstType: options.gstType ?? null },
});

const TAX_RATES = ['18%', '12%', '5%', '28%'];

/** 40 lines: long enough to run over several pages, with discounts, mixed GST rates, long descriptions and notes. */
function multiPageLines(lines: readonly QuotationSourceLineItem[]): QuotationSourceLineItem[] {
    return Array.from({ length: 40 }, (_, i) => {
        const base = lines[i % lines.length];
        const quantity = (i % 5) + 1;
        const discount = i % 4 === 0 ? 10 : 0;
        const description =
            i % 7 === 0
                ? `${base.description}. Includes delivery, unpacking, rack mounting, cable dressing, labelling of every port and a one-hour walkthrough for the customer's IT team.\nSecond line of the description.`
                : base.description;
        return {
            product: base.product,
            productName: `${base.productName} #${i + 1}`,
            description,
            note: i % 6 === 0 ? `Note for line ${i + 1}` : '',
            quantity,
            rate: base.rate,
            discount,
            discountType: 'percentage',
            taxRate: TAX_RATES[i % TAX_RATES.length],
            ...lineItemAmounts({ quantity, rate: base.rate, discount, discountType: 'percentage' }),
        };
    });
}

/**
 * The sample quotation as one of the preview samples (CRM-421): the standard one, or an edge case a template must
 * cope with. The golden renders print every template against all of them.
 */
export function sampleQuotationSource(base: SourceWithoutTotals, sample: PdfSampleKey): QuotationSource {
    switch (sample) {
        case 'standard':
            return withTotals(base, SAMPLE_TOTAL_OPTIONS);
        // 40 lines over several pages, mixed GST rates, inter-state (IGST), no lump sum, no round off.
        case 'long':
            return withTotals({ ...base, lineItems: multiPageLines(base.lineItems) }, { lumpSumDiscount: 0, roundOff: false, gstType: 'IGST' });
        // A foreign-currency quotation (amounts in USD, the rate printed, no GST).
        case 'foreign':
            return withTotals({ ...base, currency: 'USD', exchangeRate: 84.25 }, SAMPLE_TOTAL_OPTIONS);
        // No bank accounts and no issuing company details.
        case 'noBank':
            return withTotals({ ...base, bankAccounts: [], issuer: null }, SAMPLE_TOTAL_OPTIONS);
        // A nearly empty quotation: no lines, no addresses, no terms, no contact (every "hide if empty" path).
        case 'sparse':
            return withTotals(
                {
                    ...base,
                    subject: '',
                    validUntil: null,
                    opportunityCode: '',
                    preparedFor: '',
                    otherRef: '',
                    validationPeriod: '',
                    bankAccounts: [],
                    issuer: null,
                    remarks: '',
                    mailingName: '',
                    gstNumber: '',
                    contactName: '',
                    contactMobile: '',
                    contactEmail: '',
                    billing: { street: '', city: '', state: '', postalCode: '', country: '' },
                    shipping: { street: '', city: '', state: '', postalCode: '', country: '' },
                    salesPerson: { username: '', fullName: '', phone: '', email: '', signatureAssetKey: '' },
                    terms: { paymentTerms: '', paymentTermsDescription: '', termsAndCondition: '', termsAndConditionDescription: '' },
                    lineItems: [],
                    customValues: {},
                },
                { lumpSumDiscount: 0, roundOff: false, gstType: 'IGST' },
            );
    }
}

export function buildSampleQuotationContext(input: ContextBuildInput, sample: PdfSampleKey = 'standard'): PdfContext {
    // Each sample product shows a sample value in every product custom field.
    const productValues = sampleCustomValues(input.productCustomFields);
    const lineItems = SAMPLE_QUOTATION.lineItems.map((item) => ({ ...item, product: item.product ? ({ ...item.product, customValues: productValues } satisfies QuotationLineProduct) : null }));
    return assembleQuotationContext(sampleQuotationSource({ ...SAMPLE_QUOTATION, lineItems, customValues: sampleCustomValues(input.customFields) }, sample), input);
}
