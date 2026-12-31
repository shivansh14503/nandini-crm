import { z } from 'zod';
import { APPROVAL_STATUS_FIELD, isApprovalModule } from '../../approvals/approval.constants.js';
import { approvalStatusSql } from '../../approvals/approval.status.js';
import { prisma } from '../../../config/prisma.js';
import { ENV } from '../../../config/env.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { requestMemo } from '../../../services/requestMemo.js';
import type { AuthUser } from '../../../types/user.types.js';
import { MAX_PAGE_SIZE, MAX_SEARCH_LENGTH } from '../../../utils/pagination.js';
import { businessNow } from '../../../validators/notInPast.js';
import type { CrmModuleKey } from '../../form-configs/formConfig.defaults.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../../form-configs/formConfig.service.js';
import { formFieldsOf, type FormModuleKey } from '../../form-configs/virtualForms.js';
import { FILTER_OPERATORS } from '../../table-filters/tableFilter.validator.js';
import { accessLevel, ownersFor, type AccessAction, type PermissionModule } from '../accessControl.js';
import {
    anyValue,
    booleanField,
    inJsonList,
    col,
    dateField,
    daysSinceField,
    jsonTruthy,
    customValueSql,
    customValueTest,
    numberField,
    numberOf,
    optionsField,
    textField,
    type CriteriaContext,
    type SqlFilterField,
    type ValueSource,
} from './criteriaSql.js';

/**
 * Shared pieces of the server-side list queries (`POST /api/<module>/query`, `/summary`, `/export`): the request
 * body, row-level access as SQL, and the module's form fields as SQL filter fields (mirroring
 * frontend-crm/src/components/common/TableFilter/filterFields.ts).
 */

// ── Request body ─────────────────────────────────────────────────────────────

const conditionSchema = z.object({
    op: z.enum(FILTER_OPERATORS),
    values: z.array(z.string().max(200)).max(200).optional(),
    value: z.string().max(200).optional(),
    value2: z.string().max(200).optional(),
});

/** The applied Filter dialog criteria (may be empty; unknown fields and incomplete conditions are ignored). */
export const listCriteriaSchema = z.object({
    conditions: z
        .record(z.string().min(1).max(100), conditionSchema)
        .refine((c) => Object.keys(c).length <= 50, 'At most 50 filter conditions.')
        .refine((c) => Object.values(c).reduce((n, cond) => n + (cond.values?.length ?? 0), 0) <= 1000, 'At most 1,000 picked values across the filter.'),
});

/** Most rows one export request returns (the old in-browser export stopped at 10,000 too). */
export const MAX_EXPORT_ROWS = 10_000;

export const listQueryBaseSchema = z.object({
    page: z.coerce.number().int().min(1).catch(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).catch(25).default(25),
    // A longer search is cut to the limit (never dropped, which would show every record).
    search: z
        .string()
        .trim()
        .transform((s) => s.slice(0, MAX_SEARCH_LENGTH).trim())
        .optional()
        .catch(undefined),
    sortBy: z.string().trim().max(100).optional().catch(undefined),
    sortOrder: z.enum(['asc', 'desc']).catch('desc').default('desc'),
    criteria: listCriteriaSchema.nullish(),
});

/** The card a list's summary row has selected: a dropdown field's value. */
export const listCardSchema = z.object({ fieldKey: z.string().min(1).max(100), value: z.string().max(200) });

// ── Row-level access ─────────────────────────────────────────────────────────

/**
 * SQL twin of `buildAccessScopeWhere`: owned (`assignedTo`) or created by the user / their teammates. A list of up to
 * `plainListLimit` owners is a plain IN; pass 0 where the predicate repeats within one query (a linked module's scope,
 * once per condition), so the owners never add up to SQL Server's 2,100 parameters.
 */
export function accessScopeSql(user: AuthUser, module: PermissionModule, alias: string, action: AccessAction = 'view', plainListLimit = 100): Prisma.Sql {
    const owners = ownersFor(user, accessLevel(user, module, action));
    if (owners === null) return Prisma.sql`1 = 1`;
    if (owners.length === 0) return Prisma.sql`1 = 0`;
    // A short owner list stays a plain IN (index seeks); a large group goes as one JSON parameter.
    if (owners.length <= plainListLimit) {
        const list = Prisma.join(owners);
        return Prisma.sql`(${col(alias, 'assignedTo')} IN (${list}) OR ${col(alias, 'createdBy')} IN (${list}))`;
    }
    return Prisma.sql`(${inJsonList(col(alias, 'assignedTo'), owners)} OR ${inJsonList(col(alias, 'createdBy'), owners)})`;
}

