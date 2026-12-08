import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../config/fieldLimits';
import { configurableOption, customFieldsSchema, optionalLongText, optionalString, optionalText, requiredLongText, requiredString, requiredText, tallySerialNoOptional, zodEmailOptional, zodPhoneOptional } from './common';

// Same shapes the API accepts (backend-crm/src/validators/common.ts optionalAmountString / optionalDate).
const AMOUNT_PATTERN = /^\d{1,16}(\.\d{1,2})?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Non-negative amount with up to 2 decimals, kept as text (amount inputs hold strings); blank allowed. */
const optionalAmount = (fieldName: string) =>
    optionalString.refine((v) => !v || AMOUNT_PATTERN.test(v), {
        message: `${fieldName} must be a non-negative amount with up to 2 decimals.`,
    });

/** `YYYY-MM-DD` that exists on the calendar; blank allowed. */
const optionalDate = (fieldName: string) =>
    optionalString.refine((v) => !v || (DATE_PATTERN.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v), {
        message: `${fieldName} must be a valid date.`,
    });

/** Uploaded files of one file field (the form holds the API's file objects). */
const files = z.array(z.object({ id: z.string().min(1) }).passthrough()).default([]);

/**
 * Mirrors backend-crm/src/modules/development-projects/devProject.validator.ts. Only locked fields are required here
 * (docs/field-locking-policy.md); soft-required ones come from the form configuration, which useRhfForm applies.
 */
export const developmentProjectFormSchema = z
    .object({
        // Project Details
        organizationName: requiredText('Organization Name', L.organizationName),
        organizationId: optionalString,
        contact: requiredText('Contact Person', L.personName),
        contactId: optionalString,
        contactNumber: zodPhoneOptional,
        contactEmail: zodEmailOptional,
        assignedTo: requiredString('Developer'),
        expectedCloseDate: optionalDate('Expected Close Date'),
        tallyRelease: optionalText('Tally Release', L.option),
        tallySerialNo: tallySerialNoOptional('Tally Serial Number'),

        // Amount
        projectAmount: optionalAmount('Project Amount'),
        advanceReceived: configurableOption('Advance Received', 'No'),
        advanceAmount: optionalAmount('Advance Amount'),

        // Requirement & Customization
        requirements: z
            .array(
                z
                    .object({
                        id: z.string().optional(),
                        text: z.string().trim().min(1, { message: 'Write the requirement, or remove the line.' }),
                    })
                    .passthrough()
            )
            .max(200, { message: 'Customization Requirement Checklist can hold at most 200 lines.' })
            .default([]),
        requirementNotes: optionalLongText,

        // Attachments
        sampleDataFiles: files,
        lastRunningTdlFiles: files,
        excelTemplateFiles: files,

        /** Admin-defined custom field values (validated against the form configuration by useRhfForm). */
        customFields: customFieldsSchema,
    })
    .superRefine((project, ctx) => {
        if (project.advanceReceived !== 'Yes') return;
        if (!project.advanceAmount) {
            ctx.addIssue({ code: 'custom', path: ['advanceAmount'], message: 'Advance Amount is required when Advance Received is Yes.' });
        } else if (project.projectAmount && Number(project.advanceAmount) > Number(project.projectAmount)) {
            ctx.addIssue({ code: 'custom', path: ['advanceAmount'], message: 'Advance Amount cannot be more than the Project Amount.' });
        }
    });

export type DevelopmentProjectFormSchemaType = z.infer<typeof developmentProjectFormSchema>;

// ── The version loop (backend devProject.loop.validator.ts) ──────────────────

/** Uploaded files of a dialog field (no default: the dialogs start every field empty). */
const fileList = z.array(z.object({ id: z.string().min(1) }).passthrough());

/** Send version: a comment and at least one TCP file. */
export const sendVersionFormSchema = z.object({
    comment: requiredLongText('Comment'),
    isFinal: z.boolean(),
    requirementIds: z.array(z.string()),
    tcpFiles: fileList.refine((list) => list.length > 0, { message: 'Upload the TCP file of this version.' }),
    screenshotFiles: fileList,
    documentFiles: fileList,
});
export type SendVersionFormValues = z.infer<typeof sendVersionFormSchema>;

/** Test a version: Issues found needs testing notes. */
export const testVersionFormSchema = z
    .object({
        result: z.enum(['Passed', 'Issues found'], { message: 'Pick Passed or Issues found.' }),
        notes: optionalLongText,
        files: fileList,
    })
    .superRefine((input, ctx) => {
        if (input.result === 'Issues found' && !input.notes?.trim()) {
            ctx.addIssue({ code: 'custom', path: ['notes'], message: 'Write what is wrong, so the developer can fix it.' });
        }
    });
export type TestVersionFormValues = z.infer<typeof testVersionFormSchema>;
