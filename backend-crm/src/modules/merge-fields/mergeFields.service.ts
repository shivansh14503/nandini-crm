import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { businessNow } from '../../validators/notInPast.js';
import { companyService } from '../company-settings/company.service.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { APP_NAME } from '../email/email.templates.js';
import { CRM_MODULES, type CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { VIRTUAL_FORM_FIELDS } from '../form-configs/virtualForms.js';
import { lookupService } from '../lookups/lookup.service.js';
import { crmUrl } from '../notifications/morningSummary.links.js';
import {
    buildMergeCatalog,
    MERGE_MODULES,
    MERGE_RELATIONS,
    renderMergeText,
    sampleMergeData,
    USER_MERGE_FIELDS,
    type MergeCatalog,
    type MergeContext,
    type MergeRenderResult,
} from './core/mergeFields.js';
import { mergeFieldsModuleParamSchema, mergePreviewSchema } from './mergeFields.validator.js';

/**
 * Merge fields on the server (admin plan F-04, docs/system-design.md §3.10): the catalog of a module (from the Form
 * Builder), the merge data of one record (the record, its related records, the assigned user, the sender, the
 * company, today) and `render`, the call every channel makes to fill a text in. Records are read through their
 * module's `getById` with the sender's access, so a text never shows a record the sender can't open.
 */

type RecordLoader = (id: string, user: AuthUser) => Promise<unknown>;

/** Modules whose texts can name their record: every CRM module, and sub-opportunities (workflow texts, CRM-640). */
export type MergeModuleKey = CrmModuleKey | 'sub-opportunities';

/** Each module's record as its drawer shows it (lazy imports: those services import half the app). */
const RECORD_LOADERS: Readonly<Record<MergeModuleKey, RecordLoader>> = {
    leads: async (id, user) => (await import('../leads/lead.service.js')).leadService.getById(id, user),
    opportunities: async (id, user) => (await import('../opportunities/opportunity.service.js')).opportunityService.getById(id, user),
    quotations: async (id, user) => (await import('../quotations/quotation.service.js')).quotationService.getById(id, user),
    organizations: async (id, user) => (await import('../organizations/organization.service.js')).organizationService.getById(id, user),
    contacts: async (id, user) => (await import('../contacts/contact.service.js')).contactService.getById(id, user),
    products: async (id, user) => (await import('../products/product.service.js')).productService.getById(id, user),
    tickets: async (id, user) => (await import('../tickets/ticket.service.js')).ticketService.getById(id, user),
    contracts: async (id, user) => (await import('../contracts/contract.service.js')).contractService.getById(id, user),
    'development-projects': async (id, user) => (await import('../development-projects/devProject.service.js')).devProjectService.getById(id, user),
    activities: async (id, user) => (await import('../activities/activity.service.js')).activityService.getById(id, user),
    referrals: async (id, user) => (await import('../referrals/referral.service.js')).referralService.getById(id, user),
    // With its parent's organization and contact ids, which its related groups are read by.
    'sub-opportunities': async (id, user) => (await import('../sub-opportunities/subOpportunity.service.js')).subOpportunityService.getForRules(id, user),
};

/** A record as its drawer shows it, read with `user`'s access (the module's own 404 / 403). */
export const loadRecord = (module: MergeModuleKey, id: string, user: AuthUser): Promise<unknown> => RECORD_LOADERS[module](id, user);

const isMergeModule = (value: string): value is MergeModuleKey => value === 'sub-opportunities' || (CRM_MODULES as readonly string[]).includes(value);

const asObject = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/**
 * A record's merge values: its fields, its custom fields at the top level (`{{lead.po_number}}`), `code` (the
 * record No.) and `link` (its page in the CRM). Pure.
 */
export function recordMergeValues(module: MergeModuleKey, record: unknown, appUrl: string): Record<string, unknown> {
    const dto = asObject(record);
    const { customFields, ...fields } = dto;
    const codeField = MERGE_MODULES[module]?.codeField;
    const id = typeof dto.id === 'string' ? dto.id : '';
    return {
        ...asObject(customFields),
        ...fields,
        ...(codeField ? { code: dto[codeField] ?? '' } : {}),
        link: id ? crmUrl(appUrl, `/${module}/${encodeURIComponent(id)}`) : '',
    };
}

/** A Users row as the `owner` / `sender` groups show it. Pure. */
export function userMergeValues(row: {
    fullName: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    officePhone: string | null;
    jobTitle: string | null;
    department: string | null;
    username: string;
} | null): Record<string, string> {
    if (!row) return Object.fromEntries(USER_MERGE_FIELDS.map((f) => [f.key, '']));
    const fullName = row.fullName || row.username;
    return {
        fullName,
        firstName: row.firstName || fullName.split(/\s+/)[0] || '',
        lastName: row.lastName ?? '',
        email: row.email ?? '',
        phone: row.phone ?? '',
        officePhone: row.officePhone ?? '',
        jobTitle: row.jobTitle ?? '',
        department: row.department ?? '',
    };
}

const USER_SELECT = { username: true, fullName: true, firstName: true, lastName: true, email: true, phone: true, officePhone: true, jobTitle: true, department: true } as const;

async function loadRelated(module: CrmModuleKey, id: unknown, user: AuthUser): Promise<unknown> {
    if (typeof id !== 'string' || !id) return null;
    try {
        return await RECORD_LOADERS[module](id, user);
    } catch (err) {
        // Deleted since, or not visible to the sender: its fields stay empty.
        logger.debug({ module, id, err: (err as Error).message }, 'Merge fields: related record not loaded');
        return null;
    }
}

export const mergeFieldsService = {
    /** The merge fields a module's texts can use, from the current Form Builder configuration. */
    async catalog(module: MergeModuleKey | null): Promise<MergeCatalog> {
        const configs = await formConfigService.getAllConfigs(true);
        return buildMergeCatalog({
            module: module ?? '',
            fieldsByModule: { ...configs.fieldsByModule, ...VIRTUAL_FORM_FIELDS },
            dropdowns: configs.categories.map((c) => ({ key: c.key, options: c.options })),
        });
    },

    /** Company Formats, the business timezone and usernames → names. */
    async context(): Promise<MergeContext> {
        const [formats, users] = await Promise.all([companyFormatsService.load(), lookupService.directory({ includeInactive: 'true' }).catch(() => [])]);
        const names = new Map(users.map((u) => [u.username, u.name]));
        return { formats, timeZone: ENV.BUSINESS_TIMEZONE, userName: (username) => names.get(username) };
    },

    /**
     * The merge data of a record (or only the sender, company and system groups without one). Throws the record's
     * own 404 / 403 when the sender can't open it; related records the sender can't open stay empty.
     */
    async dataFor(module: MergeModuleKey | null, recordId: string | null, sender: AuthUser, preloaded?: Record<string, unknown>): Promise<Record<string, unknown>> {
        const companies = await companyService.list().catch(() => []);
        const principal = companies.find((c) => c.kind === 'principal');
        const data: Record<string, unknown> = {
            company: principal
                ? {
                      name: principal.companyName,
                      phone: principal.phone,
                      email: principal.email,
                      website: principal.website,
                      address: principal.address,
                      city: principal.city,
                      state: principal.state,
                      postalCode: principal.postalCode,
                      gstNumber: principal.gstNumber,
                      pan: principal.pan,
                  }
                : {},
            system: { today: businessNow().slice(0, 10), now: new Date().toISOString(), appName: APP_NAME },
        };
        let ownerName: string | null = null;
        if (module && recordId) {
            // `preloaded`: a record the module can no longer load (a workflow on a deleted record, CRM-630).
            const record = preloaded ?? (await RECORD_LOADERS[module](recordId, sender));
            const values = recordMergeValues(module, record, ENV.MAIL.APP_PUBLIC_URL);
            data[MERGE_MODULES[module].key] = values;
            ownerName = typeof values.assignedTo === 'string' ? values.assignedTo : null;
            const relations = MERGE_RELATIONS[module] ?? [];
            const related = await Promise.all(relations.map((rel) => loadRelated(rel.module as CrmModuleKey, values[rel.idField], sender)));
            relations.forEach((rel, i) => {
                data[rel.key] = related[i] ? recordMergeValues(rel.module as CrmModuleKey, related[i], ENV.MAIL.APP_PUBLIC_URL) : {};
            });
        }
        const usernames = [sender.username, ...(ownerName ? [ownerName] : [])];
        const rows = await prisma.user.findMany({ where: { username: { in: usernames } }, select: USER_SELECT });
        const byName = new Map(rows.map((r) => [r.username, r]));
        data.sender = userMergeValues(byName.get(sender.username) ?? null);
        if (module && recordId) data.owner = userMergeValues(ownerName ? (byName.get(ownerName) ?? null) : null);
        return data;
    },

    /** Fills a text for one record (or none), as `sender`. The one call email, WhatsApp, SMS and workflows make. */
    async render(text: string, options: { module: MergeModuleKey | null; recordId: string | null; sender: AuthUser }): Promise<MergeRenderResult> {
        const [catalog, data, ctx] = await Promise.all([
            mergeFieldsService.catalog(options.module),
            mergeFieldsService.dataFor(options.module, options.recordId, options.sender),
            mergeFieldsService.context(),
        ]);
        return renderMergeText(text, data, catalog, ctx);
    },

    /** GET /api/admin/merge-fields/:module (`general` = no record). */
    async getCatalog(params: unknown): Promise<MergeCatalog> {
        return mergeFieldsService.catalog(moduleOf(params));
    },

    /** POST /api/admin/merge-fields/:module/preview { text, recordId? }: sample values without a record. */
    async preview(params: unknown, body: unknown, user: AuthUser): Promise<MergeRenderResult> {
        const module = moduleOf(params);
        const { text, recordId } = mergePreviewSchema.parse(body);
        if (recordId && !module) throw new HttpError('Pick a module to preview with a record.', 400);
        if (recordId) return mergeFieldsService.render(text, { module, recordId, sender: user });
        const [catalog, ctx] = await Promise.all([mergeFieldsService.catalog(module), mergeFieldsService.context()]);
        return renderMergeText(text, sampleMergeData(catalog, businessNow().slice(0, 10)), catalog, ctx);
    },
};

function moduleOf(params: unknown): MergeModuleKey | null {
    const { module } = mergeFieldsModuleParamSchema.parse(params);
    if (module === 'general') return null;
    if (!isMergeModule(module)) throw HttpError.notFound(`There is no module "${module}".`);
    return module;
}
