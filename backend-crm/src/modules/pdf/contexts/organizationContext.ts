import { prisma } from '../../../config/prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { HttpError } from '../../../utils/httpError.js';
import { parseCustomFields, text } from '../../../utils/mappers.js';
import type { AuthUser } from '../../../types/user.types.js';
import { assertRecordAccess } from '../../shared/accessControl.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import { companyService } from '../../company-settings/company.service.js';
import { ownerName, type RecordMeta, type PdfRecordAccess } from './contextTypes.js';
import { issuerBranding } from './quotationContext.js';
import {
    FIRST_EMAIL,
    latestOf,
    listValue,
    personOf,
    PERSON_SELECT,
    recordPdfAdapter,
    SAMPLE_BANK_ACCOUNTS,
    SAMPLE_BILLING,
    SAMPLE_CUSTOMER,
    SAMPLE_OWNER,
    SAMPLE_SHIPPING,
    yesNoValue,
    type RecordSource,
} from './recordContext.js';

/**
 * ORGANIZATION context (CRM-442): the principal company, the organization's own details, tax and bank details, its
 * addresses, its primary contact as the Customer's contact person, its Tally serial numbers and its owner (`assignedTo`).
 */

const notFound = () => HttpError.notFound('Organization not found');

/** Its primary contact first, else the first one added. */
const PRIMARY_CONTACT = {
    where: { isDeleted: false },
    orderBy: [{ isPrimaryContact: 'desc' }, { createdAt: 'asc' }],
    take: 1,
    select: { name: true, mobile: true, updatedAt: true, emailAddress: FIRST_EMAIL },
} satisfies Prisma.ContactFindManyArgs;

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.organization.findFirst({
        where: { id: recordId, isDeleted: false },
        select: { id: true, accountCode: true, organizationName: true, updatedAt: true, assignedTo: true, createdBy: true, contacts: { ...PRIMARY_CONTACT, select: { updatedAt: true, name: true } } },
    });
    if (!row) throw notFound();
    assertRecordAccess(user, row, 'organizations', access);
    const [shown, owner, principal, serials] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
        companyService.principalIssuer(),
        prisma.organizationTallySerial.aggregate({ where: { organizationId: row.id }, _max: { updatedAt: true } }),
    ]);
    const number = shown.has('organization') ? row.accountCode : '';
    return {
        id: row.id,
        // The primary contact and the Tally serials print too, so their changes make a new PDF.
        updatedAt: latestOf(row.updatedAt, row.contacts[0]?.updatedAt, serials._max.updatedAt),
        fileName: { number, customer: row.organizationName, organization: row.organizationName, contact: row.contacts[0]?.name ?? '', owner: ownerName(row.assignedTo, owner) },
        title: [number, row.organizationName].filter(Boolean).join(' · ') || 'Organization',
        branding: issuerBranding(principal),
        ...(owner?.signatureAssetKey ? { signatureAssetKey: owner.signatureAssetKey } : {}),
    };
}

