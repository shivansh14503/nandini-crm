import { prisma } from '../../../config/prisma.js';
import { HttpError } from '../../../utils/httpError.js';
import { parseCustomFields, parseStringArray, text } from '../../../utils/mappers.js';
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
    NO_ADDRESS,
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

/** CONTACT context (CRM-442): the contact, its organization (name, GST Number and addresses) as the Customer, and its owner. */

const notFound = () => HttpError.notFound('Contact not found');

const ORGANIZATION_SELECT = {
    mailingName: true,
    gstNumber: true,
    updatedAt: true,
    copyAddressFromBilling: true,
    billingAddress: true,
    billingStreet: true,
    billingCity: true,
    billingState: true,
    billingPostalCode: true,
    billingCountry: true,
    shippingAddress: true,
    shippingStreet: true,
    shippingCity: true,
    shippingState: true,
    shippingPostalCode: true,
    shippingCountry: true,
} as const;

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.contact.findFirst({
        where: { id: recordId, isDeleted: false },
        select: { id: true, contactCode: true, name: true, organizationName: true, updatedAt: true, assignedTo: true, createdBy: true, organization: { select: { updatedAt: true } } },
    });
    if (!row) throw notFound();
    assertRecordAccess(user, row, 'contacts', access);
    const [shown, owner, principal] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
        companyService.principalIssuer(),
    ]);
    const number = shown.has('contact') ? row.contactCode : '';
    return {
        id: row.id,
        updatedAt: latestOf(row.updatedAt, row.organization?.updatedAt),
        fileName: { number, customer: row.organizationName || row.name, organization: row.organizationName ?? '', contact: row.name, owner: ownerName(row.assignedTo, owner) },
        title: [number, row.name, row.organizationName].filter(Boolean).join(' · ') || 'Contact',
        branding: issuerBranding(principal),
        ...(owner?.signatureAssetKey ? { signatureAssetKey: owner.signatureAssetKey } : {}),
    };
}

async function loadSource(recordId: string): Promise<RecordSource> {
    const row = await prisma.contact.findFirst({ where: { id: recordId, isDeleted: false }, include: { emailAddress: FIRST_EMAIL, organization: { select: ORGANIZATION_SELECT } } });
    if (!row) throw notFound();
    const [shown, owner, issuer] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: PERSON_SELECT }) : null,
        companyService.principalIssuer(),
    ]);
    const org = row.organization;
    const email = text(row.emailAddress[0]?.email);
    const billing = org
        ? { street: text(org.billingStreet || org.billingAddress), city: text(org.billingCity), state: text(org.billingState), postalCode: text(org.billingPostalCode), country: text(org.billingCountry) }
        : NO_ADDRESS;
    return {
        id: row.id,
        values: {
            contactCode: shown.has('contact') ? row.contactCode : '',
            name: row.name,
            mobile: row.mobile,
            officePhone: text(row.officePhone),
            phone3: text(row.phone3),
            phone4: text(row.phone4),
            phone5: text(row.phone5),
            emailAddress: email,
            organizationName: row.organizationName,
            designation: text(row.designation),
            department: text(row.department),
            leftJob: row.leftJob,
            isPrimaryContact: yesNoValue(row.isPrimaryContact),
            communicationType: listValue(parseStringArray(row.communicationTypeJson)),
            doNotCall: yesNoValue(row.doNotCall),
            addDescription: text(row.addDescription),
        },
        issuer,
        customer: {
            organizationName: row.organizationName,
            mailingName: text(org?.mailingName),
            gstNumber: text(org?.gstNumber),
            contactName: row.name,
            contactMobile: row.mobile,
            contactEmail: email,
        },
        billing,
        shipping: !org
            ? NO_ADDRESS
            : org.copyAddressFromBilling
              ? billing
              : { street: text(org.shippingStreet || org.shippingAddress), city: text(org.shippingCity), state: text(org.shippingState), postalCode: text(org.shippingPostalCode), country: text(org.shippingCountry) },
        owner: personOf(row.assignedTo, owner),
        customValues: parseCustomFields(row.customDataJson),
    };
}

export const SAMPLE_CONTACT: Omit<RecordSource, 'customValues'> = {
    id: 'sample',
    values: {
        contactCode: 'CON-00877',
        name: SAMPLE_CUSTOMER.contactName,
        mobile: SAMPLE_CUSTOMER.contactMobile,
        officePhone: '+91 261 245 6789',
        phone3: '',
        phone4: '',
        phone5: '',
        emailAddress: SAMPLE_CUSTOMER.contactEmail,
        organizationName: SAMPLE_CUSTOMER.organizationName,
        designation: 'Accounts Head',
        department: 'Accounts',
        leftJob: 'No',
        isPrimaryContact: yesNoValue(true),
        communicationType: listValue(['Call', 'Email', 'WhatsApp']),
        doNotCall: yesNoValue(false),
        addDescription: 'Decides on Tally renewals and support plans. Prefers calls after 3 PM.',
    },
    issuer: null,
    bankAccounts: SAMPLE_BANK_ACCOUNTS,
    customer: SAMPLE_CUSTOMER,
    billing: SAMPLE_BILLING,
    shipping: SAMPLE_SHIPPING,
    owner: SAMPLE_OWNER,
};

export const contactPdfAdapter = recordPdfAdapter({
    shape: { alias: 'contact', ownerAlias: 'assignedTo' },
    auditEntityType: 'Contact',
    fileNameDocument: 'CONTACT',
    loadRecordMeta,
    loadSource,
    sample: SAMPLE_CONTACT,
    sampleOptions: { longKey: 'addDescription', keep: ['contactCode', 'name', 'mobile', 'organizationName', 'leftJob', 'isPrimaryContact', 'doNotCall'] },
});
