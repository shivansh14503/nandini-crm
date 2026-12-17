import { prisma } from '../../../config/prisma.js';
import { HttpError } from '../../../utils/httpError.js';
import { decimalToNumber, parseCustomFields, parseStringArray, text } from '../../../utils/mappers.js';
import type { AuthUser } from '../../../types/user.types.js';
import { assertRecordAccess } from '../../shared/accessControl.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import { groupingLocale } from '../../company-formats/core/displayFormats.js';
import { companyService, type BankAccountDto, type IssuerDetails } from '../../company-settings/company.service.js';
import { BASE_CURRENCY } from '../../currencies/currency.catalog.js';
import type { RawFieldValue } from '../document/fieldFormat.js';
import { dayOf, formatCurrency, formatDate, formatDateTime } from '../format.js';
import type { PdfAddress, PdfContext, PdfSampleKey } from '../pdf.types.js';
import { ownerName, type ContextBuildInput, type PdfModuleAdapter, type RecordMeta, type PdfRecordAccess } from './contextTypes.js';
import { bankContext, buildAddress, formatCustomValue, issuerBranding, sampleCustomValues } from './quotationContext.js';

/**
 * CONTRACT context (CRM-433). `assembleContractContext` is pure (plain source in, context out), shared by the database
 * loader and the preview samples. A contract has no issuing company: it prints the principal company of Admin ›
 * Company Details (or the template's company details when there is none). Its organization and contact print as the
 * Customer, and its Contract Manager also as `salesPerson`, so a Signature block's "record owner" option prints theirs.
 */

export interface ContractSource {
    id: string;
    contractNumber: string;
    contractTitle: string;
    status: string;
    contractValue: number | null;
    contractType: string[];
    allocatedVisits: number | null;
    startDate: Date | string | null;
    endDate: Date | string | null;
    contractPeriod: string;
    renewalReminderDate: Date | string | null;
    opportunity: string;
    tallySerialNo: string;
    invoiceNo: string;
    invoiceDate: Date | string | null;
    billAmount: number | null;
    description: string;
    /** The principal company's details; null = the template's company details print. */
    issuer: IssuerDetails | null;
    /** Bank accounts printed when there is no issuer (the preview samples' accounts). */
    bankAccounts?: BankAccountDto[];
    organizationName: string;
    mailingName: string;
    gstNumber: string;
    contactName: string;
    contactMobile: string;
    contactEmail: string;
    billing: Omit<PdfAddress, 'full'>;
    manager: { username: string; fullName: string; phone: string; email: string; signatureAssetKey: string };
    customValues: Record<string, unknown>;
}

const NO_ADDRESS: Omit<PdfAddress, 'full'> = { street: '', city: '', state: '', postalCode: '', country: '' };

export function assembleContractContext(source: ContractSource, input: ContextBuildInput): PdfContext {
    const { formats, theme } = input;
    // Contract amounts are in rupees (the contract form has no currency).
    const money = (value: number | null) => (value === null ? '' : formatCurrency(value, BASE_CURRENCY, formats));

    const raw: Record<string, RawFieldValue> = {};
    const rawDate = (path: string, value: unknown) => {
        const day = dayOf(value);
        if (day) raw[path] = { kind: 'date', value: day };
    };
    for (const prefix of ['contract', 'record']) {
        for (const key of ['startDate', 'endDate', 'renewalReminderDate', 'invoiceDate'] as const) rawDate(`${prefix}.${key}`, source[key]);
        for (const key of ['contractValue', 'billAmount'] as const) {
            const value = source[key];
            if (value !== null) raw[`${prefix}.${key}`] = { kind: 'amount', value };
        }
        if (source.allocatedVisits !== null) raw[`${prefix}.allocatedVisits`] = { kind: 'number', value: source.allocatedVisits };
    }

    const custom: Record<string, string> = {};
    const customList: PdfContext['customList'] = [];
    for (const field of input.customFields) {
        const stored = source.customValues[field.fieldKey];
        const value = formatCustomValue(stored, field.fieldType, BASE_CURRENCY, formats);
        if (field.fieldType === 'date') rawDate(`custom.${field.fieldKey}`, stored);
        else if (value && (field.fieldType === 'amount' || field.fieldType === 'number' || field.fieldType === 'percentage') && Number.isFinite(Number(stored))) {
            raw[`custom.${field.fieldKey}`] = { kind: field.fieldType === 'amount' ? 'amount' : field.fieldType === 'percentage' ? 'percent' : 'number', value: Number(stored) };
        }
        custom[field.fieldKey] = value;
        if (value) customList.push({ key: field.fieldKey, label: field.label, value });
    }

    const contract = {
        id: source.id,
        contractNumber: source.contractNumber,
        contractTitle: source.contractTitle,
        status: source.status,
        contractValue: money(source.contractValue),
        contractType: source.contractType.join(', '),
        allocatedVisits: source.allocatedVisits === null ? '' : String(source.allocatedVisits),
        startDate: formatDate(source.startDate, formats),
        endDate: formatDate(source.endDate, formats),
        contractPeriod: source.contractPeriod,
        renewalReminderDate: formatDate(source.renewalReminderDate, formats),
        opportunity: source.opportunity,
        tallySerialNo: source.tallySerialNo,
        invoiceNo: source.invoiceNo,
        invoiceDate: formatDate(source.invoiceDate, formats),
        billAmount: money(source.billAmount),
        description: source.description,
    };
    const issuer = source.issuer;

    return {
        company: {
            companyName: issuer?.companyName || theme.companyName,
            companyAddress: issuer?.address || theme.companyAddress,
            companyPhone: issuer?.phone || theme.companyPhone,
            companyEmail: issuer?.email || theme.companyEmail,
            companyGstNumber: issuer?.gstNumber || theme.companyGstNumber,
            companyWebsite: issuer?.website || theme.companyWebsite,
            companyPan: issuer?.pan ?? '',
            companyState: issuer?.state ?? '',
            ...bankContext(issuer ? issuer.bankAccounts : (source.bankAccounts ?? [])),
            fromCompanyDetails: Boolean(issuer),
            ...(theme.logoAssetKey ? { logoAssetKey: theme.logoAssetKey } : {}),
            logoDataUri: input.logoDataUri,
        },
        record: contract,
        contract,
        customer: {
            organizationName: source.organizationName,
            mailingName: source.mailingName,
            displayName: source.mailingName || source.organizationName || source.contactName,
            gstNumber: source.gstNumber,
            contactName: source.contactName,
            contactMobile: source.contactMobile,
            contactEmail: source.contactEmail,
        },
        billing: buildAddress(source.billing),
        shipping: buildAddress(NO_ADDRESS),
        contractManager: source.manager,
        salesPerson: source.manager,
        lineItems: [],
        totals: {},
        terms: {},
        custom,
        customList,
        currency: BASE_CURRENCY,
        raw,
        meta: { generatedAt: formatDateTime(new Date(), input.timeZone, formats), generatedBy: input.generatedBy, numberLocale: groupingLocale(formats) },
    };
}

