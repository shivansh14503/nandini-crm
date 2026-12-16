import { prisma } from '../../../config/prisma.js';
import { HttpError } from '../../../utils/httpError.js';
import { parseCustomFields, text, toWallClock } from '../../../utils/mappers.js';
import type { AuthUser } from '../../../types/user.types.js';
import { assertTicketAccess } from '../../helpdesk-teams/helpdeskTeam.access.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import { companyService } from '../../company-settings/company.service.js';
import { ownerName, type RecordMeta, type PdfRecordAccess } from './contextTypes.js';
import { issuerBranding } from './quotationContext.js';
import {
    dateValue,
    latestOf,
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

/**
 * TICKET context (CRM-442): a service report. The ticket's organization and contact print as the Customer (the
 * organization's GST Number and addresses), the person it is assigned to as `assignedTo` (blank while it waits with its team).
 */

const notFound = () => HttpError.notFound('Ticket not found');

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.ticket.findFirst({
        where: { id: recordId, isDeleted: false },
        select: { id: true, ticketNumber: true, ticketSubject: true, organizationName: true, contact: true, updatedAt: true, assignedTo: true, createdBy: true, teamId: true, organization: { select: { updatedAt: true } } },
    });
    if (!row) throw notFound();
    assertTicketAccess(user, row, access);
    const [shown, owner, principal] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
        companyService.principalIssuer(),
    ]);
    const number = shown.has('ticket') ? row.ticketNumber : '';
    const who = row.organizationName || row.contact;
    return {
        id: row.id,
        updatedAt: latestOf(row.updatedAt, row.organization?.updatedAt),
        fileName: { number, customer: who, organization: row.organizationName ?? '', contact: row.contact ?? '', title: row.ticketSubject ?? '', owner: ownerName(row.assignedTo, owner) },
        title: [number, row.ticketSubject, who].filter(Boolean).join(' · ') || 'Ticket',
        branding: issuerBranding(principal),
        ...(owner?.signatureAssetKey ? { signatureAssetKey: owner.signatureAssetKey } : {}),
    };
}

async function loadSource(recordId: string): Promise<RecordSource> {
    const row = await prisma.ticket.findFirst({
        where: { id: recordId, isDeleted: false },
        include: {
            team: { select: { name: true } },
            organization: {
                select: {
                    mailingName: true,
                    gstNumber: true,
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
                },
            },
        },
    });
    if (!row) throw notFound();
    const [shown, owner, issuer] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: PERSON_SELECT }) : null,
        companyService.principalIssuer(),
    ]);
    const org = row.organization;
    const billing = org
        ? { street: text(org.billingStreet || org.billingAddress), city: text(org.billingCity), state: text(org.billingState), postalCode: text(org.billingPostalCode), country: text(org.billingCountry) }
        : NO_ADDRESS;
    return {
        id: row.id,
        values: {
            ticketNumber: shown.has('ticket') ? row.ticketNumber : '',
            ticketSubject: text(row.ticketSubject),
            createdAt: dateValue(row.createdAt),
            organizationName: row.organizationName,
            contact: row.contact,
            contactNumber: text(row.contactNumber),
            contactEmail: text(row.contactEmail),
            leftJob: row.leftJob,
            natureOfCall: text(row.natureOfCall),
            ticketPriority: text(row.ticketPriority),
            ticketStatus: row.ticketStatus,
            source: row.source,
            supportType: row.supportType,
            supportMode: text(row.supportMode),
            dueDate: { kind: 'wallClock', value: toWallClock(row.dueDate) },
            team: text(row.team?.name),
            amcFlag: yesNoValue(row.amcFlag),
            cloudFlag: yesNoValue(row.cloudFlag),
            accountAddress: text(row.accountAddress),
            problemReported: row.problemReported,
            problemObserved: text(row.problemObserved),
            rca: text(row.rca),
            resolution: text(row.resolution),
            reasonForEscalatedCalls: text(row.reasonForEscalatedCalls),
            addDescription: text(row.addDescription),
        },
        issuer,
        customer: {
            organizationName: row.organizationName,
            mailingName: text(org?.mailingName),
            gstNumber: text(org?.gstNumber),
            contactName: row.contact,
            contactMobile: text(row.contactNumber),
            contactEmail: text(row.contactEmail),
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

export const SAMPLE_TICKET: Omit<RecordSource, 'customValues'> = {
    id: 'sample',
    values: {
        ticketNumber: 'TKT-01542',
        ticketSubject: 'GST return export fails after the Tally Prime upgrade',
        createdAt: dateValue('2026-11-18'),
        organizationName: SAMPLE_CUSTOMER.organizationName,
        contact: SAMPLE_CUSTOMER.contactName,
        contactNumber: SAMPLE_CUSTOMER.contactMobile,
        contactEmail: SAMPLE_CUSTOMER.contactEmail,
        leftJob: 'No',
        natureOfCall: 'Statutory / GST',
        ticketPriority: 'High',
        ticketStatus: 'Resolved',
        source: 'Call',
        supportType: 'Paid',
        supportMode: 'Remote',
        dueDate: { kind: 'wallClock', value: '2026-11-19T17:00' },
        team: 'Support - Surat',
        amcFlag: yesNoValue(true),
        cloudFlag: yesNoValue(false),
        accountAddress: 'Plot 14, GIDC Industrial Estate, Phase II, Surat',
        problemReported: 'GSTR-1 export to JSON stops with an error after upgrading to Tally Prime 5.0.',
        problemObserved: 'The company data was not migrated; old TDL for the e-invoice was still loaded.',
        rca: 'An old TDL loaded at startup overrode the GST report.',
        resolution: 'Migrated the data, removed the old TDL and exported GSTR-1 again. Customer verified the file on the portal.',
        reasonForEscalatedCalls: '',
        addDescription: '',
    },
    issuer: null,
    bankAccounts: SAMPLE_BANK_ACCOUNTS,
    customer: SAMPLE_CUSTOMER,
    billing: SAMPLE_BILLING,
    shipping: SAMPLE_SHIPPING,
    owner: SAMPLE_OWNER,
};

export const ticketPdfAdapter = recordPdfAdapter({
    shape: { alias: 'ticket', ownerAlias: 'assignedTo' },
    auditEntityType: 'Ticket',
    fileNameDocument: 'TICKET',
    loadRecordMeta,
    loadSource,
    sample: SAMPLE_TICKET,
    sampleOptions: { longKey: 'resolution', keep: ['ticketNumber', 'ticketSubject', 'createdAt', 'organizationName', 'contact', 'ticketStatus', 'source', 'supportType', 'dueDate', 'leftJob', 'amcFlag', 'cloudFlag', 'problemReported'] },
});