// ── Context ──────────────────────────────────────────────────────────────────

export interface ListQueryContext extends CriteriaContext {
    /** Now on the business clock, `HH:mm`. */
    nowTime: string;
    /** Lowercased username → other stored spellings (full name), for user fields. */
    userAliases: Map<string, string[]>;
    /** ISO2 code (uppercase) → country name, for country fields. */
    countryNames: Map<string, string>;
}

/** The user and country spellings of the context, read from their two tables. */
async function loadSpellings(): Promise<Pick<ListQueryContext, 'userAliases' | 'countryNames'>> {
    const [users, countries] = await Promise.all([
        prisma.user.findMany({ select: { username: true, fullName: true } }),
        prisma.country.findMany({ select: { iso2Code: true, countryName: true } }),
    ]);
    const userAliases = new Map<string, string[]>();
    for (const u of users) {
        const names = [u.fullName, u.fullName ? `${u.fullName} (You)` : ''].filter(Boolean);
        userAliases.set(u.username.toLowerCase(), names);
    }
    return { userAliases, countryNames: new Map(countries.map((c) => [c.iso2Code.toUpperCase(), c.countryName])) };
}

/**
 * Today / now on the business clock, plus the user and country spellings options filters expand to. A GET that
 * builds several lists (a record's Related panel) reads the spellings once (`requestMemo`).
 */
export async function loadListQueryContext(): Promise<ListQueryContext> {
    const now = businessNow();
    const spellings = await requestMemo('listQuery:spellings', loadSpellings);
    return { today: now.slice(0, 10), nowTime: now.slice(11, 16), timeZone: ENV.BUSINESS_TIMEZONE, ...spellings };
}

// ── Form fields as SQL fields ────────────────────────────────────────────────

/** Lookup fields that hold a CRM user (filterFields.ts USER_FIELD_KEYS). */
const USER_FIELD_KEYS = new Set(['assignedTo', 'leadGivenBy', 'createdBy']);
const TEXT_TYPES = new Set(['text', 'textarea', 'email', 'uppercase', 'pincode', 'phone']);
const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

export interface ModuleTableShape {
    /** Alias of the module's table in the query (`l` for `[Lead] AS [l]`). */
    alias: string;
    /** Scalar columns of the table (from Prisma's `<Model>ScalarFieldEnum`). */
    columns: ReadonlySet<string>;
    /** Columns stored as SQL DATE (calendar days, not instants). */
    dayColumns: ReadonlySet<string>;
    /** Datetime columns that hold the business wall clock as if it were UTC (a ticket's Due Date): their stored day is the day, no time zone is added. */
    wallClockColumns?: ReadonlySet<string>;
    /** Columns stored as BIT. */
    bitColumns: ReadonlySet<string>;
    /** JSON column holding the custom field values. */
    customDataColumn: string;
    /**
     * The table's name in CustomFieldValue, the trigger-kept copy custom fields are filtered and sorted through (code
     * review P2); null for a source without custom fields (its custom fields aren't filterable).
     */
    customValueEntity: string | null;
    /**
     * Built-in fields whose values aren't a plain column of the same name: a JSON array column, child rows (e.g.
     * emails), or a value kept elsewhere (a quotation's Trade Name). Return the value source for the key, or undefined for
     * "plain column". What it names is what the field filters, sorts and (one value per record) groups by.
     */
    specialSource?: (fieldKey: string) => ValueSource | undefined;
}

/** Where a form field's value lives: its column, a special source, or (a custom field) its copy in CustomFieldValue. */
export function fieldSource(shape: ModuleTableShape, field: Pick<FormFieldDefinitionDto, 'isSystem' | 'fieldKey' | 'fieldType'>): ValueSource | null {
    if (field.isSystem) {
        const special = shape.specialSource?.(field.fieldKey);
        if (special) return special;
        return shape.columns.has(field.fieldKey) ? { scalar: col(shape.alias, field.fieldKey) } : null;
    }
    if (!shape.customValueEntity) return null;
    const ref = { entity: shape.customValueEntity, recordId: col(shape.alias, 'id'), key: field.fieldKey };
    if (field.fieldType === 'multiselect') return { customList: ref };
    // A "Record link" value is `{ id, label }` (CRM-395): it filters and sorts by the linked record's name.
    if (field.fieldType === 'recordlink') {
        const value = customValueSql(ref);
        return { scalar: Prisma.sql`JSON_VALUE(CASE WHEN ISJSON(${value}) = 1 THEN ${value} END, '$.label')` };
    }
    return { scalar: customValueSql(ref), custom: ref };
}

