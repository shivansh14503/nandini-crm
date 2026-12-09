import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { mergeFieldIndex, unknownMergePaths } from '../merge-fields/core/mergeFields.js';
import type { MergeCatalog } from '../merge-fields/core/mergeFields.js';
import { mergeFieldsService } from '../merge-fields/mergeFields.service.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { MAX_TEMPLATES_LISTED, type TemplateModule } from './customerEmail.constants.js';
import { emailTemplateBodySchema, emailTemplateListQuerySchema, mergeFieldsParamSchema, type EmailTemplateBody } from './customerEmail.validator.js';

/**
 * Customer email templates (COM-01, the Email Templates page, `/api/email-templates`). Everyone makes personal
 * templates (only they see and change them); shared ones are seen by everyone and changed by Channels admins. A
 * template's subject and body may use the merge fields of its module (`general`: sender, company and system only);
 * an unknown field is refused on save. Not audited (like saved reports).
 */

export interface EmailTemplateDto {
    id: string;
    name: string;
    module: TemplateModule;
    folder: string | null;
    subject: string;
    body: string;
    shared: boolean;
    owner: string;
    ownerName: string;
    /** The caller may change and delete it. */
    canEdit: boolean;
    createdAt: string;
    updatedAt: string;
}

type TemplateRow = {
    id: string;
    name: string;
    module: string;
    folder: string | null;
    subject: string;
    body: string;
    shared: boolean;
    owner: string;
    createdAt: Date;
    updatedAt: Date;
};

const sameUser = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether `user` may change a template: their own personal one, or any shared one when they hold the Channels area. Pure. */
export function canEditTemplate(user: Pick<AuthUser, 'username' | 'role'>, row: Pick<TemplateRow, 'owner' | 'shared'>): boolean {
    return row.shared ? hasAdminArea(user, 'channels') : sameUser(row.owner, user.username);
}

/** Merge fields the catalog doesn't know, as field errors (subject first). Pure. */
export function templateFieldErrors(catalog: MergeCatalog, body: Pick<EmailTemplateBody, 'subject' | 'body'>): ApiFieldError[] {
    const known = mergeFieldIndex(catalog);
    const errors: ApiFieldError[] = [];
    for (const field of ['subject', 'body'] as const) {
        const unknown = unknownMergePaths(body[field], known);
        if (unknown.length > 0) {
            errors.push({ path: [field], message: `Unknown merge field${unknown.length > 1 ? 's' : ''}: ${unknown.map((p) => `{{${p}}}`).join(', ')}. Pick fields from the list.` });
        }
    }
    return errors;
}

async function ownerNames(owners: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(owners)];
    if (unique.length === 0) return new Map();
    const users = await prisma.user.findMany({ where: { username: { in: unique } }, select: { username: true, fullName: true } });
    return new Map(users.map((u) => [u.username.toLowerCase(), u.fullName.trim() || u.username]));
}

function toDto(row: TemplateRow, user: AuthUser, names: Map<string, string>): EmailTemplateDto {
    return {
        id: row.id,
        name: row.name,
        module: row.module as TemplateModule,
        folder: row.folder,
        subject: row.subject,
        body: row.body,
        shared: row.shared,
        owner: row.owner,
        ownerName: names.get(row.owner.toLowerCase()) ?? row.owner,
        canEdit: canEditTemplate(user, row),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

/** The template if the caller may see it (own or shared); 404 otherwise, so other people's names don't leak. */
async function visibleRow(id: string, user: AuthUser): Promise<TemplateRow> {
    const row = await prisma.customerEmailTemplate.findUnique({ where: { id } });
    if (!row || (!row.shared && !sameUser(row.owner, user.username))) throw HttpError.notFound('This email template no longer exists.');
    return row;
}

async function checkFields(body: EmailTemplateBody): Promise<void> {
    const catalog = await mergeFieldsService.catalog(body.module === 'general' ? null : body.module);
    const errors = templateFieldErrors(catalog, body);
    if (errors.length > 0) throw HttpError.badRequest(errors[0].message, errors);
}

const SHARED_DENIED = 'Only admins with Channels and integrations access can share templates with everyone. Save it as a personal template.';

export const customerEmailTemplateService = {
    /** The caller's own templates and the shared ones (for one module: that module's and the general ones). */
    async list(query: unknown, user: AuthUser): Promise<EmailTemplateDto[]> {
        const { module } = emailTemplateListQuerySchema.parse(query);
        const rows = await prisma.customerEmailTemplate.findMany({
            where: {
                OR: [{ owner: user.username }, { shared: true }],
                ...(module && module !== 'general' ? { module: { in: [module, 'general'] } } : module === 'general' ? { module: 'general' } : {}),
            },
            orderBy: [{ folder: 'asc' }, { name: 'asc' }],
            take: MAX_TEMPLATES_LISTED,
        });
        const names = await ownerNames(rows.map((r) => r.owner));
        return rows.map((row) => toDto(row, user, names));
    },

    async get(id: string, user: AuthUser): Promise<EmailTemplateDto> {
        const row = await visibleRow(id, user);
        return toDto(row, user, await ownerNames([row.owner]));
    },

    async create(input: unknown, user: AuthUser): Promise<EmailTemplateDto> {
        const body = emailTemplateBodySchema.parse(input);
        if (body.shared && !hasAdminArea(user, 'channels')) throw HttpError.forbidden(SHARED_DENIED);
        await checkFields(body);
        const row = await prisma.customerEmailTemplate.create({
            data: { name: body.name, module: body.module, folder: body.folder ?? null, subject: body.subject, body: body.body, shared: body.shared, owner: user.username, updatedBy: user.username },
        });
        return toDto(row, user, await ownerNames([row.owner]));
    },

    async update(id: string, input: unknown, user: AuthUser): Promise<EmailTemplateDto> {
        const row = await visibleRow(id, user);
        if (!canEditTemplate(user, row)) throw HttpError.forbidden(row.shared ? 'Only admins with Channels and integrations access can change shared templates. Save a copy instead.' : 'Only its owner can change this template.');
        const body = emailTemplateBodySchema.parse(input);
        if (body.shared && !hasAdminArea(user, 'channels')) throw HttpError.forbidden(SHARED_DENIED);
        await checkFields(body);
        const saved = await prisma.customerEmailTemplate.update({
            where: { id },
            data: { name: body.name, module: body.module, folder: body.folder ?? null, subject: body.subject, body: body.body, shared: body.shared, updatedBy: user.username },
        });
        return toDto(saved, user, await ownerNames([saved.owner]));
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        const row = await visibleRow(id, user);
        if (!canEditTemplate(user, row)) throw HttpError.forbidden(row.shared ? 'Only admins with Channels and integrations access can delete shared templates.' : 'Only its owner can delete this template.');
        await prisma.customerEmailTemplate.deleteMany({ where: { id } });
    },

    /** The merge fields a template for `module` may use (any signed-in user: the template editor and the compose dialog). */
    async mergeFields(params: unknown) {
        const { module } = mergeFieldsParamSchema.parse(params);
        return mergeFieldsService.catalog(module === 'general' ? null : module);
    },
};
