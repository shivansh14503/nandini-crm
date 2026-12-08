import type { Prisma } from '../../generated/prisma/client.js';
import { decimalToString, fromOptionalDateOnly, nullable, parseCustomFields, serializeCustomFields, text, toDateOnly, toIso } from '../../utils/mappers.js';
import { RECORD_FILE_SELECT, toRecordFileDto, type RecordFileDto } from '../files/recordFile.dto.js';
import { PROJECT_FILE_FIELDS, type ProjectFileKey, type RequirementStatus } from './devProject.constants.js';
import type { DevProjectInput } from './devProject.validator.js';

/** What a project read loads with it: the requirement lines in order and the linked files. */
export const DEV_PROJECT_INCLUDE = {
    requirements: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
    files: { orderBy: { createdAt: 'asc' }, select: { category: true, file: { select: RECORD_FILE_SELECT } } },
} as const satisfies Prisma.DevelopmentProjectInclude;

export type DevProjectRow = Prisma.DevelopmentProjectGetPayload<{ include: typeof DEV_PROJECT_INCLUDE }>;

export interface DevProjectRequirementDto {
    id: string;
    text: string;
    status: RequirementStatus;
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

function filesOf(row: DevProjectRow, key: ProjectFileKey): RecordFileDto[] {
    const category = PROJECT_FILE_FIELDS.find((f) => f.key === key)?.category;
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
        requirements: row.requirements.map((r) => ({ id: r.id, text: r.text, status: r.status as RequirementStatus })),
        requirementNotes: text(row.requirementNotes),
        sampleDataFiles: filesOf(row, 'sampleDataFiles'),
        lastRunningTdlFiles: filesOf(row, 'lastRunningTdlFiles'),
        excelTemplateFiles: filesOf(row, 'excelTemplateFiles'),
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
    const { requirements, sampleDataFiles, lastRunningTdlFiles, excelTemplateFiles, ...rest } = dto;
    const names = (files: RecordFileDto[]) => files.map((f) => f.fileName);
    return {
        ...rest,
        requirements: requirements.map((r) => r.text),
        sampleDataFiles: names(sampleDataFiles),
        lastRunningTdlFiles: names(lastRunningTdlFiles),
        excelTemplateFiles: names(excelTemplateFiles),
    };
}
