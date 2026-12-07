import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { WebForm, WebFormSubmission } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { publicSlug, slugPart } from '../../utils/publicSlug.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { channelRecordLabels } from '../leads/lead.channel.js';
import { runInTransaction } from '../shared/transactions.js';
import { fieldCatalog, parseFieldSpecs, type WebFormFieldSpec } from './webForm.fields.js';
import { DEFAULT_SUCCESS_MESSAGE } from './webForm.public.js';
import { retrySubmission } from './webForm.submit.js';
import { webFormBodySchema, type SubmissionListQuery, type WebFormBody } from './webForm.validator.js';

/** Admin › Web Forms (SAL-05, Jira CRM-287): the forms, the fields they can ask, and the submissions log. */

/** A field a form can ask, for the editor. */
export interface WebFormFieldOptionDto {
    key: string;
    label: string;
    type: string;
    custom: boolean;
}

export interface WebFormEditorMetaDto {
    fields: WebFormFieldOptionDto[];
    /** Shown to visitors when a form has no thank-you text of its own. */
    defaultSuccessMessage: string;
}

export interface WebFormDto {
    id: string;
    slug: string;
    name: string;
    title: string;
    intro: string | null;
    fields: WebFormFieldSpec[];
    submitLabel: string;
    successMessage: string | null;
    leadSource: string;
    owner: string | null;
    consentText: string | null;
    sendThankYou: boolean;
    isActive: boolean;
    createdBy: string;
    updatedBy: string | null;
    createdAt: string;
    updatedAt: string;
    /** Submissions in the last 30 days, and the latest one. */
    recentSubmissions: number;
    lastSubmittedAt: string | null;
}

export interface WebFormSubmissionDto {
    id: string;
    formId: string | null;
    formName: string;
    submittedAt: string;
    outcome: string;
    recordModule: string | null;
    recordId: string | null;
    /** The record's code and name, when it still exists. */
    recordLabel: string | null;
    error: string | null;
    attempts: number;
    name: string;
    email: string | null;
    phone: string | null;
    /** The answers, by field key. */
    values: Record<string, unknown>;
    utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null };
    pageUrl: string | null;
    referrer: string | null;
    consentText: string | null;
    thankYouSent: boolean;
}

export interface SubmissionPageDto {
    items: WebFormSubmissionDto[];
    total: number;
    page: number;
    pageSize: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_DAYS = 30;
/** Submissions are kept this long (nightly purge). */
export const SUBMISSION_KEEP_DAYS = 400;

const formNotFound = () => HttpError.notFound('Web form not found');

function toDto(row: WebForm, stats?: { count: number; last: Date | null }): WebFormDto {
    return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        title: row.title,
        intro: row.intro,
        fields: parseFieldSpecs(row.fieldsJson),
        submitLabel: row.submitLabel,
        successMessage: row.successMessage,
        leadSource: row.leadSource,
        owner: row.owner,
        consentText: row.consentText,
        sendThankYou: row.sendThankYou,
        isActive: row.isActive,
        createdBy: row.createdBy,
        updatedBy: row.updatedBy,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        recentSubmissions: stats?.count ?? 0,
        lastSubmittedAt: stats?.last?.toISOString() ?? null,
    };
}

/** What the audit log shows of a form. */
const auditView = (row: WebForm) => ({
    name: row.name,
    title: row.title,
    intro: row.intro,
    fields: parseFieldSpecs(row.fieldsJson),
    submitLabel: row.submitLabel,
    successMessage: row.successMessage,
    leadSource: row.leadSource,
    owner: row.owner,
    consentText: row.consentText,
    sendThankYou: row.sendThankYou,
    isActive: row.isActive,
    slug: row.slug,
});

