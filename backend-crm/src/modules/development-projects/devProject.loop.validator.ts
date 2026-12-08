import { z } from 'zod';
import { optionalDate, optionalLongText, requiredDate, requiredLongText } from '../../validators/common.js';
import { MAX_FILES_PER_FIELD, MAX_REQUIREMENTS, TEST_RESULTS } from './devProject.constants.js';

/**
 * The version loop's requests (Jira CRM-309): send a version, test it, the Discussion tab, Mark deployed, On Hold /
 * Resume and Cancel; Close Project and Reopen (CRM-311). Mirrored in frontend-crm/src/validations/developmentProject.schema.ts.
 */

/** File ids uploaded through /api/files (module `development-projects`). */
const fileIds = (label: string) =>
    z
        .array(z.string().trim().min(1).max(50), { error: `${label} must be a list of uploaded files.` })
        .max(MAX_FILES_PER_FIELD, { message: `${label} can hold at most ${MAX_FILES_PER_FIELD} files.` })
        .default([])
        .transform((ids) => [...new Set(ids)]);

export const sendVersionSchema = z.object({
    comment: requiredLongText('Comment'),
    isFinal: z.boolean().default(false),
    /** Requirement lines this version delivers. */
    requirementIds: z
        .array(z.string().trim().min(1).max(50))
        .max(MAX_REQUIREMENTS)
        .default([])
        .transform((ids) => [...new Set(ids)]),
    tcpFiles: fileIds('TCP File').refine((ids) => ids.length > 0, { message: 'Upload the TCP file of this version.' }),
    screenshotFiles: fileIds('Screenshots'),
    documentFiles: fileIds('Documentation'),
});
export type SendVersionInput = z.infer<typeof sendVersionSchema>;

export const testVersionSchema = z
    .object({
        result: z.enum(TEST_RESULTS, { error: 'Pick Passed or Issues found.' }),
        notes: optionalLongText(),
        files: fileIds('Files'),
    })
    .superRefine((input, ctx) => {
        if (input.result === 'Issues found' && !input.notes) {
            ctx.addIssue({ code: 'custom', path: ['notes'], message: 'Write what is wrong, so the developer can fix it.' });
        }
    });
export type TestVersionInput = z.infer<typeof testVersionSchema>;

export const commentSchema = z.object({
    body: requiredLongText('Message'),
    isQuestion: z.boolean().default(false),
    /** The question this message answers. */
    replyToId: z.string().trim().max(50).optional(),
});
export type CommentInput = z.infer<typeof commentSchema>;

export const deploySchema = z.object({
    /** Defaults to today; never in the future. */
    deployedOn: optionalDate('Deployed On'),
    notes: optionalLongText(),
});
export type DeployInput = z.infer<typeof deploySchema>;

/** On Hold and Cancel. */
export const reasonSchema = z.object({ reason: requiredLongText('Reason') });

/** Close Project (owner's answer Q17): every field and file is mandatory. */
const requiredFiles = (label: string) => fileIds(label).refine((ids) => ids.length > 0, { message: `Upload the ${label}.` });

export const closeSchema = z.object({
    /** Never in the future. */
    closureDate: requiredDate('Closure Date'),
    finalCustomizationList: requiredLongText('Final Developed Customization List'),
    finalRemarks: requiredLongText('Final Remarks'),
    userManualFiles: requiredFiles('User Manual'),
    finalTcpFiles: requiredFiles('Final TCP'),
    finalSampleDataFiles: requiredFiles('Final Sample Data'),
});
export type CloseInput = z.infer<typeof closeSchema>;
