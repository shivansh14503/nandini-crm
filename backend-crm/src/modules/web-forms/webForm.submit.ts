import { randomUUID } from 'node:crypto';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { WebForm, WebFormSubmission } from '../../generated/prisma/client.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../config/logger.js';
import { AUTO_ASSIGN } from '../auto-assignment/autoAssign.setting.js';
import { sendTemplatedMail } from '../email/email.templateStore.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { firstCallSlot, intakeChannelLead, loadChannelContext, type ChannelOutcome } from '../leads/lead.channel.js';
import type { LeadInput } from '../leads/lead.validator.js';
import { fieldCatalog, formFields, parseFieldSpecs } from './webForm.fields.js';
import { checkAnswers, leadInputFor, submissionDescription, type CheckedAnswers, type SubmissionContext } from './webForm.intake.js';

/**
 * A submission into the CRM (SAL-05), as a channel lead (leads/lead.channel.ts): a new lead, or a note on the matching
 * record, through the duplicate rules. The submission's log row is written in the same transaction as the lead or the
 * note. When the lead can't be added (the owner left, a rule refuses it), the submission is kept as failed for Retry on
 * the log; the visitor is thanked either way.
 */

export interface VisitorMeta {
    pageUrl: string | null;
    referrer: string | null;
    utm: { source?: string; medium?: string; campaign?: string; term?: string; content?: string };
    consented: boolean;
    ipAddress: string | null;
    userAgent: string | null;
}

/** The form's fields that can still be asked (from the lead form configuration). */
export async function liveFields(form: Pick<WebForm, 'fieldsJson'>) {
    const catalog = fieldCatalog(await formConfigService.getAllConfigs(true));
    return formFields(parseFieldSpecs(form.fieldsJson), catalog);
}

type Origin = Pick<WebFormSubmission, 'pageUrl' | 'referrer' | 'consentText' | 'utmSource' | 'utmMedium' | 'utmCampaign' | 'utmTerm' | 'utmContent'>;

const contextOf = (form: WebForm, submittedAt: Date, s: Origin): SubmissionContext => ({
    formName: form.name,
    formTitle: form.title,
    submittedAt,
    pageUrl: s.pageUrl,
    referrer: s.referrer,
    utm: { source: s.utmSource, medium: s.utmMedium, campaign: s.utmCampaign, term: s.utmTerm, content: s.utmContent },
    consentText: s.consentText,
});

type Outcome = Pick<WebFormSubmission, 'outcome' | 'recordModule' | 'recordId' | 'error'>;

const outcomeOf = (o: ChannelOutcome): Outcome => ({ outcome: o.outcome, recordModule: o.recordModule, recordId: o.recordId, error: o.reason });

/**
 * Adds the answers as a lead (or a note): `persist` writes the submission's row with the outcome, in the lead's
 * transaction (a skip or a failure outside it). Returns the outcome.
 */
async function addToCrm(form: WebForm, answers: CheckedAnswers, ctx: SubmissionContext, persist: (db: TransactionClient | typeof prisma, outcome: Outcome) => Promise<void>): Promise<Outcome> {
    const fail = async (err: unknown): Promise<Outcome> => {
        const message = err instanceof Error ? err.message : String(err);
        logger.warn({ formId: form.id, err: message }, 'Web form: submission could not be added');
        const outcome: Outcome = { outcome: 'failed', recordModule: null, recordId: null, error: message.slice(0, 300) };
        await persist(prisma, outcome);
        return outcome;
    };
    const channel = await loadChannelContext(new Date());
    let input: LeadInput;
    try {
        input = leadInputFor(answers, {
            leadSource: form.leadSource,
            assignedTo: channel.autoAssign ? AUTO_ASSIGN : (form.owner ?? ''),
            slot: firstCallSlot(channel.calendar, channel.now),
            description: submissionDescription(answers, ctx),
            formName: form.name,
        });
    } catch (err) {
        // An answer the lead rules refuse is the visitor's to fix (400 on the field); nothing is written.
        if (err instanceof HttpError) throw err;
        return fail(err);
    }
    try {
        const result = await intakeChannelLead({
            source: 'webForm',
            input,
            channelOwner: form.owner,
            ctx: channel,
            note: { subject: `Web form "${form.name}": ${answers.name}`, remarks: input.description ?? '' },
            record: (tx, o) => persist(tx, outcomeOf(o)),
        });
        const outcome = outcomeOf(result);
        if (result.outcome === 'skipped') await persist(prisma, outcome);
        return outcome;
    } catch (err) {
        return fail(err);
    }
}

/** A new submission (answers already checked): the lead, the log row, then the thank-you email. */
export async function addSubmission(form: WebForm, answers: CheckedAnswers, values: Record<string, unknown>, meta: VisitorMeta, now: Date): Promise<Outcome> {
    const id = randomUUID();
    const row: Origin = {
        pageUrl: meta.pageUrl,
        referrer: meta.referrer,
        utmSource: meta.utm.source ?? null,
        utmMedium: meta.utm.medium ?? null,
        utmCampaign: meta.utm.campaign ?? null,
        utmTerm: meta.utm.term ?? null,
        utmContent: meta.utm.content ?? null,
        consentText: meta.consented ? form.consentText : null,
    };
    const outcome = await addToCrm(form, answers, contextOf(form, now, row), async (db, o) => {
        await db.webFormSubmission.create({
            data: {
                id,
                formId: form.id,
                formName: form.name,
                submittedAt: now,
                ...o,
                name: answers.name.slice(0, 150),
                email: answers.email?.slice(0, 254) ?? null,
                phone: answers.phone?.slice(0, 30) ?? null,
                valuesJson: JSON.stringify(values),
                ...row,
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
            },
        });
    });
    if (form.sendThankYou && answers.email) await sendThankYou(id, form, answers);
    return outcome;
}

/** Queues the thank-you email (never throws: a failed send is in the email log). */
async function sendThankYou(submissionId: string, form: WebForm, answers: CheckedAnswers): Promise<void> {
    try {
        const company = await prisma.company.findFirst({ where: { kind: 'principal' }, select: { companyName: true } });
        const result = await sendTemplatedMail('web_form_thank_you', {
            to: answers.email as string,
            vars: { firstName: answers.name.split(/\s+/)[0] ?? answers.name, fullName: answers.name, formTitle: form.title, companyName: company?.companyName ?? null },
            deliver: 'queue',
            dedupeKey: `web_form_thank_you:${submissionId}`,
        });
        if (result.status === 'queued' || result.status === 'sent') await prisma.webFormSubmission.update({ where: { id: submissionId }, data: { thankYouSent: true } });
    } catch (err) {
        logger.warn({ formId: form.id, err: (err as Error).message }, 'Web form: thank-you email not queued');
    }
}

/** Retry of a failed submission with the form as it is now (an admin on the log). */
export async function retrySubmission(submission: WebFormSubmission, form: WebForm): Promise<Outcome> {
    const values = JSON.parse(submission.valuesJson) as Record<string, unknown>;
    const answers = checkAnswers(await liveFields(form), values);
    return addToCrm(form, answers, contextOf(form, submission.submittedAt, submission), async (db, o) => {
        await db.webFormSubmission.update({ where: { id: submission.id }, data: { ...o, attempts: submission.attempts + 1 } });
    });
}
