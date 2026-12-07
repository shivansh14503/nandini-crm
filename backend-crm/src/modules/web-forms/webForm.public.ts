import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import type { WebForm } from '../../generated/prisma/client.js';
import { chargePublicLimit, type PublicLimit } from '../../middlewares/publicRateLimit.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { HttpError } from '../../utils/httpError.js';
import type { FieldOption } from './webForm.fields.js';
import { checkAnswers, throwAnswerIssues } from './webForm.intake.js';
import { addSubmission, liveFields } from './webForm.submit.js';
import { MAX_TOKEN_AGE_MS, MIN_FILL_MS, signLoad, verifyLoad } from './webForm.token.js';
import { submitBodySchema } from './webForm.validator.js';

/**
 * The public side of web forms (SAL-05, /api/public/web-forms): the form a page shows, and a submission. No sign-in.
 * Spam is turned away without telling the sender: a filled honeypot or a submission sooner than a person could fill
 * the form gets the usual thank-you and nothing is stored.
 */

export const WEB_FORM_RATE_LIMITS = {
    viewPerIp: { max: 60, windowSeconds: 60 },
    submitPerIp: { max: 10, windowSeconds: 3600 },
    submitPerForm: { max: 300, windowSeconds: 3600 },
} as const satisfies Record<string, PublicLimit>;

export const WEB_FORM_ERROR_CODES = { expired: 'FORM_EXPIRED' } as const;
export const WEB_FORM_AUDIT_ROUTE = '/api/public/web-forms/:slug/submit';
export const DEFAULT_SUCCESS_MESSAGE = 'Thank you! We have your details and will get in touch with you shortly.';
const NOT_FOUND_MESSAGE = 'This form doesn’t exist or is no longer available.';

export interface PublicWebFormFieldDto {
    key: string;
    label: string;
    type: string;
    required: boolean;
    placeholder: string | null;
    hint: string | null;
    options: FieldOption[] | null;
}

export interface PublicWebFormDto {
    slug: string;
    title: string;
    intro: string | null;
    submitLabel: string;
    consentText: string | null;
    fields: PublicWebFormFieldDto[];
    /** Sent back with the submission. */
    token: string;
}

export interface SubmitResultDto {
    message: string;
}

export interface RequestMeta {
    requestId?: string;
    ipAddress?: string | null;
    userAgent?: string;
}

export const webFormDeps = {
    now: () => new Date(),
    chargeForm: (formId: string) => chargePublicLimit(`ratelimit:web-form-submit:form:${formId}`, WEB_FORM_RATE_LIMITS.submitPerForm),
};

async function liveForm(slug: string): Promise<WebForm> {
    const form = await prisma.webForm.findUnique({ where: { slug } });
    if (!form || !form.isActive) throw HttpError.notFound(NOT_FOUND_MESSAGE);
    return form;
}

const expired = () =>
    new HttpError('This form was open for too long. Please reload the page and send it again.', StatusCodes.BAD_REQUEST, { code: WEB_FORM_ERROR_CODES.expired });

export const webFormPublicService = {
    async view(slug: string): Promise<PublicWebFormDto> {
        const form = await liveForm(slug);
        const fields = await liveFields(form);
        return {
            slug: form.slug,
            title: form.title,
            intro: form.intro,
            submitLabel: form.submitLabel,
            consentText: form.consentText,
            fields: fields.map((f) => ({ key: f.key, label: f.label, type: f.type, required: f.required, placeholder: f.placeholder, hint: f.hint, options: f.options })),
            token: signLoad(form.id, webFormDeps.now()),
        };
    },

    async submit(slug: string, rawBody: unknown, meta: RequestMeta = {}): Promise<SubmitResultDto> {
        const body = submitBodySchema.parse(rawBody ?? {});
        const form = await liveForm(slug);
        const thanks: SubmitResultDto = { message: form.successMessage || DEFAULT_SUCCESS_MESSAGE };
        const now = webFormDeps.now();
        if (body.website?.trim()) {
            logger.info({ formId: form.id }, 'Web form: honeypot filled; not stored');
            return thanks;
        }
        const load = verifyLoad(form.id, body.token, now);
        if (!load.ok || load.ageMs > MAX_TOKEN_AGE_MS) throw expired();
        if (load.ageMs < MIN_FILL_MS) {
            logger.info({ formId: form.id }, 'Web form: sent too soon after loading; not stored');
            return thanks;
        }
        // Counted per form only now: a real attempt (junk only uses up its own IP's quota).
        await webFormDeps.chargeForm(form.id);

        const fields = await liveFields(form);
        const answers = checkAnswers(fields, body.values);
        // Only the answers to the form's fields are kept (the log and Retry).
        const values = Object.fromEntries(fields.filter((f) => Object.hasOwn(body.values, f.key)).map((f) => [f.key, body.values[f.key]]));
        if (form.consentText && body.consent !== true) throwAnswerIssues([{ path: ['consent'], message: 'Please tick the box to agree.' }]);

        await runWithAuditOrigin(
            { source: 'API', requestId: meta.requestId, route: WEB_FORM_AUDIT_ROUTE, httpMethod: 'POST', ipAddress: meta.ipAddress ?? undefined, userAgent: meta.userAgent },
            () =>
                addSubmission(
                    form,
                    answers,
                    values,
                    {
                        pageUrl: body.pageUrl ?? null,
                        referrer: body.referrer ?? null,
                        utm: body.utm,
                        consented: body.consent === true,
                        ipAddress: meta.ipAddress ?? null,
                        userAgent: meta.userAgent ?? null,
                    },
                    now,
                ),
        );
        return thanks;
    },
};