// ─── Database loader ────────────────────────────────────────────────────────────

const notFound = () => HttpError.notFound('Contract not found');

/** The latest of the dates given (what the PDF cache key needs: the contract, or the organization / contact it prints). */
const latest = (...dates: (Date | null | undefined)[]): Date => dates.filter((d): d is Date => Boolean(d)).reduce((a, b) => (b > a ? b : a));

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.contract.findFirst({
        where: { id: recordId, isDeleted: false },
        select: {
            id: true,
            contractNumber: true,
            contractTitle: true,
            organizationName: true,
            contact: true,
            updatedAt: true,
            assignedTo: true,
            createdBy: true,
            organization: { select: { updatedAt: true } },
            contactRecord: { select: { updatedAt: true } },
        },
    });
    if (!row) throw notFound();
    assertRecordAccess(user, row, 'contracts', access);
    const [shown, manager, principal] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
        companyService.principalIssuer(),
    ]);
    // Numbers without an admin-added series stay in the backend.
    const number = shown.has('contract') ? row.contractNumber : '';
    return {
        id: row.id,
        // The organization's address and the contact's details print too, so their edits make a new PDF.
        updatedAt: latest(row.updatedAt, row.organization?.updatedAt, row.contactRecord?.updatedAt),
        fileName: {
            number,
            customer: row.organizationName || row.contact || '',
            organization: row.organizationName ?? '',
            contact: row.contact ?? '',
            title: row.contractTitle ?? '',
            owner: ownerName(row.assignedTo, manager),
        },
        title: [number, row.contractTitle, row.organizationName || row.contact].filter(Boolean).join(' · ') || 'Contract',
        branding: issuerBranding(principal),
        ...(manager?.signatureAssetKey ? { signatureAssetKey: manager.signatureAssetKey } : {}),
    };
}

async function loadSource(recordId: string): Promise<ContractSource> {
    const row = await prisma.contract.findFirst({
        where: { id: recordId, isDeleted: false },
        include: {
            organization: {
                select: {
                    mailingName: true,
                    gstNumber: true,
                    billingAddress: true,
                    billingCity: true,
                    billingState: true,
                    billingPostalCode: true,
                    billingCountry: true,
                },
            },
            contactRecord: { select: { mobile: true, emailAddress: { select: { email: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 } } },
        },
    });
    if (!row) throw notFound();
    const [shown, user, issuer] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { username: true, fullName: true, phone: true, email: true, signatureAssetKey: true } }) : null,
        companyService.principalIssuer(),
    ]);
    const org = row.organization;
    return {
        id: row.id,
        // Numbers without an admin-added series stay in the backend (blank, so `hideIfEmpty` fields drop out).
        contractNumber: shown.has('contract') ? row.contractNumber : '',
        contractTitle: row.contractTitle,
        status: row.status,
        contractValue: row.contractValue === null ? null : decimalToNumber(row.contractValue),
        contractType: parseStringArray(row.contractTypeJson),
        allocatedVisits: row.allocatedVisits,
        startDate: row.startDate,
        endDate: row.endDate,
        contractPeriod: text(row.contractPeriod),
        renewalReminderDate: row.renewalReminderDate,
        opportunity: text(row.opportunity),
        tallySerialNo: text(row.tallySerialNo),
        invoiceNo: text(row.invoiceNo),
        invoiceDate: row.invoiceDate,
        billAmount: row.billAmount === null ? null : decimalToNumber(row.billAmount),
        description: text(row.description),
        issuer,
        organizationName: row.organizationName,
        mailingName: text(org?.mailingName),
        gstNumber: text(org?.gstNumber),
        contactName: row.contact,
        contactMobile: text(row.contactRecord?.mobile),
        contactEmail: text(row.contactRecord?.emailAddress[0]?.email),
        billing: {
            street: text(org?.billingAddress),
            city: text(org?.billingCity),
            state: text(org?.billingState),
            postalCode: text(org?.billingPostalCode),
            country: text(org?.billingCountry),
        },
        manager: {
            username: row.assignedTo,
            fullName: user?.fullName || row.assignedTo,
            phone: text(user?.phone),
            email: text(user?.email),
            signatureAssetKey: text(user?.signatureAssetKey),
        },
        customValues: parseCustomFields(row.customDataJson),
    };
}

