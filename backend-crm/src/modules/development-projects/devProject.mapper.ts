import type { Prisma } from '../../generated/prisma/client.js';
import { decimalToString, fromOptionalDateOnly, nullable, parseCustomFields, serializeCustomFields, text, toDateOnly, toIso } from '../../utils/mappers.js';
import { RECORD_FILE_SELECT, toRecordFileDto, type RecordFileDto } from '../files/recordFile.dto.js';
import {
    CLOSING_FILE_FIELDS,
    PROJECT_FILE_FIELDS,
    TEST_FILE_CATEGORY,
    VERSION_FILE_FIELDS,
    type ClosingFileKey,
    type ProjectFileKey,
    type RequirementStatus,
    type VersionFileKey,
    type VersionResult,
} from './devProject.constants.js';
import type { DevProjectInput } from './devProject.validator.js';

/** What a project read loads with it: the requirement lines in order and the linked files. */
export const DEV_PROJECT_INCLUDE = {
    requirements: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
    // The form's and Close Project's files: versions and test results load their own (DEV_PROJECT_VERSION_INCLUDE).
    files: { where: { versionId: null }, orderBy: { createdAt: 'asc' }, select: { category: true, file: { select: RECORD_FILE_SELECT } } },
} as const satisfies Prisma.DevelopmentProjectInclude;

export type DevProjectRow = Prisma.DevelopmentProjectGetPayload<{ include: typeof DEV_PROJECT_INCLUDE }>;

export interface DevProjectRequirementDto {
    id: string;
    text: string;
    status: RequirementStatus;
    /** Number of the version that delivered the line; absent while Open. */
    deliveredInVersion?: number;
}

/** `DevelopmentProject` from frontend-crm/src/types/developmentProject.types.ts. */
export interface DevProjectDto {
    id: string;
    projectNumber: string;
    status: string;
    organizationName: string;
    organizationId?: string;
    contact: string;
    contactId?: string;
    contactNumber: string;
    contactEmail: string;
    /** Decimals as strings; '' when empty. */
    projectAmount: string;
    advanceReceived: string;
    advanceAmount: string;
    /** Project Amount less the Advance Amount; '' without a Project Amount. */
    balanceDue: string;
    tallyRelease: string;
    /** `YYYY-MM-DD` or ''. */
    expectedCloseDate: string;
    tallySerialNo: string;
    /** Developer (username). */
    assignedTo: string;
    requirements: DevProjectRequirementDto[];
    requirementNotes: string;
    sampleDataFiles: RecordFileDto[];
    lastRunningTdlFiles: RecordFileDto[];
    excelTemplateFiles: RecordFileDto[];
    /** Why the project is On Hold or Cancelled ('' otherwise). */
    statusReason: string;
    /** `YYYY-MM-DD` the final version went live ('' until Mark deployed). */
    deployedOn: string;
    deploymentNotes: string;
    /** Close Project (step 5): `YYYY-MM-DD` or ''; kept after Reopen, so closing again starts from them. */
    closureDate: string;
    finalCustomizationList: string;
    finalRemarks: string;
    userManualFiles: RecordFileDto[];
    finalTcpFiles: RecordFileDto[];
    finalSampleDataFiles: RecordFileDto[];
    /** Why the project was last reopened ('' when never). */
    reopenReason: string;
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    /** Username of the last editor; empty until the record is first modified. */
    updatedBy: string;
    /** Admin-defined custom field values keyed by FormFieldDefinition.fieldKey. */
    customFields: Record<string, unknown>;
}

/** Project Amount less the Advance Amount, to the paisa ('' without a Project Amount). Pure. */
export function balanceDue(projectAmount: string, advanceAmount: string): string {
    if (!projectAmount) return '';
    const paise = Math.round(Number(projectAmount) * 100) - Math.round(Number(advanceAmount || 0) * 100);
    return (paise / 100).toFixed(2);
}

