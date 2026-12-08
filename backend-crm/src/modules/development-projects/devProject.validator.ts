import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    booleanQuery,
    createdWithinDaysQuery,
    csvQuery,
    customFieldsSchema,
    enumWithDefault,
    optionalAmountString,
    optionalDate,
    optionalEmail,
    optionalLongText,
    optionalPhone,
    optionalTallySerialNo,
    optionalText,
    requiredPersonName,
    requiredText,
    requiredUpperText,
} from '../../validators/common.js';
import type { PastCheck } from '../../validators/notInPast.js';
import { ADVANCE_RECEIVED_OPTIONS, MAX_FILES_PER_FIELD, MAX_REQUIREMENTS } from './devProject.constants.js';

/** One requirement line as the form sends it: `id` for a line that already exists, none for a new one. */
const requirementLineSchema = z.object({
    id: optionalText('Requirement', 50),
    text: z.string({ error: 'Each requirement needs some text.' }).trim().min(1, { message: 'Each requirement needs some text.' }),
});

/** File ids uploaded through /api/files for one file field of the form. */
const fileIds = (label: string) =>
    z
        .array(z.string().trim().min(1).max(50), { error: `${label} must be a list of uploaded files.` })
        .max(MAX_FILES_PER_FIELD, { message: `${label} can hold at most ${MAX_FILES_PER_FIELD} files.` })
        .default([])
        .transform((ids) => [...new Set(ids)]);

/**
 * The project form (frontend-crm/src/validations/developmentProject.schema.ts). Only locked fields
 * (docs/field-locking-policy.md) are required here; the rest are enforced from the form configuration.
 * `status` is not part of it: the project's actions set it.
 */
export const devProjectInputSchema = z
    .object({
        organizationName: requiredUpperText('Organization Name', L.organizationName),
        organizationId: optionalText('Organization', 50),
        contact: requiredPersonName('Contact Person', L.personName),
        contactId: optionalText('Contact', 50),
        contactNumber: optionalPhone('Contact Number'),
        contactEmail: optionalEmail,
        projectAmount: optionalAmountString('Project Amount'),
        advanceReceived: enumWithDefault('Advance Received', ADVANCE_RECEIVED_OPTIONS, 'No'),
        advanceAmount: optionalAmountString('Advance Amount'),
        tallyRelease: optionalText('Tally Release', L.option),
        expectedCloseDate: optionalDate('Expected Close Date'),
        tallySerialNo: optionalTallySerialNo('Tally Serial Number'),
        assignedTo: requiredText('Developer', L.username),

        requirements: z
            .array(requirementLineSchema, { error: 'Customization Requirement Checklist must be a list.' })
            .max(MAX_REQUIREMENTS, { message: `Customization Requirement Checklist can hold at most ${MAX_REQUIREMENTS} lines.` })
            .default([]),
        requirementNotes: optionalLongText(),

        sampleDataFiles: fileIds('Sample Data'),
        lastRunningTdlFiles: fileIds('Last Running TDLs'),
        excelTemplateFiles: fileIds('Excel Template'),

        customFields: customFieldsSchema,
    })
    .superRefine((project, ctx) => {
        if (project.advanceReceived === 'Yes' && !project.advanceAmount) {
            ctx.addIssue({ code: 'custom', path: ['advanceAmount'], message: 'Advance Amount is required when Advance Received is Yes.' });
        }
        if (project.advanceAmount && project.projectAmount && Number(project.advanceAmount) > Number(project.projectAmount)) {
            ctx.addIssue({ code: 'custom', path: ['advanceAmount'], message: 'Advance Amount cannot be more than the Project Amount.' });
        }
        const ids = project.requirements.map((r) => r.id).filter(Boolean);
        if (new Set(ids).size !== ids.length) {
            ctx.addIssue({ code: 'custom', path: ['requirements'], message: 'A requirement line was sent twice.' });
        }
    })
    // Advance No keeps no amount.
    .transform((project) => (project.advanceReceived === 'No' ? { ...project, advanceAmount: undefined } : project));

export type DevProjectInput = z.infer<typeof devProjectInputSchema>;

/** The Expected Close Date can't be set in the past (an unchanged stored value passes, so old projects stay editable). */
export const devProjectPastChecks = (input: Pick<DevProjectInput, 'expectedCloseDate'>, before?: Pick<DevProjectInput, 'expectedCloseDate'>): PastCheck[] => [
    { kind: 'date', path: 'expectedCloseDate', label: 'Expected Close Date', value: input.expectedCloseDate, previous: before?.expectedCloseDate },
];

export const devProjectListQuerySchema = z.object({
    status: csvQuery,
    excludeStatus: csvQuery,
    organizationId: z.string().trim().max(50).optional(),
    contactId: z.string().trim().max(50).optional(),
    assignedTo: z.string().trim().max(L.username).optional(),
    /** Only projects the signed-in user works on: created by them or assigned to them ("My Projects"). */
    mine: booleanQuery,
    createdWithinDays: createdWithinDaysQuery,
});

export const DEV_PROJECT_SORT_FIELDS = [
    'createdAt',
    'updatedAt',
    'projectNumber',
    'status',
    'organizationName',
    'assignedTo',
    'expectedCloseDate',
    'projectAmount',
] as const;
