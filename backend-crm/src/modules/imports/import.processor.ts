import { ZodError } from 'zod';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import { runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import { beginChunkRow, closeChunk, endChunkRow, finishChunk, openChunk, resetImportMemo, runInImportScope } from '../../services/importScope.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { wallClockNow } from '../../utils/mappers.js';
import { createContactRecord } from '../contacts/contact.service.js';
import { checkModulePayload, loadModuleFieldConfig, throwFieldIssues, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { NOT_REQUIRED_ON_CREATE } from '../form-configs/formConfig.defaults.js';
import { contactInputSchema } from '../contacts/contact.validator.js';
import { assertStatusTransition, createLeadRecord } from '../leads/lead.service.js';
import { loadRatingConfig, newLeadRatingColumns, type RatingConfig } from '../leads/lead.followUp.js';
import { leadInputSchema } from '../leads/lead.validator.js';
import { AUTO_ASSIGN, loadAutoAssignment } from '../auto-assignment/autoAssign.setting.js';
import { createOrganizationRecord } from '../organizations/organization.service.js';
import { organizationInputSchema } from '../organizations/organization.validator.js';
import { activityOnlyTypeIssues } from '../shared/followupTypes.js';
import { applyFollowUpPlan, createNotRequiredKeys, createOpportunityRecord, ruleDerivedValues } from '../opportunities/opportunity.service.js';
import { loadCommissionDefault } from '../opportunities/opportunity.defaults.js';
import { loadResponseRules, planOpportunityFollowUp, type ResponseRules } from '../opportunities/opportunity.followUp.js';
import { buildImportPayload, splitDateTime } from './importValues.js';
import { newMatchFileState, resolveMatches, type ImportMatchBy, type MatchedRecord } from './importMatch.js';
import { buildUpdatePatch, writeUpdate } from './updateRow.js';
import { importRunDetails, importRunStore, runProgressWriter } from './importRun.store.js';
import { BulkFallback, isRowDataError, LOCK_ERROR_CODES, type BulkWriter } from './bulkSave.js';
import { bulkCreateOrganizations } from '../organizations/organization.import.js';
import { bulkCreateContacts } from '../contacts/contact.import.js';
import { bulkCreateProducts } from '../products/product.import.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { bulkSaveAllowed } from '../duplicates/duplicateRules.setting.js';
import { isDuplicateError } from '../duplicates/duplicate.errors.js';
import type { DuplicateMatchDto } from '../duplicates/duplicate.types.js';
import { buildQuotationImportRow, loadQuotationDropdownDefaults } from './builders/quotations.js';
import { QUOTATION_SERVER_SET_FIELDS } from '../quotations/quotation.service.js';
import type { QuotationDropdownDefaults } from './builders/quotations.values.js';
import { buildContractImportRow, loadContractDropdownDefaults } from './builders/contracts.js';
import type { ContractDropdownDefaults } from './builders/contracts.values.js';
import { buildReferralImportRow } from './builders/referrals.js';
import { buildActivityImportRow } from './builders/activities.js';
import { buildSubOpportunityImportRow } from './builders/subOpportunities.js';
import { buildDocumentImportRow } from './builders/documents.js';
import { opportunityInputSchema } from '../opportunities/opportunity.validator.js';
import { afterManufacturersAdded } from '../products/product.manufacturer.js';
import { createProductRecord } from '../products/product.service.js';
import { productInputSchema } from '../products/product.validator.js';
import { loadAssignScope } from '../assignment/assignmentPolicy.js';
import { prefetchActiveUsernames, prefetchOrganizationsByName, type PrefetchedLookups } from '../shared/prefetch.js';
import { runInTransaction } from '../shared/transactions.js';
import { createTicketRecord, resolveImportNatureOfCall } from '../tickets/ticket.service.js';
import { ticketInputSchema } from '../tickets/ticket.validator.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { loadFollowUpContext, type FollowUpContext } from '../activities/activity.system.js';
import { loadActivityConfig, type ActivityCommitRow, type ActivityConfig } from '../activities/activity.service.js';
import { afterFollowUpCommit, retryOnceOnUniqueViolation } from '../activities/activity.followUp.js';

/** Entities and field keys of the frontend's import wizard (frontend-crm/src/components/common/import). */
export const IMPORT_ENTITIES = [
    'organizations',
    'contacts',
    'products',
    'leads',
    'opportunities',
    'tickets',
    'quotations',
    'contracts',
    'referrals',
    'activities',
    'sub-opportunities',
    'documents',
] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];

export interface ImportRow {
    /** Spreadsheet row number (header = 1), echoed back in failures. */
    rowNumber: number;
    /** Values keyed by the template's field keys (e.g. `organizationName`, `gstNumber`). */
    values: Record<string, string>;
}

/**
 * What the import does with a row that looks like an existing record (a duplicate rule set to Warn, DAT-01):
 * `skip` it (the default) or `create` it anyway, keeping the matches on its CREATE audit entry. A Block rule always
 * fails the row.
 */
export const IMPORT_ON_WARN = ['skip', 'create'] as const;
export type ImportOnWarn = (typeof IMPORT_ON_WARN)[number];

export interface ImportDuplicateOptions {
    onWarn: ImportOnWarn;
}

/**
 * Update mode (DAT-04 PR B): each row updates the one existing record its key matches (`importMatch.ts`). Rows that
 * match no record are skipped, or added when `addUnmatched` is on.
 */
export interface ImportMatchOptions {
    by: ImportMatchBy;
    addUnmatched: boolean;
}

export interface ImportJobData {
    importId: string;
    entity: ImportEntity;
    rows: ImportRow[];
    user: AuthUser;
    fileName?: string;
    /** Audit context of the upload request (IP, browser, screen, session), carried into the worker. */
    origin?: AuditOrigin;
    /** Missing on jobs queued before DAT-01 PR B: `skip`. */
    duplicates?: ImportDuplicateOptions;
    /** Update mode (DAT-04 PR B); absent: every row adds a record. */
    match?: ImportMatchOptions;
    /** The wizard's column mapping `{ fieldKey: header }` (DAT-04), kept on the ImportRun as a snapshot. */
    mapping?: Record<string, string>;
    /** sha256 of the file's normalised headers (`headersKeyOf`), to recall the mapping for the same headers (DAT-04 PR E). */
    headersKey?: string;
    /** The saved mapping the wizard applied (DAT-04 PR E), when the importer may use it, and its name at the time. */
    mappingId?: string;
    mappingName?: string;
}

export interface ImportRowFailure {
    rowNumber: number;
    errors: string[];
    /**
     * A row refused by a duplicate rule (Block, DAT-01): what it matched, as the importer saw it. `errors` name the
     * record for the importer; the ImportRun keeps these matches without the record instead (DAT-04, `importRunDetails`).
     */
    matches?: DuplicateMatchDto[];
}

/**
 * A row not imported: it looks like an existing record (a Warn rule, with "Skip the row"), or in update mode it
 * matches no record (`kind: 'unmatched'`, with the reason).
 */
export interface ImportRowSkip {
    rowNumber: number;
    /** What the row matched, as a 409 DUPLICATE_WARNING lists it (records the importer can't open are not named); [] when unmatched. */
    matches: DuplicateMatchDto[];
    /** Missing on results before DAT-04 PR B: `duplicate`. */
    kind?: 'duplicate' | 'unmatched';
    /** Unmatched rows: why ("No lead has this Email."). */
    reasons?: string[];
}

/** What happened to one row. */
export type ImportRowOutcome = 'created' | 'created_with_warning' | 'skipped_duplicate' | 'skipped_unmatched' | 'updated' | 'unchanged' | 'failed';

export interface ImportResult {
    importId: string;
    entity: ImportEntity;
    total: number;
    /** Rows the import got through (equals `total` unless it was cancelled). */
    processed: number;
    created: number;
    failed: ImportRowFailure[];
    /** Rows skipped as possible duplicates (Warn rules, "Skip the row"), in file order. */
    skipped: ImportRowSkip[];
    /** Of `created`, the rows created anyway despite possible duplicates ("Create it anyway"; audited). */
    warnedCreated: number;
    /** Rows that changed an existing record / matched one but changed nothing (DAT-04 update mode). */
    updated: number;
    unchanged: number;
    /** True when the owner cancelled it part-way; rows written before that stay. */
    cancelled: boolean;
    /**
     * Set on a result read back from the ImportRun (DAT-04) when `failed` / `skipped` list fewer rows than the import
     * had: the run keeps the first 500 rows only. The job status's `failedCount` / `skippedCount` are the totals.
     */
    listTruncated?: boolean;
}

/** Live progress of a running import (BullMQ job progress), read by GET /api/import/jobs/:importId. */
export interface ImportProgress {
    processed: number;
    total: number;
    created: number;
    failed: number;
    /** Rows skipped as possible duplicates. */
    skipped: number;
    /** Rows that updated / matched without changing an existing record (DAT-04 update mode). */
    updated?: number;
    unchanged?: number;
    /** 0–100: processed / total. */
    percent: number;
}

export interface ImportHooks {
    /** Called after each row (throttled) and after the last one. */
    onProgress?: (progress: ImportProgress) => Promise<void> | void;
    /** Checked before each row; true stops the import there (rows already written stay). */
    shouldCancel?: () => Promise<boolean> | boolean;
    /** False writes every row through its module's create path, even for entities with a bulk save (comparison tests). */
    bulkSave?: boolean;
}

/** Redis key the cancel endpoint sets for a running import; the worker checks it between rows. */
export const importCancelKey = (importId: string) => `import:cancel:${importId}`;

/** Progress is pushed at most this often (plus the first and last row), so a fast import doesn't flood Redis. */
const PROGRESS_MIN_INTERVAL_MS = 250;
/**
 * Values the import fills in when a row leaves the field blank (the form would make the user pick them). Mirrored by
 * IMPORT_DEFAULTS in frontend-crm/src/components/common/import/importFields.ts, which shows them on the mapping step.
 */
const LEAD_IMPORT_DEFAULTS = { leadSource: 'Other', remarks: 'Imported via bulk import', followupType: 'Call', status: 'New' } as const;

const OPPORTUNITY_IMPORT_DEFAULTS = {
    productCategory: 'TallyPrime',
    type: 'New Business',
    salesStage: 'Qualification',
    leadSource: 'Other',
    followupType: 'Call',
    remarks: 'Imported via bulk import',
} as const;
const TICKET_IMPORT_DEFAULTS = {
    ticketPriority: 'Normal',
    ticketStatus: 'New',
    source: 'Call',
    supportType: 'Free',
    supportMode: 'Phone Consultation',
} as const;
const TICKET_IMPORT_DUE_IN_MS = 24 * 60 * 60 * 1000;
/** A Due Date given without a time is due at the end of that working day. */
const TICKET_IMPORT_DUE_TIME = '18:00';
/** Imported Remarks shorter than this are replaced by the default (the form asks for at least 3 characters). */
const MIN_REMARKS_LENGTH = 3;

const businessToday = () => wallClockNow(ENV.BUSINESS_TIMEZONE).toISOString().slice(0, 10);

/** '18' → '18%' (spreadsheets often drop the percent sign). */
const normalizeTaxRate = (value: string | undefined) => (value && /^\d+$/.test(value.trim()) ? `${value.trim()}%` : value);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const orDefault = (value: unknown, fallback: string): string => text(value).trim() || fallback;
const remarksOr = (value: unknown, fallback: string): string => (text(value).trim().length >= MIN_REMARKS_LENGTH ? text(value) : fallback);

/**
 * A row's write. Entities with a bulk save (`bulkWriters`) also carry the row's validated input, so a chunk of them can
 * be written together.
 */
type RowWriter = ((tx: TransactionClient) => Promise<unknown>) & { bulkInput?: unknown };

/** A row write that can also be saved in bulk with `input`. */
const withBulkInput = (write: (tx: TransactionClient) => Promise<unknown>, input: unknown): RowWriter => Object.assign(write, { bulkInput: input });

/** What a lead / opportunity row's write returns: the follow-up activity writes to run after its commit (activity rows: the activity itself). */
interface FollowUpRows {
    followUpRows: ActivityCommitRow[];
}
const hasFollowUpRows = (value: unknown): value is FollowUpRows =>
    typeof value === 'object' && value !== null && Array.isArray((value as Partial<FollowUpRows>).followUpRows);

/** Per-import data loaded once before the row loop. */
interface ImportContext {
    /** The entity's admin form configuration: which fields the rows carry, required fields, formats, options. */
    fieldConfig: ModuleFieldConfig;
    /** Active users and the organizations the rows name, read once instead of once per row. */
    lookups: PrefetchedLookups;
    /** Lead imports: the Rating rules new leads are rated by. */
    ratingConfig?: RatingConfig;
    /** Lead / ticket imports: auto-assignment is on, so a row without Assigned To gets its owner from the rules (AUT-02). */
    autoAssign?: boolean;
    /**
     * Lead / opportunity imports: what their follow-up activities need (Calendar Phase 2 P2-4), loaded once here, never
     * inside a row's transaction.
     */
    followUp?: FollowUpContext;
    /** Opportunity imports: the Customer Response rules (Sales Stages a response is allowed at, no follow-up). */
    responseRules?: ResponseRules;
    /** Opportunity imports: the Commission a blank cell takes, the admin's default option (none: left empty, CRM-495). */
    commissionDefault?: string;
    /** Quotation imports: the admin's dropdown defaults of the quotation form (builders/quotations.ts). */
    quotationDefaults?: QuotationDropdownDefaults;
    /** Contract imports: the admin's dropdown defaults of the contract form (builders/contracts.ts). */
    contractDefaults?: ContractDropdownDefaults;
    /** Activity imports: the activity configuration (field rules, Followup Type durations) the create path reads. */
    activityConfig?: ActivityConfig;
}

/** Entities whose rows link to an organization by name. */
const LINKS_ORGANIZATION_BY_NAME: ReadonlySet<ImportEntity> = new Set(['contacts', 'opportunities', 'tickets', 'quotations', 'contracts', 'activities']);

/** The form (and caches) an entity's rows fill: its own, or the opportunity's for what is kept on an opportunity (CRM-693). */
export const importFormModule = (entity: ImportEntity) => (entity === 'sub-opportunities' || entity === 'documents' ? 'opportunities' : entity);

/**
 * Loads the per-import context in a few batch queries before the row loop. Organizations are only looked up by the
 * names the rows use; a name not found here (e.g. created meanwhile) still falls back to a live query per row.
 */
async function loadImportContext(data: ImportJobData): Promise<ImportContext> {
    const fieldConfig = await loadModuleFieldConfig(importFormModule(data.entity));
    const activeUsernames = await prefetchActiveUsernames(prisma);
    const organizationsByName = LINKS_ORGANIZATION_BY_NAME.has(data.entity)
        ? await prefetchOrganizationsByName(prisma, data.rows.map((row) => row.values.organizationName))
        : undefined;
    const ratingConfig = data.entity === 'leads' ? await loadRatingConfig(prisma) : undefined;
    const autoAssign = data.entity === 'leads' || data.entity === 'tickets' ? (await loadAutoAssignment())[data.entity].enabled : false;
    const followUp = data.entity === 'leads' || data.entity === 'opportunities' ? await loadFollowUpContext() : undefined;
    const responseRules = data.entity === 'opportunities' ? await loadResponseRules(prisma) : undefined;
    const commissionDefault = data.entity === 'opportunities' ? await loadCommissionDefault() : undefined;
    const quotationDefaults = data.entity === 'quotations' ? await loadQuotationDropdownDefaults() : undefined;
    const contractDefaults = data.entity === 'contracts' ? await loadContractDropdownDefaults() : undefined;
    const activityConfig = data.entity === 'activities' ? await loadActivityConfig() : undefined;
    // The importing person's assignment rules (SEC-07), once for every row.
    const assignScope = await loadAssignScope(data.user);
    return { fieldConfig, lookups: { activeUsernames, organizationsByName, assignScope }, ratingConfig, autoAssign, followUp, responseRules, commissionDefault, quotationDefaults, contractDefaults, activityConfig };
}

/**
 * Applies the admin form rules to a row exactly as the creation form does: every required field (custom fields
 * included) must be filled, unless the import defaults it or `notRequired` names it; formats, rules and options are
 * checked. Imports carry historical data, so custom dates before today are accepted. Returns the custom fields to store.
 */
function checkRow(
    ctx: ImportContext,
    raw: Record<string, unknown>,
    customFields: Record<string, unknown>,
    notRequired?: ReadonlySet<string>,
    notApplicableKeys?: ReadonlySet<string>,
    clearInto?: Record<string, unknown>,
): Record<string, unknown> {
    return checkModulePayload(ctx.fieldConfig, raw, customFields, { allowPastDates: true, notRequired, notApplicableKeys, clearInto });
}

/**
 * Maps a row's cells (keyed by the form's field keys, see importValues.ts) onto the entity's input, validates it
 * with the creation form's rules, and returns the write to run. Fields the record needs but the row leaves blank
 * get the documented import defaults above.
 */
const rowBuilders: Record<ImportEntity, (v: Record<string, string>, user: AuthUser, ctx: ImportContext) => RowWriter> = {
    organizations: (v, user, ctx) => {
        const { payload, customFields } = buildImportPayload(ctx.fieldConfig, v);
        const raw = {
            ...payload,
            accountStatus: orDefault(payload.accountStatus, 'Active'),
            registrationType: orDefault(payload.registrationType, payload.gstNumber ? 'Registered' : 'Unregistered'),
            assignedTo: orDefault(payload.assignedTo, user.username),
            customFields,
        };
        const input = organizationInputSchema.parse(raw);
        input.customFields = checkRow(ctx, raw, customFields, undefined, undefined, input);
        return withBulkInput((tx) => createOrganizationRecord(tx, input, user, ctx.lookups), input);
    },
    contacts: (v, user, ctx) => {
        const { payload, customFields } = buildImportPayload(ctx.fieldConfig, v);
        const raw = { ...payload, assignedTo: orDefault(payload.assignedTo, user.username), customFields };
        const input = contactInputSchema.parse(raw);
        input.customFields = checkRow(ctx, raw, customFields, undefined, undefined, input);
        return withBulkInput((tx) => createContactRecord(tx, input, user, ctx.lookups), input);
    },
    products: (v, user, ctx) => {
        const { payload, customFields } = buildImportPayload(ctx.fieldConfig, { ...v, taxRate: normalizeTaxRate(v.taxRate) ?? '' });
        const raw = { ...payload, customFields };
        const input = productInputSchema.parse(raw);
        input.customFields = checkRow(ctx, raw, customFields, undefined, undefined, input);
        return withBulkInput((tx) => createProductRecord(tx, input, user), input);
    },
    leads: (v, user, ctx) => {
        const { payload, customFields } = buildImportPayload(ctx.fieldConfig, v);
        const followUp = splitDateTime(payload.nextFollowupDate);
        const status = orDefault(payload.status, LEAD_IMPORT_DEFAULTS.status);
        assertStatusTransition(null, status);
        const raw = {
            ...payload,
            leadSource: orDefault(payload.leadSource, LEAD_IMPORT_DEFAULTS.leadSource),
            // A GST Number with a blank Registration Type is a registered business: without it the GST Number rule
            // (shown for Registered / SEZ / Composition Scheme only) would empty the value (CRM-573).
            registrationType: payload.gstNumber ? orDefault(payload.registrationType, 'Registered') : payload.registrationType,
            status,
            remarks: remarksOr(payload.remarks, LEAD_IMPORT_DEFAULTS.remarks),
            followupType: orDefault(payload.followupType, LEAD_IMPORT_DEFAULTS.followupType),
            nextFollowupDate: followUp.date ?? businessToday(),
            nextFollowupTime: followUp.time,
            assignedTo: orDefault(payload.assignedTo, ctx.autoAssign ? AUTO_ASSIGN : user.username),
            customFields,
        };
        const input = leadInputSchema.parse(raw);
        throwFieldIssues(activityOnlyTypeIssues(input.followupType));
        input.customFields = checkRow(ctx, raw, customFields, NOT_REQUIRED_ON_CREATE.leads, undefined, input);
        // Rated like any new lead: by the new-lead rule, from today to its follow-up.
        if (!ctx.ratingConfig) throw new Error('Lead import context has no Rating rules.');
        const rating = newLeadRatingColumns(ctx.ratingConfig, businessToday(), input.nextFollowupDate);
        const { closingStatuses } = ctx.ratingConfig;
        const context = ctx.followUp;
        if (!context) throw new Error('Lead import context has no follow-up context.');
        // The lead's follow-up activity is created with it (no notifications for imports).
        return async (tx): Promise<FollowUpRows> => {
            const followUpRows: ActivityCommitRow[] = [];
            await createLeadRecord(tx, input, user, rating, ctx.lookups, { context, notify: false, rows: followUpRows, closingStatuses });
            return { followUpRows };
        };
    },
    opportunities: (v, user, ctx) => {
        const { payload, customFields } = buildImportPayload(ctx.fieldConfig, v);
        const followUp = splitDateTime(payload.nextFollowupDate);
        const productCategory = Array.isArray(payload.productCategory) ? payload.productCategory : [];
        const raw = {
            ...payload,
            productCategory: productCategory.length ? productCategory : [OPPORTUNITY_IMPORT_DEFAULTS.productCategory],
            type: orDefault(payload.type, OPPORTUNITY_IMPORT_DEFAULTS.type),
            salesStage: orDefault(payload.salesStage, OPPORTUNITY_IMPORT_DEFAULTS.salesStage),
            leadSource: orDefault(payload.leadSource, OPPORTUNITY_IMPORT_DEFAULTS.leadSource),
            leadGivenBy: orDefault(payload.leadGivenBy, user.username),
            nextFollowupDate: followUp.date ?? businessToday(),
            nextFollowupTime: followUp.time,
            followupType: orDefault(payload.followupType, OPPORTUNITY_IMPORT_DEFAULTS.followupType),
            remarks: remarksOr(payload.remarks, OPPORTUNITY_IMPORT_DEFAULTS.remarks),
            commission: text(payload.commission).trim() || ctx.commissionDefault,
            assignedTo: orDefault(payload.assignedTo, user.username),
            customFields,
        };
        const input = opportunityInputSchema.parse(raw);
        throwFieldIssues(activityOnlyTypeIssues(input.followupType));
        // Sales Stage → Customer Response → follow-up, as on the form; imports may carry a follow-up already past.
        if (!ctx.responseRules) throw new Error('Opportunity import context has no Response rules.');
        const plan = planOpportunityFollowUp(input, Boolean(input.customerResponse?.trim()), ctx.responseRules, '');
        applyFollowUpPlan(input, plan);
        input.customFields = checkRow(ctx, { ...raw, ...plan, ...ruleDerivedValues(input) }, customFields, createNotRequiredKeys(plan, input.salesStage), undefined, input);
        const context = ctx.followUp;
        if (!context) throw new Error('Opportunity import context has no follow-up context.');
        return async (tx): Promise<FollowUpRows> => {
            const followUpRows: ActivityCommitRow[] = [];
            await createOpportunityRecord(tx, input, user, ctx.lookups, undefined, { context, notify: false, rows: followUpRows });
            return { followUpRows };
        };
    },
    tickets: (v, user, ctx) => {
        const { payload, customFields } = buildImportPayload(ctx.fieldConfig, v);
        const due = splitDateTime(payload.dueDate);
        const dueDate = due.date
            ? `${due.date}T${due.time ?? TICKET_IMPORT_DUE_TIME}`
            : new Date(wallClockNow(ENV.BUSINESS_TIMEZONE).getTime() + TICKET_IMPORT_DUE_IN_MS).toISOString().slice(0, 16);
        const raw = {
            ...payload,
            ticketPriority: orDefault(payload.ticketPriority, TICKET_IMPORT_DEFAULTS.ticketPriority),
            ticketStatus: orDefault(payload.ticketStatus, TICKET_IMPORT_DEFAULTS.ticketStatus),
            source: orDefault(payload.source, TICKET_IMPORT_DEFAULTS.source),
            supportType: orDefault(payload.supportType, TICKET_IMPORT_DEFAULTS.supportType),
            supportMode: orDefault(payload.supportMode, TICKET_IMPORT_DEFAULTS.supportMode),
            dueDate,
            assignedTo: orDefault(payload.assignedTo, ctx.autoAssign ? AUTO_ASSIGN : user.username),
            customFields,
        };
        const fields = ticketInputSchema.omit({ natureOfCall: true }).parse(raw);
        // Nature Of Call is resolved against the master inside the write (blank / unknown → first active entry).
        fields.customFields = checkRow(ctx, raw, customFields, new Set(['natureOfCall']), undefined, fields);
        const natureOfCallCell = text(payload.natureOfCall);
        return async (tx) => {
            const natureOfCall = await resolveImportNatureOfCall(tx, natureOfCallCell);
            return createTicketRecord(tx, { ...fields, natureOfCall }, user, ctx.lookups);
        };
    },
    // One row = one quotation for an opportunity, with one line item (or the opportunity's lines): builders/quotations.ts.
    quotations: (v, user, ctx) => {
        if (!ctx.quotationDefaults) throw new Error('Quotation import context has no dropdown defaults.');
        return buildQuotationImportRow(v, user, { fieldConfig: ctx.fieldConfig, lookups: ctx.lookups, dropdownDefaults: ctx.quotationDefaults }, (raw, customFields, clearInto) =>
            checkRow(ctx, raw, customFields, undefined, QUOTATION_SERVER_SET_FIELDS, clearInto),
        );
    },
    // One row = one contract, linked to its organization / contact / opportunity by name or number: builders/contracts.ts.
    contracts: (v, user, ctx) => {
        if (!ctx.contractDefaults) throw new Error('Contract import context has no dropdown defaults.');
        return buildContractImportRow(v, user, { fieldConfig: ctx.fieldConfig, lookups: ctx.lookups, dropdownDefaults: ctx.contractDefaults }, (raw, customFields, clearInto) =>
            checkRow(ctx, raw, customFields, undefined, undefined, clearInto),
        );
    },
    // One row = one referral (no linked records; Status / Assigned to default as on the form): builders/referrals.ts.
    referrals: (v, user, ctx) =>
        buildReferralImportRow(v, user, { fieldConfig: ctx.fieldConfig, lookups: ctx.lookups }, (raw, customFields, clearInto) => checkRow(ctx, raw, customFields, undefined, undefined, clearInto)),
    // One row = one activity, linked to its related record / organization / contact by number or name: builders/activities.ts.
    // Its write returns the activity as `followUpRows` (notify: false): reminders and calendar push run after the rows.
    activities: (v, user, ctx) => {
        if (!ctx.activityConfig) throw new Error('Activity import context has no activity configuration.');
        return buildActivityImportRow(v, user, { fieldConfig: ctx.fieldConfig, lookups: ctx.lookups, activityConfig: ctx.activityConfig });
    },
    // One row = part of (or everything left on) an opportunity's lines, In Process: builders/subOpportunities.ts.
    'sub-opportunities': (v, user, ctx) => buildSubOpportunityImportRow(v, user, ctx.fieldConfig),
    // One row = the document of an opportunity that has none, without its file: builders/documents.ts.
    documents: (v, user, ctx) => buildDocumentImportRow(v, user, ctx.fieldConfig),
};

/** Entities whose caches reach beyond the shared lookup / search / dashboard keys. */
const cacheInvalidators: Partial<Record<ImportEntity, () => Promise<void>>> = {
    // A new quotation moves an open opportunity to "Proposal/Price Quote" (createQuotationRecord).
    quotations: async () => {
        await Promise.all([cacheService.invalidateEntityCaches('quotations'), cacheService.invalidateEntityCaches('opportunities')]);
    },
    // Imported products add their new manufacturers to the Manufacturer dropdown (createProductRecord).
    products: async () => {
        await cacheService.invalidateEntityCaches('products');
        await afterManufacturersAdded(true);
    },
};

/** Entities whose chunks are written in one bulk save (bulkSave.ts), and how. */
const bulkWriters: Partial<Record<ImportEntity, (user: AuthUser, ctx: ImportContext) => BulkWriter<unknown>>> = {
    organizations: (user, ctx) => bulkCreateOrganizations(user, ctx.lookups) as BulkWriter<unknown>,
    contacts: (user, ctx) => bulkCreateContacts(user, ctx.lookups) as BulkWriter<unknown>,
    products: (user) => bulkCreateProducts(user) as BulkWriter<unknown>,
};

/** "Duplicate of CON-12 (Mobile)" for each match that refused a row; "a record you can't open" when it can't be named. */
export function duplicateReasons(matches: readonly DuplicateMatchDto[]): string[] {
    return matches
        .filter((m) => m.action === 'block' || (m.action === 'warn' && !m.acknowledged))
        .map((m) => {
            const record = !m.visible ? "a record you can't open" : m.code || (m.name ? `"${m.name}"` : 'an existing record');
            return `Duplicate of ${record} (${m.fieldLabel})`;
        });
}

/** Human-readable reasons for a failed row. */
export function describeError(err: unknown): string[] {
    if (err instanceof ZodError) return [...new Set(err.issues.map((issue) => issue.message))];
    if (err instanceof HttpError) {
        const reasons = err.errors?.length ? [err.message, ...err.errors.map((e) => e.message)] : [err.message];
        return [...new Set([...reasons, ...duplicateReasons(err.duplicates?.matches ?? [])])];
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return ['A record with these details already exists.'];
    logger.error({ err }, 'Unexpected error importing row');
    return ['Unexpected error while importing this row.'];
}

/**
 * Imports the rows in chunks: up to `CHUNK_MAX_ROWS` rows share one transaction, each behind its own savepoint, so a
 * bad row is rolled back alone and never undoes the good ones (CRM-170). Inside a chunk the import scope
 * (services/importScope.ts) saves round trips: settings are read once per import, Document Series numbers come from
 * memory after one counter update, and the chunk's audit entries are inserted together before it commits.
 * A chunk that fails as a whole (deadlock, a SQL error that dooms the transaction) is written again one row per
 * transaction, as are rows that failed inside a chunk for a reason other than the row's own data.
 * Shared by the BullMQ import worker and the synchronous fallback used when Redis is unavailable.
 * Every audit entry it writes (one CREATE per row, then the IMPORT summary) is tagged source IMPORT with the import
 * id as its request id, plus the upload request's IP / browser / screen.
 * The import's `ImportRun` (DAT-04, made by the caller: `importService.start` or the worker's `ensureRun`) is marked
 * running, gets the live counts and heartbeat at most every 2 s, and the outcome at the end; a failure to write it is
 * logged and never stops the import. A thrown error is left to the caller, which marks the run failed.
 */
export async function processImport(data: ImportJobData, hooks: ImportHooks = {}): Promise<ImportResult> {
    await quietRun(data.importId, 'start', () => importRunStore.start(data.importId));
    const writeRunProgress = runProgressWriter((progress) => quietRun(data.importId, 'progress', () => importRunStore.progress(data.importId, progress)));
    const onProgress = async (progress: ImportProgress) => {
        await hooks.onProgress?.(progress);
        await writeRunProgress(progress);
    };
    const result = await runWithAuditOrigin(
        { ...data.origin, source: 'IMPORT', requestId: data.importId, actorId: data.user.id, actorRole: data.user.role },
        // Duplicate rules (DAT-01): a row matching a Warn rule is skipped (`skip`, the default) or created anyway with
        // the matches on its CREATE entry (`create`: the policy accepts them); a Block rule fails the row. The import
        // carries no request, so no confirmation token applies.
        () => runInImportScope(() => runWithDuplicatePolicy({ onWarn: data.duplicates?.onWarn === 'create' ? 'accept' : 'refuse' }, () => importRows(data, { ...hooks, onProgress }))),
    );
    await quietRun(data.importId, 'finish', () => importRunStore.finish(data.importId, result, importRunDetails(result)));
    return result;
}

/** An ImportRun write that must not fail the import (the rows are what matters; the history is best effort). */
async function quietRun(importId: string, step: string, write: () => Promise<unknown>): Promise<void> {
    try {
        await write();
    } catch (err) {
        logger.warn({ importId, err: (err as Error).message }, `Import run ${step} could not be saved`);
    }
}

/** Most rows written in one transaction. */
const CHUNK_MAX_ROWS = 25;
/** A chunk starts no new row once it has run this long, so the locks it holds (e.g. the number counter) stay short. */
const CHUNK_MAX_MS = 1_500;
/** A chunk's transaction may run this long (its rows stop starting after CHUNK_MAX_MS; the slowest row finishes). */
const CHUNK_TIMEOUT_MS = 60_000;
/** Cancel is checked (one Redis read) at most this often. */
const CANCEL_CHECK_INTERVAL_MS = 1_000;

interface BuiltRow {
    row: ImportRow;
    write: RowWriter;
}

type ChunkOutcome =
    | { item: BuiltRow; status: 'created'; written: unknown; warned?: boolean }
    | { item: BuiltRow; status: 'failed'; err: unknown }
    /** Failed for a reason other than the row's data (e.g. a unique-index race): written again on its own. */
    | { item: BuiltRow; status: 'retry' };


/** A row's write, telling whether it went ahead with possible duplicates the import's policy accepted. */
async function writeWatched(tx: TransactionClient, item: BuiltRow): Promise<{ written: unknown; warned: boolean }> {
    let warned = false;
    const written = await runWithDuplicatePolicy({ onAcknowledged: () => (warned = true) }, () => item.write(tx));
    return { written, warned };
}

/** One row in its own transaction, as before chunks (also retried once on a unique-index race, D45). */
const writeAlone = (item: BuiltRow) => retryOnceOnUniqueViolation(() => runInTransaction((tx) => writeWatched(tx, item)));

/**
 * A failed row's outcome: skipped when only Warn rules refused it (the import skips possible duplicates; with "Create
 * it anyway" a warn never refuses), failed for anything else, a Block rule included.
 */
export function failedRowOutcome(err: unknown): 'skipped_duplicate' | 'failed' {
    return isDuplicateError(err) && !err.hits.some((hit) => hit.rule.action === 'block') ? 'skipped_duplicate' : 'failed';
}

/** The rows of one chunk, row by row: each behind its own savepoint, until CHUNK_MAX_MS or a row to write again alone. */
async function writeRowByRow(tx: TransactionClient, items: BuiltRow[]): Promise<ChunkOutcome[]> {
    const started = performance.now();
    const outcomes: ChunkOutcome[] = [];
    for (const item of items) {
        if (outcomes.length > 0 && performance.now() - started > CHUNK_MAX_MS) break;
        const savepoint = `import_row_${outcomes.length}`;
        await tx.$executeRawUnsafe(`SAVE TRANSACTION ${savepoint}`);
        beginChunkRow();
        try {
            const { written, warned } = await writeWatched(tx, item);
            endChunkRow(true);
            outcomes.push({ item, status: 'created', written, warned });
        } catch (err) {
            endChunkRow(false);
            // Throws when the error doomed the transaction: the whole chunk is then written row by row.
            await tx.$executeRawUnsafe(`ROLLBACK TRANSACTION ${savepoint}`);
            if (isRowDataError(err)) {
                outcomes.push({ item, status: 'failed', err });
            } else {
                // Commit what the chunk has and write this row on its own; the next rows start a new chunk.
                outcomes.push({ item, status: 'retry' });
                break;
            }
        }
    }
    return outcomes;
}

/**
 * The chunk's rows in one bulk save (bulkSave.ts), behind one savepoint. Null when it couldn't: everything it did is
 * rolled back to the savepoint and the caller writes the rows one by one in the same transaction. A lock that timed
 * out or deadlocked sends the first row to be written alone with retries, as a row by row chunk would.
 */
async function writeBulk(tx: TransactionClient, items: BuiltRow[], bulk: BulkWriter<unknown>): Promise<ChunkOutcome[] | null> {
    await tx.$executeRawUnsafe('SAVE TRANSACTION import_bulk');
    beginChunkRow();
    try {
        const results = await bulk(tx, items.map((item) => item.write.bulkInput));
        if (results.length !== items.length) throw new Error(`Bulk save returned ${results.length} results for ${items.length} rows`);
        const kept = results.some((r) => r.status === 'created');
        endChunkRow(kept);
        // Nothing kept: undo the counter MERGE too, so the next number isn't skipped.
        if (!kept) await tx.$executeRawUnsafe('ROLLBACK TRANSACTION import_bulk');
        return results.map((r, i) => ({ ...r, item: items[i] }));
    } catch (err) {
        endChunkRow(false);
        // Throws when the error doomed the transaction: the whole chunk is then written row by row.
        await tx.$executeRawUnsafe('ROLLBACK TRANSACTION import_bulk');
        // A memo the bulk save filled may describe rows it just rolled back (e.g. a manufacturer it added).
        resetImportMemo();
        if (err instanceof HttpError && LOCK_ERROR_CODES.has(err.code)) return [{ item: items[0], status: 'retry' }];
        if (!(err instanceof BulkFallback)) logger.warn({ err: (err as Error).message }, 'Import bulk save failed; writing the chunk row by row');
        return null;
    }
}

/**
 * Writes the rows of `items` that fit in one chunk (see CHUNK_MAX_ROWS / CHUNK_MAX_MS) in one transaction: in one bulk
 * save when the entity has one, else (or when it can't) row by row. Returns each started row's outcome; rows it didn't
 * reach are left for the next chunk. Null when the transaction failed as a whole: nothing of it was kept and the
 * caller writes those rows one by one.
 */
async function writeChunk(items: BuiltRow[], bulk: BulkWriter<unknown> | undefined): Promise<ChunkOutcome[] | null> {
    try {
        return await prisma.$transaction(
            async (tx) => {
                openChunk(tx);
                const canBulk = bulk && items.every((item) => item.write.bulkInput !== undefined);
                const outcomes = (canBulk && (await writeBulk(tx, items, bulk))) || (await writeRowByRow(tx, items));
                await finishChunk(tx);
                return outcomes;
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 5_000, timeout: CHUNK_TIMEOUT_MS },
        );
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Import chunk failed; writing its rows one by one');
        resetImportMemo();
        return null;
    } finally {
        closeChunk();
    }
}

async function importRows(data: ImportJobData, { onProgress, shouldCancel, bulkSave = true }: ImportHooks): Promise<ImportResult> {
    const build = rowBuilders[data.entity];
    const failed: ImportRowFailure[] = [];
    const skipped: ImportRowSkip[] = [];
    const total = data.rows.length;
    let created = 0;
    let warnedCreated = 0;
    let updated = 0;
    let unchanged = 0;
    let processed = 0;
    let cancelled = false;
    let lastReport = 0;
    const report = async (force: boolean) => {
        if (!onProgress) return;
        const now = Date.now();
        if (!force && now - lastReport < PROGRESS_MIN_INTERVAL_MS) return;
        lastReport = now;
        await onProgress({ processed, total, created, failed: failed.length, skipped: skipped.length, updated, unchanged, percent: total ? Math.floor((processed / total) * 100) : 100 });
    };
    let lastCancelCheck = -Infinity;
    const cancelRequested = async () => {
        if (!shouldCancel || Date.now() - lastCancelCheck < CANCEL_CHECK_INTERVAL_MS) return false;
        lastCancelCheck = Date.now();
        return shouldCancel();
    };
    const ctx = await loadImportContext(data);
    // A bulk writer applies the duplicate rules in force itself (findDuplicatesBatch), except similar-name rules: while
    // one is on, the entity is written row by row, through its create path.
    const bulk = bulkSave && (await bulkSaveAllowed(data.entity)) ? bulkWriters[data.entity]?.(data.user, ctx) : undefined;
    const followUpRows: ActivityCommitRow[] = [];
    const succeeded = (written: unknown, warned = false) => {
        if (hasFollowUpRows(written)) followUpRows.push(...written.followUpRows);
        created++;
        if (warned) warnedCreated++;
        processed++;
    };
    const rowFailed = (row: ImportRow, err: unknown) => {
        if (failedRowOutcome(err) === 'skipped_duplicate' && isDuplicateError(err)) {
            skipped.push({ rowNumber: row.rowNumber, matches: err.duplicates?.matches ?? [], kind: 'duplicate' });
        } else {
            const matches = err instanceof HttpError && err.duplicates ? err.duplicates.matches : undefined;
            failed.push({ rowNumber: row.rowNumber, errors: describeError(err), ...(matches ? { matches } : {}) });
        }
        processed++;
    };
    const writeOneByOne = async (items: BuiltRow[]) => {
        for (const item of items) {
            try {
                const { written, warned } = await writeAlone(item);
                succeeded(written, warned);
            } catch (err) {
                rowFailed(item.row, err);
            }
        }
    };
    // The context is loaded: tell the client the rows are starting (0 of N), not still queued.
    await report(true);

    let next = 0;
    let pending: BuiltRow[] = [];
    /** Writes the rows `pending` holds (chunks, bulk saves and retries), then empties it. */
    const flushPending = async () => {
        while (pending.length > 0) {
            const outcomes = await writeChunk(pending, bulk);
            if (!outcomes) {
                await writeOneByOne(pending);
                pending = [];
            } else {
                const retry: BuiltRow[] = [];
                for (const outcome of outcomes) {
                    if (outcome.status === 'created') succeeded(outcome.written, outcome.warned);
                    else if (outcome.status === 'failed') rowFailed(outcome.item.row, outcome.err);
                    else retry.push(outcome.item);
                }
                await writeOneByOne(retry);
                pending = pending.slice(outcomes.length);
            }
        }
    };

    if (data.match) {
        // Update mode (DAT-04 PR B): rows are matched a chunk at a time, just before they are written, so a match is
        // never stale. New rows (no match, "Also add") still go through the chunked create path; each update goes
        // through its module's service on its own, after the new rows before it, so the file's order is kept.
        const { by, addUnmatched } = data.match;
        const state = newMatchFileState();
        const plural = data.entity.replace('-', ' ');
        const writeOne = async (row: ImportRow, record: MatchedRecord) => {
            try {
                const built = buildUpdatePatch(data.entity, ctx.fieldConfig, row.values, by);
                if ((await writeUpdate(data.entity, record.id, built, data.user)) === 'updated') updated++;
                else unchanged++;
                processed++;
            } catch (err) {
                if (err instanceof HttpError && err.statusCode === 404) {
                    failed.push({ rowNumber: row.rowNumber, errors: [`${record.code ?? 'The record'} was deleted while the import ran.`] });
                    processed++;
                } else {
                    rowFailed(row, err);
                }
            }
        };
        outer: while (next < total) {
            if (await cancelRequested()) {
                cancelled = true;
                break;
            }
            const window = data.rows.slice(next, next + CHUNK_MAX_ROWS);
            const matches = await resolveMatches(prisma, window, { entity: data.entity, by, user: data.user, plural }, state);
            for (const row of window) {
                const match = matches.get(row.rowNumber) ?? { kind: 'fail' as const, reason: 'The row could not be matched.' };
                if (match.kind === 'one') {
                    await flushPending();
                    if (await cancelRequested()) {
                        cancelled = true;
                        break outer;
                    }
                    await writeOne(row, match.record);
                } else if ((match.kind === 'none' || match.kind === 'blank') && addUnmatched) {
                    try {
                        pending.push({ row, write: build(row.values, data.user, ctx) });
                    } catch (err) {
                        await flushPending();
                        rowFailed(row, err);
                    }
                    if (pending.length >= CHUNK_MAX_ROWS) await flushPending();
                } else {
                    await flushPending();
                    if (match.kind === 'none' || match.kind === 'blank') skipped.push({ rowNumber: row.rowNumber, matches: [], kind: 'unmatched', reasons: [match.reason] });
                    else failed.push({ rowNumber: row.rowNumber, errors: [match.reason] });
                    processed++;
                }
                next++;
                await report(false);
            }
            await flushPending();
            await report(processed === total);
        }
        await flushPending();
    } else {
        while (next < total || pending.length > 0) {
            if (await cancelRequested()) {
                cancelled = true;
                break;
            }
            // Check the next rows against the form rules; a row refused here fails without touching the database. It is
            // reported only once the rows before it are written, so a cancel never counts a later row ahead of them.
            while (next < total && pending.length < CHUNK_MAX_ROWS) {
                const row = data.rows[next];
                try {
                    pending.push({ row, write: build(row.values, data.user, ctx) });
                } catch (err) {
                    if (pending.length > 0) break;
                    rowFailed(row, err);
                }
                next++;
            }
            if (pending.length > 0) {
                const outcomes = await writeChunk(pending, bulk);
                if (!outcomes) {
                    await writeOneByOne(pending);
                    pending = [];
                } else {
                    const retry: BuiltRow[] = [];
                    for (const outcome of outcomes) {
                        if (outcome.status === 'created') succeeded(outcome.written, outcome.warned);
                        else if (outcome.status === 'failed') rowFailed(outcome.item.row, outcome.err);
                        else retry.push(outcome.item);
                    }
                    await writeOneByOne(retry);
                    pending = pending.slice(outcomes.length);
                }
            }
            await report(processed === total);
        }
    }
    if (cancelled) await report(true);
    // Rows written again on their own finish after their chunk: list the failures and skips in file order.
    failed.sort((a, b) => a.rowNumber - b.rowNumber);
    skipped.sort((a, b) => a.rowNumber - b.rowNumber);

    if (created + updated > 0) await (cacheInvalidators[data.entity]?.() ?? cacheService.invalidateEntityCaches(importFormModule(data.entity)));
    // Reminders and calendar push of the imported activities / records' follow-up activities (notify: false, so nobody
    // is told about each row); also invalidates the activity caches.
    await afterFollowUpCommit(followUpRows, data.user);
    const result: ImportResult = { importId: data.importId, entity: data.entity, total, processed, created, failed, skipped, warnedCreated, updated, unchanged, cancelled };
    const onWarn: ImportOnWarn = data.duplicates?.onWarn ?? 'skip';
    await auditService.enqueue({
        entityType: 'Import',
        entityId: data.importId,
        action: 'IMPORT',
        changedBy: data.user.username,
        changes: {
            entity: data.entity,
            fileName: data.fileName,
            total,
            processed,
            created,
            failed: failed.length,
            skipped: skipped.length,
            warnedCreated,
            duplicates: onWarn,
            // DAT-04: the import's mode, its match key and the rows it updated / left unchanged.
            mode: data.match ? 'update' : 'add',
            ...(data.match ? { matchBy: data.match.by, addUnmatched: data.match.addUnmatched } : {}),
            ...(data.mappingName ? { mappingName: data.mappingName } : {}),
            updated,
            unchanged,
            ...(cancelled ? { cancelled } : {}),
        },
    });
    logger.info({ importId: data.importId, entity: data.entity, total, processed, created, updated, unchanged, failed: failed.length, skipped: skipped.length, warnedCreated, cancelled }, 'Import finished');
    return result;
}