function filesOf(row: DevProjectRow, key: ProjectFileKey | ClosingFileKey): RecordFileDto[] {
    const category = [...PROJECT_FILE_FIELDS, ...CLOSING_FILE_FIELDS].find((f) => f.key === key)?.category;
    return row.files.filter((f) => f.category === category).map((f) => toRecordFileDto(f.file));
}

export function toDevProjectDto(row: DevProjectRow): DevProjectDto {
    const projectAmount = decimalToString(row.projectAmount);
    const advanceAmount = decimalToString(row.advanceAmount);
    return {
        id: row.id,
        projectNumber: row.projectNumber,
        status: row.status,
        organizationName: row.organizationName,
        organizationId: row.organizationId ?? undefined,
        contact: row.contact,
        contactId: row.contactId ?? undefined,
        contactNumber: text(row.contactNumber),
        contactEmail: text(row.contactEmail),
        projectAmount,
        advanceReceived: row.advanceReceived,
        advanceAmount,
        balanceDue: balanceDue(projectAmount, advanceAmount),
        tallyRelease: text(row.tallyRelease),
        expectedCloseDate: toDateOnly(row.expectedCloseDate),
        tallySerialNo: text(row.tallySerialNo),
        assignedTo: row.assignedTo,
        requirements: row.requirements.map((r) => ({
            id: r.id,
            text: r.text,
            status: r.status as RequirementStatus,
            ...(r.deliveredInVersion !== null && { deliveredInVersion: r.deliveredInVersion }),
        })),
        requirementNotes: text(row.requirementNotes),
        sampleDataFiles: filesOf(row, 'sampleDataFiles'),
        lastRunningTdlFiles: filesOf(row, 'lastRunningTdlFiles'),
        excelTemplateFiles: filesOf(row, 'excelTemplateFiles'),
        // While On Hold or Cancelled only: a resumed project keeps no stale reason on screen.
        statusReason: row.status === 'On Hold' || row.status === 'Cancelled' ? text(row.statusReason) : '',
        deployedOn: toDateOnly(row.deployedOn),
        deploymentNotes: text(row.deploymentNotes),
        closureDate: toDateOnly(row.closureDate),
        finalCustomizationList: text(row.finalCustomizationList),
        finalRemarks: text(row.finalRemarks),
        userManualFiles: filesOf(row, 'userManualFiles'),
        finalTcpFiles: filesOf(row, 'finalTcpFiles'),
        finalSampleDataFiles: filesOf(row, 'finalSampleDataFiles'),
        reopenReason: text(row.reopenReason),
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
        createdBy: row.createdBy,
        updatedBy: row.updatedBy ?? '',
        customFields: parseCustomFields(row.customDataJson),
    };
}

export interface DevProjectLink {
    id: string | null;
    name: string;
}

export interface DevProjectLinks {
    organization: DevProjectLink;
    contact: DevProjectLink;
}

/** Writable columns of the project row; links come from the service, requirement lines and files from their tables. */
export function toDevProjectData(
    input: DevProjectInput,
    links: DevProjectLinks,
): Omit<Prisma.DevelopmentProjectUncheckedCreateInput, 'projectNumber' | 'createdBy' | 'status'> {
    return {
        customDataJson: serializeCustomFields(input.customFields),
        organizationName: links.organization.name,
        organizationId: links.organization.id,
        contact: links.contact.name,
        contactId: links.contact.id,
        contactNumber: nullable(input.contactNumber),
        contactEmail: nullable(input.contactEmail),
        projectAmount: input.projectAmount ?? null,
        advanceReceived: input.advanceReceived,
        advanceAmount: input.advanceAmount ?? null,
        tallyRelease: nullable(input.tallyRelease),
        expectedCloseDate: fromOptionalDateOnly(input.expectedCloseDate),
        tallySerialNo: nullable(input.tallySerialNo),
        assignedTo: input.assignedTo,
        requirementNotes: nullable(input.requirementNotes),
    };
}

/**
 * The audit snapshot of a project: its columns, the requirement lines as text and the files by name, so the audit log
 * shows what changed in words.
 */
