import { z } from 'zod';
import { optionalLongText, requiredText } from '../../validators/common.js';
import { fieldSpecsSchema } from './webForm.fields.js';

/** A form as the editor saves it (create, and the whole form on update). */
export const webFormBodySchema = z.object({
    name: requiredText('Name', 120),
    title: requiredText('Heading', 150),
    intro: optionalLongText(),
    fields: fieldSpecsSchema,
    submitLabel: requiredText('Button label', 40),
    successMessage: optionalLongText(),
    leadSource: requiredText('Lead Source', 100),
    owner: requiredText('Leads go to', 50),
    consentText: optionalLongText(),
    sendThankYou: z.boolean().default(false),
    isActive: z.boolean().default(true),
});
export type WebFormBody = z.infer<typeof webFormBodySchema>;

export const idParamSchema = z.object({ id: z.string().trim().min(1).max(36) });

export const SUBMISSION_OUTCOMES = ['created', 'linked', 'skipped', 'failed'] as const;

export const submissionListQuerySchema = z.object({
    formId: z.string().trim().max(36).optional(),
    outcome: z.enum(SUBMISSION_OUTCOMES).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type SubmissionListQuery = z.infer<typeof submissionListQuerySchema>;

const shortText = (max: number) =>
    z.preprocess((value) => (typeof value === 'string' ? value.trim().slice(0, max) || undefined : undefined), z.string().optional());

/** Most answers a submission can carry (more than any form asks). */
const MAX_VALUES = 60;

/** What the public page sends. Answers are checked against the form's fields by the service. */
export const submitBodySchema = z.object({
    token: z.string().max(200),
    /** Honeypot: a field people never see; must stay empty. */
    website: z.string().max(500).optional(),
    values: z
        .record(z.string().max(130), z.unknown())
        .refine((v) => Object.keys(v).length <= MAX_VALUES, { message: 'Too many answers.' })
        .default({}),
    consent: z.boolean().optional(),
    pageUrl: shortText(500),
    referrer: shortText(500),
    utm: z
        .object({ source: shortText(150), medium: shortText(150), campaign: shortText(150), term: shortText(150), content: shortText(150) })
        .partial()
        .default({}),
});
export type SubmitBody = z.infer<typeof submitBodySchema>;
