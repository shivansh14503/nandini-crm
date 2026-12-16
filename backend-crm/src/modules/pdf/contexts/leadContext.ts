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
    listValue,
    personOf,
    PERSON_SELECT,
    recordPdfAdapter,
    SAMPLE_BANK_ACCOUNTS,
    SAMPLE_BILLING,
    SAMPLE_CUSTOMER,
    SAMPLE_OWNER,
    SAMPLE_SHIPPING,
    wallClockValue,
    type RecordSource,
} from './recordContext.js';

/**
 * LEAD context (CRM-442). A lead prints the principal company of Admin › Company Details, its own contact person and
 * organization as the Customer, its Billing / Shipping address (the form's primary / other address) and its owner as
 * `assignedTo`.
 */

const notFound = () => HttpError.notFound('Lead not found');

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.lead.findFirst({
        where: { id: recordId, isDeleted: false },
        select: { id: true, leadCode: true, name: true, organizationName: true, updatedAt: true, assignedTo: true, createdBy: true },
    });
    if (!row) throw notFound();
    assertRecordAccess(user, row, 'leads', access);
    const [shown, owner, principal] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
        companyService.principalIssuer(),
    ]);
    const number = shown.has('lead') ? row.leadCode : '';
    const who = row.organizationName || row.name;
    return {
        id: row.id,
        updatedAt: row.updatedAt,
        fileName: { number, customer: who, organization: row.organizationName ?? '', contact: row.name, owner: ownerName(row.assignedTo, owner) },
        title: [number, who].filter(Boolean).join(' · ') || 'Lead',
        branding: issuerBranding(principal),
        ...(owner?.signatureAssetKey ? { signatureAssetKey: owner.signatureAssetKey } : {}),
    };
}

async function loadSource(recordId: string): Promise<RecordSource> {
    const row = await prisma.lead.findFirst({ where: { id: recordId, isDeleted: false }, include: { emailAddress: FIRST_EMAIL } });
    if (!row) throw notFound();
    const [shown, owner, issuer] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: PERSON_SELECT }) : null,
        companyService.principalIssuer(),
    ]);
    const email = text(row.emailAddress[0]?.email);
    return {
        id: row.id,
        values: {
            // Numbers without an admin-added series stay in the backend (blank, so `hideIfEmpty` fields drop out).
            leadCode: shown.has('lead') ? row.leadCode : '',
            name: row.name,
            mobile: text(row.mobile),
            otherPhone: text(row.otherPhone),
            emailAddress: email,
            designation: text(row.designation),
            department: text(row.department),
            organizationName: text(row.organizationName),
            tradeName: text(row.tradeName),
            mailingName: text(row.mailingName),
            registrationType: text(row.registrationType),
            gstNumber: text(row.gstNumber),
            turnover: text(row.turnover),
            noOfEmployee: text(row.noOfEmployee),
            leadSource: text(row.leadSource),
            leadType: text(row.leadType),
            status: row.status,
            rating: text(row.rating),
            referredBy: text(row.referredBy),
            partnerCompany: text(row.partnerCompany),
            followupType: text(row.followupType),
            customerResponse: text(row.customerResponse),
            nextFollowupDate: wallClockValue(row.nextFollowupDate, text(row.nextFollowupTime)),
            productCategory: listValue(parseStringArray(row.productCategoryJson)),
            remarks: text(row.remarks),
            description: text(row.description),
        },
        issuer,
        customer: {
            organizationName: text(row.organizationName),
            mailingName: text(row.mailingName),
            gstNumber: text(row.gstNumber),
            contactName: row.name,
            contactMobile: text(row.mobile),
            contactEmail: email,
        },
        billing: { street: text(row.primaryAddress), city: text(row.primaryCity), state: text(row.primaryState), postalCode: text(row.primaryPostalCode), country: text(row.primaryCountry) },
        shipping: row.copyAddressFromLeft
            ? { street: text(row.primaryAddress), city: text(row.primaryCity), state: text(row.primaryState), postalCode: text(row.primaryPostalCode), country: text(row.primaryCountry) }
            : { street: text(row.otherAddress), city: text(row.otherCity), state: text(row.otherState), postalCode: text(row.otherPostalCode), country: text(row.otherCountry) },
        owner: personOf(row.assignedTo, owner),
        customValues: parseCustomFields(row.customDataJson),
    };
}

export const SAMPLE_LEAD: Omit<RecordSource, 'customValues'> = {
    id: 'sample',
    values: {
        leadCode: 'LD-00231',
        name: SAMPLE_CUSTOMER.contactName,
        mobile: SAMPLE_CUSTOMER.contactMobile,
        otherPhone: '+91 261 245 6789',
        emailAddress: SAMPLE_CUSTOMER.contactEmail,
        designation: 'Accounts Head',
        department: 'Accounts',
        organizationName: SAMPLE_CUSTOMER.organizationName,
        tradeName: 'SG Textiles',
        mailingName: SAMPLE_CUSTOMER.mailingName,
        registrationType: 'Regular',
        gstNumber: SAMPLE_CUSTOMER.gstNumber,
        turnover: '5 - 10 Cr',
        noOfEmployee: '51 - 100',
        leadSource: 'Website',
        leadType: 'Inbound',
        status: 'Interested',
        rating: 'Hot',
        referredBy: '',
        partnerCompany: '',
        followupType: 'Call',
        customerResponse: 'Asked for a demo',
        nextFollowupDate: wallClockValue('2026-11-24', '11:30'),
        productCategory: listValue(['Tally Prime', 'Tally on Cloud']),
        remarks: 'Wants Tally Prime for 3 users with remote access for the branch office.\nDemo to be planned with the accounts team.',
        description: '',
    },
    issuer: null,
    bankAccounts: SAMPLE_BANK_ACCOUNTS,
    customer: SAMPLE_CUSTOMER,
    billing: SAMPLE_BILLING,
    shipping: SAMPLE_SHIPPING,
    owner: SAMPLE_OWNER,
};

export const leadPdfAdapter = recordPdfAdapter({
    shape: { alias: 'lead', ownerAlias: 'assignedTo' },
    auditEntityType: 'Lead',
    fileNameDocument: 'LEAD',
    loadRecordMeta,
    loadSource,
    sample: SAMPLE_LEAD,
    sampleOptions: { longKey: 'remarks', keep: ['leadCode', 'name', 'status'] },
});
