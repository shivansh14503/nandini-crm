import { prisma } from '../../../config/prisma.js';
import { HttpError } from '../../../utils/httpError.js';
import { decimalToNumber, parseCustomFields, text } from '../../../utils/mappers.js';
import type { AuthUser } from '../../../types/user.types.js';
import { assertRecordAccess } from '../../shared/accessControl.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import { companyService } from '../../company-settings/company.service.js';
import { ownerName, type RecordMeta, type PdfRecordAccess } from './contextTypes.js';
import { issuerBranding } from './quotationContext.js';
import {
    amountValue,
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
    type RecordSource,
} from './recordContext.js';

/**
 * DEVELOPMENT PROJECT context (CRM-442): the Tally customization project, its requirement checklist (one numbered line
 * per requirement, with its status), its organization and contact as the Customer and its developer as `developer`.
 */

const notFound = () => HttpError.notFound('Development project not found');

/** `1. Text (Done)`, one line per requirement in checklist order. */
export function requirementLines(requirements: readonly { text: string; status: string }[]): string {
    return requirements.map((r, i) => `${i + 1}. ${r.text}${r.status ? ` (${r.status})` : ''}`).join('\n');
}

async function loadRecordMeta(recordId: string, user: AuthUser, access: PdfRecordAccess = 'view'): Promise<RecordMeta> {
    const row = await prisma.developmentProject.findFirst({
        where: { id: recordId, isDeleted: false },
        select: {
            id: true,
            projectNumber: true,
            organizationName: true,
            contact: true,
            updatedAt: true,
            assignedTo: true,
            createdBy: true,
            organization: { select: { updatedAt: true } },
        },
    });
    if (!row) throw notFound();
    assertRecordAccess(user, row, 'development-projects', access);
    const [shown, owner, principal, requirements] = await Promise.all([
        shownNumberModules(),
        row.assignedTo ? prisma.user.findUnique({ where: { username: row.assignedTo }, select: { signatureAssetKey: true, fullName: true } }) : null,
        companyService.principalIssuer(),
        prisma.developmentProjectRequirement.aggregate({ where: { projectId: row.id }, _max: { updatedAt: true } }),
    ]);
    const number = shown.has('developmentProject') ? row.projectNumber : '';
    const who = row.organizationName || row.contact;
    return {
        id: row.id,
        updatedAt: latestOf(row.updatedAt, row.organization?.updatedAt, requirements._max.updatedAt),
        fileName: { number, customer: who, organization: row.organizationName ?? '', contact: row.contact ?? '', owner: ownerName(row.assignedTo, owner) },
        title: [number, who].filter(Boolean).join(' · ') || 'Development Project',
        branding: issuerBranding(principal),
        ...(owner?.signatureAssetKey ? { signatureAssetKey: owner.signatureAssetKey } : {}),
    };
}

async function loadSource(recordId: string): Promise<RecordSource> {
    const row = await prisma.developmentProject.findFirst({
        where: { id: recordId, isDeleted: false },
        include: {
            requirements: { orderBy: { sortOrder: 'asc' }, select: { text: true, status: true } },
            organization: {
                select: {
                    mailingName: true,
                    gstNumber: true,
                    billingAddress: true,
                    billingStreet: true,
                    billingCity: true,
                    billingState: true,
                    billingPostalCode: true,
                    billingCountry: true,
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
    return {
        id: row.id,
        values: {
            projectNumber: shown.has('developmentProject') ? row.projectNumber : '',
            status: row.status,
            createdAt: dateValue(row.createdAt),
            organizationName: row.organizationName,
            contact: row.contact,
            contactNumber: text(row.contactNumber),
            contactEmail: text(row.contactEmail),
            expectedCloseDate: dateValue(row.expectedCloseDate),
            tallyRelease: text(row.tallyRelease),
            tallySerialNo: text(row.tallySerialNo),
            projectAmount: amountValue(row.projectAmount === null ? null : decimalToNumber(row.projectAmount)),
            advanceReceived: row.advanceReceived,
            advanceAmount: amountValue(row.advanceAmount === null ? null : decimalToNumber(row.advanceAmount)),
            requirements: requirementLines(row.requirements),
            requirementNotes: text(row.requirementNotes),
            statusReason: text(row.statusReason),
            deployedOn: dateValue(row.deployedOn),
            deploymentNotes: text(row.deploymentNotes),
            closureDate: dateValue(row.closureDate),
            finalCustomizationList: text(row.finalCustomizationList),
            finalRemarks: text(row.finalRemarks),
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
        billing: org
            ? { street: text(org.billingStreet || org.billingAddress), city: text(org.billingCity), state: text(org.billingState), postalCode: text(org.billingPostalCode), country: text(org.billingCountry) }
            : NO_ADDRESS,
        shipping: NO_ADDRESS,
        owner: personOf(row.assignedTo, owner),
        customValues: parseCustomFields(row.customDataJson),
    };
}

export const SAMPLE_DEVELOPMENT_PROJECT: Omit<RecordSource, 'customValues'> = {
    id: 'sample',
    values: {
        projectNumber: 'DP-00064',
        status: 'Development In Progress',
        createdAt: dateValue('2026-11-10'),
        organizationName: SAMPLE_CUSTOMER.organizationName,
        contact: SAMPLE_CUSTOMER.contactName,
        contactNumber: SAMPLE_CUSTOMER.contactMobile,
        contactEmail: SAMPLE_CUSTOMER.contactEmail,
        expectedCloseDate: dateValue('2026-12-15'),
        tallyRelease: 'Tally Prime 5.0',
        tallySerialNo: '765432109',
        projectAmount: amountValue(45000),
        advanceReceived: 'Yes',
        advanceAmount: amountValue(20000),
        requirements: requirementLines([
            { text: 'Sales invoice print with the transporter, vehicle number and e-way bill number', status: 'Done' },
            { text: 'Godown-wise stock summary with re-order levels', status: 'Delivered' },
            { text: 'Outstanding report with the sales person of each party', status: 'Open' },
        ]),
        requirementNotes: 'Invoice format as per the attached sample. Report to open from the Display More Reports menu.',
        statusReason: '',
        deployedOn: dateValue(null),
        deploymentNotes: '',
        closureDate: dateValue(null),
        finalCustomizationList: '',
        finalRemarks: '',
    },
    issuer: null,
    bankAccounts: SAMPLE_BANK_ACCOUNTS,
    customer: SAMPLE_CUSTOMER,
    billing: SAMPLE_BILLING,
    shipping: SAMPLE_SHIPPING,
    owner: SAMPLE_OWNER,
};

export const developmentProjectPdfAdapter = recordPdfAdapter({
    shape: { alias: 'developmentProject', ownerAlias: 'developer' },
    auditEntityType: 'DevelopmentProject',
    fileNameDocument: 'DEVELOPMENT_PROJECT',
    loadRecordMeta,
    loadSource,
    sample: SAMPLE_DEVELOPMENT_PROJECT,
    sampleOptions: { longKey: 'requirements', keep: ['projectNumber', 'status', 'createdAt', 'organizationName', 'contact', 'advanceReceived', 'requirements'] },
});