async function loadSource(recordId: string): Promise<RecordSource> {
    const row = await prisma.organization.findFirst({
        where: { id: recordId, isDeleted: false },
        include: { corporateEmails: FIRST_EMAIL, contacts: PRIMARY_CONTACT, tallySerials: { orderBy: { createdAt: 'asc' }, select: { serialNo: true } } },
    });
    if (!row) throw notFound();
    const [shown, owner, issuer] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: PERSON_SELECT }) : null,
        companyService.principalIssuer(),
    ]);
    const contact = row.contacts[0];
    const billing = { street: text(row.billingAddress), city: text(row.billingCity), state: text(row.billingState), postalCode: text(row.billingPostalCode), country: text(row.billingCountry) };
    return {
        id: row.id,
        values: {
            accountCode: shown.has('organization') ? row.accountCode : '',
            organizationName: row.organizationName,
            tradeName: text(row.tradeName),
            mailingName: text(row.mailingName),
            emailAddress: text(row.corporateEmails[0]?.email),
            natureOfBusiness: text(row.natureOfBusiness),
            typeOfEntity: text(row.typeOfEntity),
            customerType: text(row.customerType),
            natureOfPartner: text(row.natureOfPartner),
            accountStatus: row.accountStatus,
            sapCodeTallyId: text(row.sapCodeTallyId),
            showroomBranchCode: text(row.showroomBranchCode),
            leadSource: text(row.leadSource),
            referredBy: text(row.referredBy),
            partnerCompany: text(row.partnerCompany),
            annualTurnover: text(row.annualTurnover),
            numberOfEmployees: text(row.numberOfEmployees),
            memberOf: text(row.memberOf),
            activeAmc: yesNoValue(row.activeAmc),
            activeCloud: yesNoValue(row.activeCloud),
            tallySerialNos: listValue([...new Set(row.tallySerials.map((s) => s.serialNo))]),
            addDescriptionAndScope: text(row.addDescriptionAndScope),
            registrationType: text(row.registrationType),
            gstNumber: text(row.gstNumber),
            panNumber: text(row.panNumber),
            tanNumber: text(row.tanNumber),
            cinNo: text(row.cinNo),
            msmeRegnNumber: text(row.msmeRegnNumber),
            accountName: text(row.accountName),
            bankName: text(row.bankName),
            typeOfAccount: text(row.typeOfAccount),
            accountNo: text(row.accountNo),
            ifscCode: text(row.ifscCode),
            bankAddress: text(row.bankAddress),
        },
        issuer,
        customer: {
            organizationName: row.organizationName,
            mailingName: text(row.mailingName),
            gstNumber: text(row.gstNumber),
            contactName: text(contact?.name),
            contactMobile: text(contact?.mobile),
            contactEmail: text(contact?.emailAddress[0]?.email),
        },
        billing,
        shipping: row.copyAddressFromBilling
            ? billing
            : { street: text(row.shippingAddress), city: text(row.shippingCity), state: text(row.shippingState), postalCode: text(row.shippingPostalCode), country: text(row.shippingCountry) },
        owner: personOf(text(row.assignedTo), owner),
        customValues: parseCustomFields(row.customDataJson),
    };
}

export const SAMPLE_ORGANIZATION: Omit<RecordSource, 'customValues'> = {
    id: 'sample',
    values: {
        accountCode: 'ORG-00412',
        organizationName: SAMPLE_CUSTOMER.organizationName,
        tradeName: 'SG Textiles',
        mailingName: SAMPLE_CUSTOMER.mailingName,
        emailAddress: 'accounts@sgtextiles.example',
        natureOfBusiness: 'Manufacturing',
        typeOfEntity: 'Private Limited',
        customerType: 'Customer',
        natureOfPartner: '',
        accountStatus: 'Active',
        sapCodeTallyId: 'SGT-0412',
        showroomBranchCode: '',
        leadSource: 'Reference',
        referredBy: 'Anita Desai',
        partnerCompany: '',
        annualTurnover: '5 - 10 Cr',
        numberOfEmployees: '51 - 100',
        memberOf: '',
        activeAmc: yesNoValue(true),
        activeCloud: yesNoValue(false),
        tallySerialNos: listValue(['765432109', '765432110']),
        addDescriptionAndScope: 'Textile manufacturer with two units in Surat. Uses Tally Prime for accounts and inventory across both units.',
        registrationType: 'Regular',
        gstNumber: SAMPLE_CUSTOMER.gstNumber,
        panNumber: 'AAKCS1234M',
        tanNumber: 'SRTS12345A',
        cinNo: 'U17110GJ2009PTC056789',
        msmeRegnNumber: 'UDYAM-GJ-22-0012345',
        accountName: SAMPLE_CUSTOMER.organizationName,
        bankName: 'State Bank of India',
        typeOfAccount: 'Current Account',
        accountNo: '32109876543',
        ifscCode: 'SBIN0001234',
        bankAddress: 'Ring Road Branch, Surat',
    },
    issuer: null,
    bankAccounts: SAMPLE_BANK_ACCOUNTS,
    customer: SAMPLE_CUSTOMER,
    billing: SAMPLE_BILLING,
    shipping: SAMPLE_SHIPPING,
    owner: SAMPLE_OWNER,
};

export const organizationPdfAdapter = recordPdfAdapter({
    shape: { alias: 'organization', ownerAlias: 'assignedTo' },
    auditEntityType: 'Organization',
    fileNameDocument: 'ORGANIZATION',
    loadRecordMeta,
    loadSource,
    sample: SAMPLE_ORGANIZATION,
    sampleOptions: { longKey: 'addDescriptionAndScope', keep: ['accountCode', 'organizationName', 'accountStatus', 'activeAmc', 'activeCloud'] },
});