/** One scalar SQL expression of a field (for sorting / grouping), or null when it has none (lists, child rows). */
export function fieldScalar(shape: ModuleTableShape, field: Pick<FormFieldDefinitionDto, 'isSystem' | 'fieldKey' | 'fieldType'>): Prisma.Sql | null {
    const source = fieldSource(shape, field);
    if (!source) return null;
    if ('scalar' in source) return source.scalar;
    if ('jsonArray' in source) return source.jsonArray;
    return null;
}

const isBuiltInCountryField = (f: FormFieldDefinitionDto) => f.isSystem && !f.dropdownCategoryKey && /Country$/.test(f.fieldKey);

/** A form field as a filter, by the same rules as the dialog (`formField` in filterFields.ts); null when not filterable. */
function formFilterField(shape: ModuleTableShape, field: FormFieldDefinitionDto, configs: FormConfigsPayload, ctx: ListQueryContext): SqlFilterField | null {
    const source = fieldSource(shape, field);
    if (!source) return null;
    const key = field.fieldKey;
    const userAliases = (v: string) => ctx.userAliases.get(v.toLowerCase()) ?? [];

    if (USER_FIELD_KEYS.has(key)) return optionsField(key, source, { aliases: userAliases });

    const scalar = 'scalar' in source ? source.scalar : null;
    const custom = 'scalar' in source ? source.custom : undefined;
    switch (field.fieldType) {
        case 'select':
        case 'multiselect': {
            if (isBuiltInCountryField(field)) {
                return optionsField(key, source, { aliases: (v) => [ctx.countryNames.get(v.toUpperCase()) ?? ''] });
            }
            const category = field.dropdownCategoryKey ? configs.categories.find((c) => c.key === field.dropdownCategoryKey) : undefined;
            // A select without a dropdown (e.g. an address State) is free text in practice.
            if (!category) return textField(key, source);
            return optionsField(key, source);
        }
        case 'date':
        case 'datetime': {
            if (!scalar) return null;
            const storage = !field.isSystem ? 'text' : shape.dayColumns.has(key) ? 'day' : 'timestamp';
            return dateField(key, scalar, storage, custom);
        }
        case 'checkbox': {
            if (!scalar) return null;
            if (field.isSystem && shape.bitColumns.has(key)) return booleanField(key, Prisma.sql`ISNULL(${scalar}, 0) = 1`);
            // A custom checkbox is tested in its copy: "yes" holds only with a value, as jsonTruthy is false on NULL.
            return booleanField(key, custom ? customValueTest(custom, jsonTruthy) : jsonTruthy(scalar));
        }
        case 'lookup':
        case 'recordlink':
            return textField(key, source);
        default:
            if (TEXT_TYPES.has(field.fieldType)) return textField(key, source, { digitsOnly: field.fieldType === 'phone' });
            if (NUMBER_TYPES.has(field.fieldType) && scalar) return numberField(key, scalar, custom);
            // Uploaded files aren't filterable.
            return null;
    }
}

/** The module's live form fields (active and on the form, as the dialog offers them). */
export function liveFormFields(configs: FormConfigsPayload, module: FormModuleKey): FormFieldDefinitionDto[] {
    return formFieldsOf(configs, module).filter((f) => !f.isDeleted && f.isActive && f.isVisibleInForm);
}

/**
 * Every filter field of a module: its form fields, "Any Number" / "Any Email", and the record audit fields
 * (Date Created / Modified, Created By, Age, Unmodified Since). Modules add their own extras (column filters,
 * pseudo fields) on top.
 */