/** Loads the contract (404 when missing / soft-deleted) and assembles its PDF context. */
export async function buildContractPdfContext(recordId: string, input: ContextBuildInput): Promise<PdfContext> {
    return assembleContractContext(await loadSource(recordId), input);
}

// ─── Preview samples ────────────────────────────────────────────────────────────

const SAMPLE_BANK_ACCOUNTS: BankAccountDto[] = [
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
];

export const SAMPLE_CONTRACT: Omit<ContractSource, 'customValues'> = {
    id: 'sample',
    contractNumber: 'CTR-00018',
    contractTitle: 'Tally TSS',
    status: 'Active',
    contractValue: 54000,
    contractType: ['AMC', 'Renewal'],
    allocatedVisits: 4,
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    contractPeriod: '12 Months',
    renewalReminderDate: '2027-03-01T10:00:00',
    opportunity: 'OP-00117 · Tally renewal',
    tallySerialNo: '7654321098',
    invoiceNo: 'INV/2026/0412',
    invoiceDate: '2026-04-02',
    billAmount: 54000,
    description: 'Annual Tally Software Services subscription for 3 users, with remote support during business hours.\nIncludes product upgrades released during the contract period.',
    issuer: null,
    bankAccounts: SAMPLE_BANK_ACCOUNTS,
    organizationName: 'Shree Ganesh Textiles Pvt. Ltd.',
    mailingName: 'Shree Ganesh Textiles Pvt. Ltd.',
    gstNumber: '24AAKCS1234M1Z9',
    contactName: 'Rakesh Mehta',
    contactMobile: '+91 98250 12345',
    contactEmail: 'rakesh.mehta@sgtextiles.example',
    billing: { street: 'Plot 14, GIDC Industrial Estate, Phase II', city: 'Surat', state: 'Gujarat', postalCode: '394230', country: 'India' },
    manager: { username: 'priya.sharma', fullName: 'Priya Sharma', phone: '+91 99099 88776', email: 'priya.sharma@nandini.example', signatureAssetKey: '' },
};

/** The sample contract as one of the preview samples: there is no foreign-currency contract, so `foreign` is the standard one. */
export function sampleContractSource(base: Omit<ContractSource, 'customValues'>, customValues: Record<string, unknown>, sample: PdfSampleKey): ContractSource {
    switch (sample) {
        case 'standard':
        case 'foreign':
            return { ...base, customValues };
        // A description long enough to run onto a second page.
        case 'long':
            return { ...base, customValues, description: Array.from({ length: 40 }, (_, i) => `${i + 1}. ${base.description.split('\n')[0]}`).join('\n') };
        case 'noBank':
            return { ...base, customValues, bankAccounts: [], issuer: null };
        // A nearly empty contract: every "hide if empty" path.
        case 'sparse':
            return {
                ...base,
                contractValue: null,
                contractType: [],
                allocatedVisits: null,
                endDate: null,
                contractPeriod: '',
                renewalReminderDate: null,
                opportunity: '',
                tallySerialNo: '',
                invoiceNo: '',
                invoiceDate: null,
                billAmount: null,
                description: '',
                bankAccounts: [],
                mailingName: '',
                gstNumber: '',
                contactName: '',
                contactMobile: '',
                contactEmail: '',
                billing: NO_ADDRESS,
                manager: { username: '', fullName: '', phone: '', email: '', signatureAssetKey: '' },
                customValues: {},
            };
    }
}

export function buildSampleContractContext(input: ContextBuildInput, sample: PdfSampleKey = 'standard'): PdfContext {
    return assembleContractContext(sampleContractSource(SAMPLE_CONTRACT, sampleCustomValues(input.customFields), sample), input);
}

export const contractPdfAdapter = {
    auditEntityType: 'Contract',
    fileNameDocument: 'CONTRACT',
    loadRecordMeta,
    buildContext: buildContractPdfContext,
    buildSampleContext: buildSampleContractContext,
} satisfies PdfModuleAdapter;