async function withStats(rows: WebForm[]): Promise<WebFormDto[]> {
    if (!rows.length) return [];
    const since = new Date(Date.now() - RECENT_DAYS * DAY_MS);
    const ids = rows.map((r) => r.id);
    const [recent, latest] = await Promise.all([
        prisma.webFormSubmission.groupBy({ by: ['formId'], where: { formId: { in: ids }, submittedAt: { gte: since } }, _count: { _all: true } }),
        prisma.webFormSubmission.groupBy({ by: ['formId'], where: { formId: { in: ids } }, _max: { submittedAt: true } }),
    ]);
    const counts = new Map(recent.map((r) => [r.formId, r._count._all]));
    const lasts = new Map(latest.map((r) => [r.formId, r._max.submittedAt]));
    return rows.map((r) => toDto(r, { count: counts.get(r.id) ?? 0, last: lasts.get(r.id) ?? null }));
}

/** The fields exist, the Lead Source is an active option and the owner an active person. Returns the cleaned input. */
async function checkInput(input: WebFormBody): Promise<WebFormBody> {
    const configs = await formConfigService.getAllConfigs(true);
    const catalog = fieldCatalog(configs);
    const unknown = input.fields.find((f) => !catalog.has(f.key));
    if (unknown) throw HttpError.badRequest('A field on this form is no longer available. Remove it and save again.', [{ path: ['fields'], message: `Unknown field: ${unknown.key}` }]);
    const sources = configs.categories.find((c) => c.key === 'shared_lead_source');
    if (!sources?.options.some((o) => o.isActive && o.value === input.leadSource)) {
        throw HttpError.badRequest('Select an active Lead Source.', [{ path: ['leadSource'], message: 'Select an active Lead Source.' }]);
    }
    const owner = await prisma.user.findFirst({ where: { username: input.owner, isActive: true, isGroupUser: false }, select: { username: true } });
    if (!owner) throw HttpError.badRequest('Select an active user.', [{ path: ['owner'], message: 'Select an active user.' }]);
    return { ...input, owner: owner.username };
}

const columnsOf = (input: WebFormBody) => ({
    name: input.name,
    title: input.title,
    intro: input.intro ?? null,
    fieldsJson: JSON.stringify(input.fields),
    submitLabel: input.submitLabel,
    successMessage: input.successMessage ?? null,
    leadSource: input.leadSource,
    owner: input.owner,
    consentText: input.consentText ?? null,
    sendThankYou: input.sendThankYou,
    isActive: input.isActive,
});

async function freeSlug(tx: TransactionClient, name: string): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const slug = publicSlug(slugPart(name, 40));
        if (!(await tx.webForm.findUnique({ where: { slug }, select: { id: true } }))) return slug;
    }
    throw new HttpError('Could not make an address for the form. Please try again.', 503, { code: 'SERVER_BUSY' });
}

function submissionDto(row: WebFormSubmission, labels: ReadonlyMap<string, string>): WebFormSubmissionDto {
    let values: Record<string, unknown> = {};
    try {
        values = JSON.parse(row.valuesJson) as Record<string, unknown>;
    } catch {
        // Kept as empty.
    }
    return {
        id: row.id,
        formId: row.formId,
        formName: row.formName,
        submittedAt: row.submittedAt.toISOString(),
        outcome: row.outcome,
        recordModule: row.recordModule,
        recordId: row.recordId,
        recordLabel: labels.get(`${row.recordModule}:${row.recordId}`) ?? null,
        error: row.error,
        attempts: row.attempts,
        name: row.name,
        email: row.email,
        phone: row.phone,
        values,
        utm: { source: row.utmSource, medium: row.utmMedium, campaign: row.utmCampaign, term: row.utmTerm, content: row.utmContent },
        pageUrl: row.pageUrl,
        referrer: row.referrer,
        consentText: row.consentText,
        thankYouSent: row.thankYouSent,
    };
}