export function devProjectAuditSnapshot(dto: DevProjectDto): Record<string, unknown> {
    const { requirements, sampleDataFiles, lastRunningTdlFiles, excelTemplateFiles, userManualFiles, finalTcpFiles, finalSampleDataFiles, ...rest } = dto;
    const names = (files: RecordFileDto[]) => files.map((f) => f.fileName);
    return {
        ...rest,
        requirements: requirements.map((r) => r.text),
        sampleDataFiles: names(sampleDataFiles),
        lastRunningTdlFiles: names(lastRunningTdlFiles),
        excelTemplateFiles: names(excelTemplateFiles),
        userManualFiles: names(userManualFiles),
        finalTcpFiles: names(finalTcpFiles),
        finalSampleDataFiles: names(finalSampleDataFiles),
    };
}

// ── Versions and the Discussion tab (step 3) ─────────────────────────────────

export const DEV_PROJECT_VERSION_INCLUDE = {
    files: { orderBy: { createdAt: 'asc' }, select: { category: true, file: { select: RECORD_FILE_SELECT } } },
} as const satisfies Prisma.DevelopmentProjectVersionInclude;

export type DevProjectVersionRow = Prisma.DevelopmentProjectVersionGetPayload<{ include: typeof DEV_PROJECT_VERSION_INCLUDE }>;

/** `DevelopmentProjectVersion` in frontend-crm/src/types/developmentProject.types.ts. */
export type DevProjectVersionDto = {
    id: string;
    versionNumber: number;
    comment: string;
    isFinal: boolean;
    result: VersionResult;
    testNotes: string;
    /** Username of the tester; '' while Waiting or Replaced. */
    testedBy: string;
    testedAt: string;
    /** Error screenshots, updated sample data … attached to the test result. */
    testFiles: RecordFileDto[];
    /** Requirement lines (ids) this version delivered. */
    deliveredRequirementIds: string[];
    createdBy: string;
    createdAt: string;
} & Record<VersionFileKey, RecordFileDto[]>;

const versionFiles = (row: DevProjectVersionRow, category: string): RecordFileDto[] =>
    row.files.filter((f) => f.category === category).map((f) => toRecordFileDto(f.file));

/** `deliveredBy` maps a version number to the requirement lines it delivered (DevelopmentProjectRequirement). */
export function toDevProjectVersionDto(row: DevProjectVersionRow, deliveredBy: ReadonlyMap<number, string[]>): DevProjectVersionDto {
    return {
        id: row.id,
        versionNumber: row.versionNumber,
        comment: row.comment,
        isFinal: row.isFinal,
        result: row.result as VersionResult,
        testNotes: text(row.testNotes),
        testedBy: text(row.testedBy),
        testedAt: row.testedAt ? toIso(row.testedAt) : '',
        ...(Object.fromEntries(VERSION_FILE_FIELDS.map((f) => [f.key, versionFiles(row, f.category)])) as Record<VersionFileKey, RecordFileDto[]>),
        testFiles: versionFiles(row, TEST_FILE_CATEGORY),
        deliveredRequirementIds: deliveredBy.get(row.versionNumber) ?? [],
        createdBy: row.createdBy,
        createdAt: toIso(row.createdAt),
    };
}

export type DevProjectCommentRow = Prisma.DevelopmentProjectCommentGetPayload<object>;

/** `DevelopmentProjectComment` in frontend-crm/src/types/developmentProject.types.ts. */
export interface DevProjectCommentDto {
    id: string;
    body: string;
    isQuestion: boolean;
    replyToId: string;
    /** For a question: who answered it and when ('' while unanswered). */
    answeredBy: string;
    answeredAt: string;
    createdBy: string;
    createdAt: string;
}

export function toDevProjectCommentDto(row: DevProjectCommentRow): DevProjectCommentDto {
    return {
        id: row.id,
        body: row.body,
        isQuestion: row.isQuestion,
        replyToId: text(row.replyToId),
        answeredBy: text(row.answeredBy),
        answeredAt: row.answeredAt ? toIso(row.answeredAt) : '',
        createdBy: row.createdBy,
        createdAt: toIso(row.createdAt),
    };
}