export function moduleFilterFields(
    module: FormModuleKey,
    shape: ModuleTableShape,
    configs: FormConfigsPayload,
    ctx: ListQueryContext,
): Map<string, SqlFilterField> {
    const out = new Map<string, SqlFilterField>();
    const live = liveFormFields(configs, module);
    for (const field of live) {
        const f = formFilterField(shape, field, configs, ctx);
        if (f && !out.has(f.key)) out.set(f.key, f);
    }

    const sources = (type: string) => live.filter((f) => f.fieldType === type).map((f) => fieldSource(shape, f)).filter((s): s is ValueSource => Boolean(s));
    const phones = sources('phone');
    const emails = sources('email');
    const anyOf = (list: ValueSource[]): ValueSource => ({
        exists: (predicate) => {
            // Each phone / email field contributes its own predicate (scalars directly; lists through EXISTS).
            const parts = list.map((s) => anyValue(s, predicate));
            return parts.length ? Prisma.sql`(${Prisma.join(parts, ' OR ')})` : Prisma.sql`1 = 0`;
        },
    });
    if (phones.length) out.set('anyNumber', textField('anyNumber', anyOf(phones), { digitsOnly: true }));
    if (emails.length) out.set('anyEmail', textField('anyEmail', anyOf(emails)));

    const a = shape.alias;
    out.set('createdAt', dateField('createdAt', col(a, 'createdAt'), 'timestamp'));
    out.set('updatedAt', dateField('updatedAt', col(a, 'updatedAt'), 'timestamp'));
    out.set('createdBy', optionsField('createdBy', { scalar: col(a, 'createdBy') }, { aliases: (v) => ctx.userAliases.get(v.toLowerCase()) ?? [] }));
    out.set('ageDays', daysSinceField('ageDays', col(a, 'createdAt')));
    out.set('unmodifiedDays', daysSinceField('unmodifiedDays', col(a, 'updatedAt')));
    // Where the record stands with approvals (CRM-652), kept by the approvals engine beside the record.
    if (isApprovalModule(module)) out.set(APPROVAL_STATUS_FIELD, optionsField(APPROVAL_STATUS_FIELD, { scalar: approvalStatusSql(module, col(a, 'id')) }));
    return out;
}

// ── Sorting ──────────────────────────────────────────────────────────────────

/**
 * ORDER BY for a sort key: a column of the table, a form field (custom ones through their copied value), else the
 * default column. Unknown keys never reach the SQL.
 */
export function orderBySql(
    shape: ModuleTableShape,
    configs: FormConfigsPayload,
    module: FormModuleKey | undefined,
    sortBy: string | undefined,
    sortOrder: 'asc' | 'desc',
    defaultColumn = 'createdAt',
): Prisma.Sql {
    const dir = Prisma.raw(sortOrder === 'asc' ? 'ASC' : 'DESC');
    const expr = (sortBy ? sortScalar(shape, configs, module, sortBy) : null) ?? col(shape.alias, defaultColumn);
    // Ties broken by id so pages never repeat or skip a row.
    return Prisma.sql`${expr} ${dir}, ${col(shape.alias, 'id')} ASC`;
}

/** What a sort key sorts by: a form field's value (custom ones through their copied value), else the column of that name; null when neither. */
export function sortScalar(shape: ModuleTableShape, configs: FormConfigsPayload, module: FormModuleKey | undefined, sortBy: string): Prisma.Sql | null {
    const field = module ? formFieldsOf(configs, module).find((f) => f.fieldKey === sortBy && !f.isDeleted) : undefined;
    if (field) {
        const expr = fieldScalar(shape, field);
        // Custom number fields are JSON text: sort them as numbers (1,090 after 110), like the built-in decimals.
        return expr && !field.isSystem && NUMBER_TYPES.has(field.fieldType) ? numberOf(expr) : expr;
    }
    if (sortBy === APPROVAL_STATUS_FIELD && module && isApprovalModule(module)) return approvalStatusSql(module, col(shape.alias, 'id'));
    return shape.columns.has(sortBy) ? col(shape.alias, sortBy) : null;
}

// ── Search helpers ───────────────────────────────────────────────────────────

/**
 * Values of a dropdown field's options whose label contains `search` (case-insensitive), so a search box that
 * shows labels also finds the records that store the value.
 */
export function optionValuesByLabel(parts: { configs: FormConfigsPayload }, module: CrmModuleKey, fieldKey: string, search: string): string[] {
    const field = (parts.configs.fieldsByModule[module] ?? []).find((f) => f.fieldKey === fieldKey && !f.isDeleted);
    const category = field?.dropdownCategoryKey ? parts.configs.categories.find((c) => c.key === field.dropdownCategoryKey) : undefined;
    const q = search.toLowerCase();
    return (category?.options ?? []).filter((o) => (o.label || '').toLowerCase().includes(q)).map((o) => o.value);
}
