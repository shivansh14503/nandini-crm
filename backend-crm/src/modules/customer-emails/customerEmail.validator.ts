import { z } from 'zod';
import { optionalText, requiredLongText, requiredText } from '../../validators/common.js';
import {
    CUSTOMER_EMAIL_MODULES,
    EMAIL_SUBJECT_MAX,
    MAX_ATTACHMENTS,
    MAX_RECIPIENTS,
    TEMPLATE_FOLDER_MAX,
    TEMPLATE_MODULES,
    TEMPLATE_NAME_MAX,
} from './customerEmail.constants.js';

/** Customer emails (COM-01): template saves and the compose dialog's send. */

const subject = requiredText('Subject', EMAIL_SUBJECT_MAX);

/** POST / PUT /api/email-templates: one template. `shared` needs the Channels admin area (checked by the service). */
export const emailTemplateBodySchema = z.strictObject({
    name: requiredText('Name', TEMPLATE_NAME_MAX),
    module: z.enum(TEMPLATE_MODULES, { error: 'Pick what the template is for.' }),
    folder: optionalText('Folder', TEMPLATE_FOLDER_MAX),
    subject,
    body: requiredLongText('Body'),
    shared: z.boolean({ error: 'Shared must be on or off.' }).optional().default(false),
});
export type EmailTemplateBody = z.infer<typeof emailTemplateBodySchema>;

export const emailTemplateListQuerySchema = z.object({
    /** Only templates for this module (and `general`); left out = all. */
    module: z.enum(TEMPLATE_MODULES).optional(),
});

export const idParamSchema = z.object({ id: z.string().trim().min(1).max(50) });

export const mergeFieldsParamSchema = z.object({ module: z.enum(TEMPLATE_MODULES, { error: 'Unknown module.' }) });

export const recordParamSchema = z.object({
    module: z.enum(CUSTOMER_EMAIL_MODULES, { error: 'Emails can be sent from leads, opportunities, quotations, contacts, tickets and referrals.' }),
    recordId: z.string().trim().min(1).max(50),
});

/** POST …/draft: the template to start from, if any. */
export const draftBodySchema = z.strictObject({ templateId: z.string().trim().min(1).max(50).nullish() });

const address = z.string({ error: 'Each address must be text.' }).trim().toLowerCase().max(254, { message: 'An email address cannot exceed 254 characters.' }).pipe(z.email({ message: 'Invalid email address.' }));

/** A file from the sender's computer, base64 encoded (a data: URI prefix is accepted). */
const fileSchema = z.strictObject({
    fileName: requiredText('File name', 255),
    contentType: z.string().trim().max(150).optional(),
    data: z.string({ error: 'The file content is missing.' }).min(1, { message: 'The file is empty.' }),
});

/** POST …/send: the email as the sender left it (merge fields already filled in by the draft). */
export const sendBodySchema = z
    .strictObject({
        to: z.array(address, { error: 'Add at least one recipient.' }).min(1, { message: 'Add at least one recipient.' }),
        cc: z.array(address).optional().default([]),
        subject,
        body: requiredLongText('Message'),
        templateId: z.string().trim().min(1).max(50).nullish(),
        /** Quotations: attach the quotation PDF (its issuing company's template). */
        attachPdf: z.boolean().optional().default(false),
        files: z.array(fileSchema).max(MAX_ATTACHMENTS, { message: `Attach at most ${MAX_ATTACHMENTS} files.` }).optional().default([]),
    })
    .superRefine((value, ctx) => {
        const all = new Set([...value.to, ...value.cc]);
        if (all.size > MAX_RECIPIENTS) ctx.addIssue({ code: 'custom', path: ['to'], message: `Send to at most ${MAX_RECIPIENTS} addresses (To and Cc together).` });
        if (value.files.length + (value.attachPdf ? 1 : 0) > MAX_ATTACHMENTS) ctx.addIssue({ code: 'custom', path: ['files'], message: `Attach at most ${MAX_ATTACHMENTS} files.` });
    });
export type SendBody = z.infer<typeof sendBodySchema>;