export const webFormService = {
    /** What the editor offers: every field a form can ask now (lead form order, Message last), and the default thanks. */
    async editorMeta(): Promise<WebFormEditorMetaDto> {
        const catalog = fieldCatalog(await formConfigService.getAllConfigs(true));
        return {
            fields: [...catalog.values()].map((f) => ({ key: f.key, label: f.label, type: f.type, custom: f.custom })),
            defaultSuccessMessage: DEFAULT_SUCCESS_MESSAGE,
        };
    },

    async list(): Promise<WebFormDto[]> {
        return withStats(await prisma.webForm.findMany({ orderBy: { name: 'asc' } }));
    },

    async create(body: unknown, user: AuthUser): Promise<WebFormDto> {
        const input = await checkInput(webFormBodySchema.parse(body ?? {}));
        const row = await runInTransaction(async (tx) => {
            const created = await tx.webForm.create({ data: { ...columnsOf(input), slug: await freeSlug(tx, input.name), createdBy: user.username } });
            await auditService.record(tx, { entityType: 'WebForm', entityId: created.id, action: 'CREATE', changedBy: user.username, changes: auditView(created) });
            return created;
        });
        return toDto(row);
    },

    async update(id: string, body: unknown, user: AuthUser): Promise<WebFormDto> {
        const input = await checkInput(webFormBodySchema.parse(body ?? {}));
        const row = await runInTransaction(async (tx) => {
            const current = await tx.webForm.findUnique({ where: { id } });
            if (!current) throw formNotFound();
            const updated = await tx.webForm.update({ where: { id }, data: { ...columnsOf(input), updatedBy: user.username } });
            const changes = diffRecords(auditView(current), auditView(updated));
            if (Object.keys(changes).length) await auditService.record(tx, { entityType: 'WebForm', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            return updated;
        });
        return (await withStats([row]))[0];
    },

    /** Deletes the form: its page stops answering at once; its submissions stay in the log under its name. */
    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            const current = await tx.webForm.findUnique({ where: { id } });
            if (!current) throw formNotFound();
            await tx.webForm.delete({ where: { id } });
            await auditService.record(tx, { entityType: 'WebForm', entityId: id, action: 'DELETE', changedBy: user.username, changes: auditView(current) });
        });
    },

    async submissions(query: SubmissionListQuery): Promise<SubmissionPageDto> {
        const where = { ...(query.formId ? { formId: query.formId } : {}), ...(query.outcome ? { outcome: query.outcome } : {}) };
        const [rows, total] = await Promise.all([
            prisma.webFormSubmission.findMany({ where, orderBy: { submittedAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
            prisma.webFormSubmission.count({ where }),
        ]);
        const labels = await channelRecordLabels(rows);
        return { items: rows.map((r) => submissionDto(r, labels)), total, page: query.page, pageSize: query.pageSize };
    },

    /** Adds a failed submission again, with its form as it is now. */
    async retry(id: string, user: AuthUser): Promise<WebFormSubmissionDto> {
        const submission = await prisma.webFormSubmission.findUnique({ where: { id } });
        if (!submission) throw HttpError.notFound('Submission not found');
        if (submission.outcome !== 'failed') throw HttpError.conflict('Only a submission that could not be added can be retried.');
        if (!submission.formId) throw HttpError.conflict('Its form was deleted, so it can’t be added again.');
        const form = await prisma.webForm.findUnique({ where: { id: submission.formId } });
        if (!form) throw HttpError.conflict('Its form was deleted, so it can’t be added again.');
        await retrySubmission(submission, form);
        await runInTransaction((tx) =>
            auditService.record(tx, { entityType: 'WebForm', entityId: form.id, action: 'UPDATE', changedBy: user.username, changes: { retrySubmission: submission.id } }),
        );
        const row = await prisma.webFormSubmission.findUniqueOrThrow({ where: { id } });
        return submissionDto(row, await channelRecordLabels([row]));
    },
};

/** Nightly: submissions past SUBMISSION_KEEP_DAYS. */
export async function purgeWebFormSubmissions(now: Date = new Date()): Promise<number> {
    const { count } = await prisma.webFormSubmission.deleteMany({ where: { submittedAt: { lt: new Date(now.getTime() - SUBMISSION_KEEP_DAYS * DAY_MS) } } });
    return count;
}
