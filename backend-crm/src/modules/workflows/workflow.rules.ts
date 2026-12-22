import { ownerSettable, recordsDeletable, WORKFLOW_MODULE_INFO, WORKFLOW_RUNTIME } from './workflow.modules.js';
import { randomBytes } from 'node:crypto';
import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { businessToday } from '../../validators/notInPast.js';
import { ENV } from '../../config/env.js';
import { zonedDayOf } from '../../utils/zonedTime.js';
import { ACTIVITY_RELATED_MODULES } from '../activities/activity.schedule.js';
import { NOTE_TYPE } from '../activities/activity.schedule.js';
import { assertValidConditions } from '../conditions/conditions.validator.js';
import type { ConditionField, ConditionGroup } from '../conditions/core/conditions.js';
import { CUSTOMER_EMAIL_MODULES } from '../customer-emails/customerEmail.constants.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { massSettableFieldDefs, normalizeMassValue } from '../mass-actions/massAction.fields.js';
import { mergeFieldIndex, unknownMergePaths } from '../merge-fields/core/mergeFields.js';
import { mergeFieldsService } from '../merge-fields/mergeFields.service.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { unchangedSince } from '../shared/unchangedSince.js';
import {
    CONVERT_MODULES,
    DEFAULT_DAILY_CAP,
    DELETED_RECORD_ACTIONS,
    LAST_DAY_OF_MONTH,
    MAX_RULES_PER_MODULE,
    SCHEDULE_FREQUENCIES,
    TIMED_TRIGGERS,
    WORKFLOW_ACTOR,
    type ScheduleFrequency,
    type WorkflowModule,
    type WorkflowTriggerType,
    WORKFLOW_TRIGGERS,
} from './workflow.constants.js';
import { copyNameOf, editResetsRunMarkers, withActionDefaults, type WorkflowAction, type WorkflowRuleDef, type WorkflowTrigger } from './workflow.core.js';
import type { BuiltInRuleUpdateInput, RuleCreateInput, RuleDraftInput, RuleUpdateInput } from './workflow.validator.js';
import { BUILT_IN_RULES, IN_SAVE_RULE_IDS, builtInRuleById, parseBuiltInSettings, type BuiltInRuleInfo } from './workflow.builtIn.js';
import { builtInSettingDtos, checkedBuiltInSettings, type BuiltInSettingDto } from './workflow.builtInSettings.js';
import { conditionFieldsFor } from '../conditions/conditionFields.js';
import type { FormModuleKey } from '../form-configs/virtualForms.js';
import { SYSTEM_USER } from '../audit/auditUsers.js';
import { webhookUrlProblem } from './workflow.webhook.js';
import { catalogProductProblem, createRecordProblems } from './workflow.create.js';
import { catalogProducts } from './workflow.copy.js';
import { secretBox } from '../../services/secretBox.js';
import { conditionKeys, conditionRelations, isExtraField, workflowConditionFields } from './workflow.context.js';

/**
 * Workflow rules (AUT-01): the ordered rules of a module, kept by Automation admins. A save checks the trigger's
 * fields, the conditions, and each action against the module's fields, people, roles and templates; values a "Set a
 * field" action writes are checked like a Mass Update's. Changes are audited as CONFIG on `WorkflowRule`.
 */

type Db = TransactionClient | typeof prisma;

export interface WorkflowRuleRow {
    id: string;
    module: string;
    name: string;
    description: string | null;
    isActive: boolean;
    sortOrder: number;
    trigger: string;
    triggerJson: string | null;
    conditionsJson: string;
    actionsJson: string;
    runOnce: boolean;
    dailyCap: number;
    elseActionsJson: string | null;
    stopLater: boolean;
    logSkipped: boolean;
    settingsJson: string | null;
    createdBy: string;
    updatedBy: string | null;
    createdAt: Date;
    updatedAt: Date;
}

/** What makes a rule a built-in one (CRM-642): when it runs and what it does, in words, and its settings. */
export interface BuiltInRuleDto {
    key: string;
    when: string;
    does: string;
    settings: BuiltInSettingDto[];
    /** Whether its conditions may test what the save changed ("was changed", "changed to…"). */
    changeTests: boolean;
    /** True while it is as shipped: on, without conditions, with the built-in settings. */
    pristine: boolean;
}

export interface WorkflowRuleDto extends WorkflowRuleDef {
    sortOrder: number;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
    /** Set on a built-in rule, whose step runs inside the save; null on an admin's own rule. */
    builtIn: BuiltInRuleDto | null;
}

const EMPTY: ConditionGroup = { match: 'all', conditions: [] };

function parseJson<T>(json: string | null, fallback: T): T {
    if (!json) return fallback;
    try {
        return JSON.parse(json) as T;
    } catch {
        return fallback;
    }
}

/** The trigger as stored: its type column with the extras of `triggerJson`. Pure. */
export function triggerOf(row: Pick<WorkflowRuleRow, 'trigger' | 'triggerJson'>): WorkflowTrigger {
    const type = ((WORKFLOW_TRIGGERS as readonly string[]).includes(row.trigger) ? row.trigger : 'created') as WorkflowTriggerType;
    const extra = parseJson<Record<string, unknown>>(row.triggerJson, {});
    if (type === 'fieldChanged') return { type, fields: Array.isArray(extra.fields) ? extra.fields.map(String) : [] };
    if (type === 'date') {
        return {
            type,
            field: String(extra.field ?? ''),
            days: Number(extra.days) || 0,
            direction: extra.direction === 'after' ? 'after' : 'before',
            hour: Number.isInteger(extra.hour) ? Number(extra.hour) : 9,
        };
    }
    if (type === 'schedule') {
        const frequency = ((SCHEDULE_FREQUENCIES as readonly string[]).includes(String(extra.frequency)) ? extra.frequency : 'daily') as ScheduleFrequency;
        const day = Number.isInteger(extra.dayOfPeriod) ? Number(extra.dayOfPeriod) : null;
        return {
            type,
            frequency,
            dayOfPeriod: frequency === 'weekly' ? (day ?? 1) : frequency === 'monthly' ? (day ?? LAST_DAY_OF_MONTH) : null,
            hour: Number.isInteger(extra.hour) ? Number(extra.hour) : 9,
        };
    }
    return { type };
}

/** The `trigger` / `triggerJson` columns of a trigger. Pure. */
export function triggerColumns(trigger: WorkflowTrigger): { trigger: string; triggerJson: string | null } {
    const { type, ...extra } = trigger;
    return { trigger: type, triggerJson: Object.keys(extra).length ? JSON.stringify(extra) : null };
}

export function toRuleDef(row: WorkflowRuleRow): WorkflowRuleDef {
    const conditions = parseJson<ConditionGroup>(row.conditionsJson, EMPTY);
    const stored = parseJson<unknown[]>(row.actionsJson, []);
    const actions = Array.isArray(stored) ? stored.map(withActionDefaults) : [];
    const storedElse = parseJson<unknown[]>(row.elseActionsJson, []);
    const elseActions = Array.isArray(storedElse) ? storedElse.map(withActionDefaults) : [];
    return {
        id: row.id,
        module: row.module as WorkflowModule,
        name: row.name,
        description: row.description,
        isActive: row.isActive,
        trigger: triggerOf(row),
        conditions: conditions && Array.isArray(conditions.conditions) ? conditions : EMPTY,
        actions,
        elseActions,
        stopLater: row.stopLater,
        runOnce: row.runOnce,
        dailyCap: row.dailyCap > 0 ? row.dailyCap : DEFAULT_DAILY_CAP,
        logSkipped: row.logSkipped,
        savedOn: zonedDayOf(row.updatedAt, ENV.BUSINESS_TIMEZONE),
    };
}

export const toRuleDto = (row: WorkflowRuleRow): WorkflowRuleDto => ({
    ...withoutSavedOn(toRuleDef(row)),
    sortOrder: row.sortOrder,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
    builtIn: null,
});

/** The rule for the page: a built-in one with its settings read against the dropdowns as they are now. */
async function ruleDto(db: Db, row: WorkflowRuleRow): Promise<WorkflowRuleDto> {
    const dto = toRuleDto(row);
    const info = builtInRuleById(row.id);
    if (!info) return dto;
    const pristine = row.isActive && dto.conditions.conditions.length === 0 && Object.keys(parseBuiltInSettings(info, row.settingsJson)).length === 0;
    return { ...dto, builtIn: { key: info.key, when: info.when, does: info.does, changeTests: info.trigger.type !== 'created' && !info.noChangeTests, settings: await builtInSettingDtos(db, info, row.settingsJson), pristine } };
}

const builtInRuleData = (info: BuiltInRuleInfo) => ({
    name: info.name,
    description: info.description,
    isActive: true,
    ...triggerColumns(info.trigger),
    conditionsJson: JSON.stringify(EMPTY),
    settingsJson: null,
});

/**
 * Stores the module's built-in rules that have no row yet (a new database, or a rule added by a release), so the page
 * can list and change them. Until then a built-in rule is on, with its built-in settings (workflow.inSave.ts).
 */
async function ensureBuiltInRules(module: WorkflowModule): Promise<void> {
    const infos = BUILT_IN_RULES.filter((r) => r.module === module);
    if (infos.length === 0) return;
    const missing = async (db: Db) => {
        const have = new Set((await db.workflowRule.findMany({ where: { id: { in: infos.map((r) => r.id) } }, select: { id: true } })).map((r) => r.id));
        return infos.filter((r) => !have.has(r.id));
    };
    if ((await missing(prisma)).length === 0) return;
    await runInTransaction(async (tx) => {
        await acquireLocks(tx, [`workflow-rules:${module}`]);
        const last = await tx.workflowRule.aggregate({ where: { module }, _max: { sortOrder: true } });
        let sortOrder = last._max.sortOrder ?? 0;
        for (const info of await missing(tx)) {
            sortOrder += 1;
            await tx.workflowRule.create({ data: { id: info.id, module, sortOrder, ...builtInRuleData(info), actionsJson: '[]', createdBy: SYSTEM_USER } });
        }
    });
}

const builtInOnly = (what: string) => new HttpError(`A built-in rule can't be ${what}. Turn it off instead.`, StatusCodes.CONFLICT, { code: 'WORKFLOW_RULE_BUILT_IN' });

function withoutSavedOn(def: WorkflowRuleDef): WorkflowRuleDef {
    const { savedOn: _savedOn, ...rest } = def;
    return rest;
}

const ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

/** The module's active rules with one of these trigger types, in order (built-in rules run inside the save instead). */
export async function activeRules(db: Db, module: string, triggers: readonly WorkflowTriggerType[]): Promise<WorkflowRuleDef[]> {
    if (triggers.length === 0) return [];
    const rows = (await db.workflowRule.findMany({ where: { module, isActive: true, trigger: { in: [...triggers] }, id: { notIn: [...IN_SAVE_RULE_IDS] } }, orderBy: ORDER })) as WorkflowRuleRow[];
    return rows.map(toRuleDef);
}

/** Every active date and scheduled rule (any module), in order. */
export async function activeTimedRules(db: Db): Promise<WorkflowRuleDef[]> {
    const rows = (await db.workflowRule.findMany({ where: { isActive: true, trigger: { in: [...TIMED_TRIGGERS] }, id: { notIn: [...IN_SAVE_RULE_IDS] } }, orderBy: [{ module: 'asc' }, ...ORDER] })) as WorkflowRuleRow[];
    return rows.map(toRuleDef);
}

const auditSnapshot = (def: WorkflowRuleDef) => ({
    name: def.name,
    description: def.description,
    isActive: def.isActive,
    trigger: def.trigger,
    conditions: def.conditions,
    actions: def.actions,
    elseActions: def.elseActions,
    stopLater: def.stopLater,
    runOnce: def.runOnce,
    dailyCap: def.dailyCap,
    logSkipped: def.logSkipped,
});

const stale = () => new HttpError('This rule was changed by someone else. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });

const invalid = (errors: ApiFieldError[]) => new HttpError(errors[0].message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors });

/** Record fields every module has, which a "field changed" trigger can't watch (nobody edits them). */
const RECORD_FIELDS: ReadonlySet<string> = new Set(['createdAt', 'updatedAt', 'createdBy', 'ageDays', 'unmodifiedDays']);

/** What a rule's checks need about its module (loaded once per save or test). */
export interface RuleContext {
    module: WorkflowModule;
    fields: ConditionField[];
    configs: FormConfigsPayload;
    /** Merge field paths of the module (F-04 catalog). */
    mergePaths: ReadonlySet<string>;
}

export async function ruleContext(module: WorkflowModule): Promise<RuleContext> {
    const [fields, configs, catalog] = await Promise.all([
        workflowConditionFields(module, WORKFLOW_MODULE_INFO[module].hasOwner),
        formConfigService.getAllConfigs(true),
        mergeFieldsService.catalog(module),
    ]);
    return { module, fields, configs, mergePaths: new Set(mergeFieldIndex(catalog).keys()) };
}

/** Activity types a workflow may create (the Followup Type options, without Note). */
export function activityTypesOf(configs: FormConfigsPayload): { value: string; label: string }[] {
    const field = (configs.fieldsByModule.activities ?? []).find((f) => f.fieldKey === 'followupType' && !f.isDeleted);
    const category = configs.categories.find((c) => (field?.dropdownCategoryId ? c.id === field.dropdownCategoryId : c.key === field?.dropdownCategoryKey));
    return (category?.options ?? [])
        .filter((o) => o.isActive && o.value.toLowerCase() !== NOTE_TYPE.toLowerCase())
        .map((o) => ({ value: o.value, label: o.label || o.value }));
}

const plural = (module: WorkflowModule) => {
    const name = WORKFLOW_MODULE_INFO[module].plural;
    return `${name[0].toUpperCase()}${name.slice(1)}`;
};

function triggerErrors(trigger: WorkflowTrigger, ctx: RuleContext): ApiFieldError[] {
    const byKey = new Map(ctx.fields.map((f) => [f.key, f]));
    if (trigger.type === 'ownerChanged' && !ownerSettable(ctx.module)) {
        const info = WORKFLOW_MODULE_INFO[ctx.module];
        return [{ path: ['trigger', 'type'], message: info.ownerFromParent ? `A ${info.singular}'s owner is its opportunity's, so it never changes on its own.` : `${plural(ctx.module)} have no owner.` }];
    }
    if ((trigger.type === 'deleted' || trigger.type === 'restored') && !recordsDeletable(ctx.module)) {
        return [{ path: ['trigger', 'type'], message: `${plural(ctx.module)} are never deleted.` }];
    }
    if (trigger.type === 'converted' && !(CONVERT_MODULES as readonly string[]).includes(ctx.module)) {
        return [{ path: ['trigger', 'type'], message: 'Only leads are converted.' }];
    }
    if (trigger.type === 'fieldChanged') {
        const unknown = trigger.fields.filter((f) => !byKey.has(f) || RECORD_FIELDS.has(f) || isExtraField(f));
        return unknown.length ? [{ path: ['trigger', 'fields'], message: `These fields can't be watched: ${unknown.join(', ')}.` }] : [];
    }
    if (trigger.type === 'date' && (byKey.get(trigger.field)?.kind !== 'date' || isExtraField(trigger.field))) {
        return [{ path: ['trigger', 'field'], message: 'Pick a date field of this module.' }];
    }
    return [];
}

/** Headers a webhook action can't set (the CRM's own, and the ones the connection decides). */
const RESERVED_HEADERS: ReadonlySet<string> = new Set([
    'content-type',
    'content-length',
    'host',
    'user-agent',
    'x-crm-workflow-rule',
    'x-crm-delivery',
    'x-crm-signature',
    'x-crm-timestamp',
    'connection',
    'transfer-encoding',
]);

function mergeErrors(path: string[], text: string | null, ctx: RuleContext): ApiFieldError[] {
    const unknown = unknownMergePaths(text, ctx.mergePaths);
    return unknown.length ? [{ path, message: `Unknown merge field${unknown.length > 1 ? 's' : ''}: ${unknown.map((p) => `{{${p}}}`).join(', ')}. Pick fields from the list.` }] : [];
}

/**
 * Checks each action against the module and returns the actions as stored (a "Set a field" value normalized like a
 * Mass Update's). Throws 400 VALIDATION_ERROR with a path per problem.
 */
type ActionList = 'actions' | 'elseActions';

async function checkedActions(db: Db, actions: WorkflowAction[], ctx: RuleContext, list: ActionList): Promise<WorkflowAction[]> {
    const errors: ApiFieldError[] = [];
    const out: WorkflowAction[] = [];
    const info = WORKFLOW_MODULE_INFO[ctx.module];
    const usernames = new Set<string>();
    const roleIds = new Set<number>();
    const templateIds = new Set<string>();
    const productIds = new Set<string>();
    for (const a of actions) {
        if (a.type === 'assign') {
            if (a.username) usernames.add(a.username);
            a.users.forEach((u) => usernames.add(u));
        }
        if (a.type === 'createActivity' && a.assignTo === 'user' && a.username) usernames.add(a.username);
        if (a.type === 'notify' || a.type === 'sendEmail') {
            a.users.forEach((u) => usernames.add(u));
            a.roleIds.forEach((r) => roleIds.add(r));
        }
        if (a.type === 'sendEmail') templateIds.add(a.templateId);
        if (a.type === 'createRecord') a.products.forEach((p) => productIds.add(p.productId));
    }
    const [users, roles, templates, products] = await Promise.all([
        usernames.size ? db.user.findMany({ where: { username: { in: [...usernames] } }, select: { username: true, isActive: true } }) : Promise.resolve([]),
        roleIds.size ? db.role.findMany({ where: { id: { in: [...roleIds] } }, select: { id: true } }) : Promise.resolve([]),
        templateIds.size ? db.customerEmailTemplate.findMany({ where: { id: { in: [...templateIds] } }, select: { id: true, module: true, shared: true } }) : Promise.resolve([]),
        catalogProducts([...productIds]),
    ]);
    const userByKey = new Map(users.map((u) => [u.username.toLowerCase(), u]));
    const activeUser = (name: string) => {
        const user = userByKey.get(name.toLowerCase());
        return user?.isActive ? user.username : null;
    };
    const roleSet = new Set(roles.map((r) => r.id));
    const templateById = new Map(templates.map((t) => [t.id, t]));
    const activityTypes = activityTypesOf(ctx.configs);
    const today = businessToday();

    actions.forEach((action, i) => {
        const at = (...rest: string[]) => [list, String(i), ...rest];
        switch (action.type) {
            case 'setField': {
                const field = massSettableFieldDefs(ctx.module, ctx.configs).find((f) => f.fieldKey === action.fieldKey);
                if (!field) {
                    errors.push({ path: at('fieldKey'), message: `"${action.fieldKey}" can't be set by a workflow.` });
                    return;
                }
                if (action.from === 'field') {
                    const source = ctx.fields.find((f) => f.key === action.sourceField && !isExtraField(f.key));
                    if (!source) errors.push({ path: at('sourceField'), message: 'Pick the field to copy the value from.' });
                    else out.push({ ...action, fieldKey: field.fieldKey, value: null, days: null });
                    return;
                }
                if (action.from === 'today') {
                    if (field.fieldType !== 'date') errors.push({ path: at('from'), message: `${field.label} is not a date field.` });
                    else out.push({ ...action, fieldKey: field.fieldKey, value: null, sourceField: null, days: action.days ?? 0 });
                    return;
                }
                try {
                    out.push({ ...action, fieldKey: field.fieldKey, value: normalizeMassValue(field, action.value ?? null, ctx.configs, today), sourceField: null, days: null });
                } catch (err) {
                    errors.push({ path: at('value'), message: err instanceof HttpError ? err.message : 'This value is not valid for the field.' });
                }
                return;
            }
            case 'updateRelated': {
                const relation = conditionRelations(ctx.module).find((r) => r.key === action.relation);
                if (!relation) {
                    errors.push({ path: at('relation'), message: `${plural(ctx.module)} have no such related record.` });
                    return;
                }
                const field = massSettableFieldDefs(relation.module as WorkflowModule, ctx.configs).find((f) => f.fieldKey === action.fieldKey);
                if (!field) {
                    errors.push({ path: at('fieldKey'), message: `"${action.fieldKey}" can't be set on the ${relation.label.toLowerCase()} by a workflow.` });
                    return;
                }
                try {
                    out.push({ ...action, relation: relation.key, fieldKey: field.fieldKey, value: normalizeMassValue(field, action.value ?? null, ctx.configs, today) });
                } catch (err) {
                    errors.push({ path: at('value'), message: err instanceof HttpError ? err.message : 'This value is not valid for the field.' });
                }
                return;
            }
            case 'assign': {
                if (!ownerSettable(ctx.module)) {
                    errors.push({ path: at('type'), message: info.ownerFromParent ? `A ${info.singular}'s owner is its opportunity's: change it there.` : `${plural(ctx.module)} have no owner to assign.` });
                    return;
                }
                if (action.mode === 'roundRobin') {
                    const missing = action.users.filter((u) => !activeUser(u));
                    if (action.users.length < 2) errors.push({ path: at('users'), message: 'Pick at least two people to take turns.' });
                    else if (missing.length) errors.push({ path: at('users'), message: `Not active users: ${missing.slice(0, 5).join(', ')}.` });
                    else out.push({ ...action, username: '', users: action.users.map((u) => activeUser(u) as string), relation: null });
                    return;
                }
                if (action.mode === 'relatedOwner') {
                    const relation = conditionRelations(ctx.module).find((r) => r.key === action.relation && WORKFLOW_MODULE_INFO[r.module as WorkflowModule].hasOwner);
                    if (!relation) errors.push({ path: at('relation'), message: 'Pick whose owner gets the record.' });
                    else out.push({ ...action, username: '', users: [], relation: relation.key });
                    return;
                }
                const username = activeUser(action.username);
                if (!username) errors.push({ path: at('username'), message: action.username ? `"${action.username}" is not an active user.` : 'Pick the person.' });
                else out.push({ ...action, username, users: [], relation: null });
                return;
            }
            case 'addNote': {
                if (!(ACTIVITY_RELATED_MODULES as readonly string[]).includes(ctx.module)) {
                    errors.push({ path: at('type'), message: `Notes can't be added to ${info.plural}.` });
                    return;
                }
                errors.push(...mergeErrors(at('text'), action.text, ctx));
                out.push(action);
                return;
            }
            case 'wait':
                out.push(action);
                return;
            case 'createRecord': {
                errors.push(...createRecordProblems(action, ctx.configs, ctx.module, info.hasOwner, at));
                action.fields.forEach((f, j) => errors.push(...mergeErrors(at('fields', String(j), 'value'), f.value, ctx)));
                // An opportunity's products are priced from the catalog: each must be Active with an MRP and a Tax Rate.
                action.products.forEach((p, j) => {
                    const problem = catalogProductProblem(products.get(p.productId));
                    if (problem) errors.push({ path: at('products', String(j), 'productId'), message: problem });
                });
                out.push({ ...action, fields: action.fields.map((f) => (f.days === null ? { ...f } : { ...f, value: '' })) });
                return;
            }
            case 'createActivity': {
                if (!(ACTIVITY_RELATED_MODULES as readonly string[]).includes(ctx.module)) {
                    errors.push({ path: at('type'), message: `Activities can't be linked to ${info.plural}.` });
                    return;
                }
                const type = activityTypes.find((t) => t.value.toLowerCase() === action.activityType.toLowerCase());
                if (!type) errors.push({ path: at('activityType'), message: `"${action.activityType}" is not an activity type.` });
                if (action.assignTo === 'owner' && !info.hasOwner) errors.push({ path: at('assignTo'), message: 'Pick the person the activity is for.' });
                let username: string | null = null;
                if (action.assignTo === 'user') {
                    username = action.username ? activeUser(action.username) : null;
                    if (!username) errors.push({ path: at('username'), message: action.username ? `"${action.username}" is not an active user.` : 'Pick the person the activity is for.' });
                }
                errors.push(...mergeErrors(at('subject'), action.subject, ctx), ...mergeErrors(at('remarks'), action.remarks, ctx));
                if (type) out.push({ ...action, activityType: type.value, username });
                return;
            }
            case 'sendEmail': {
                if (action.customer && !(CUSTOMER_EMAIL_MODULES as readonly string[]).includes(ctx.module)) {
                    errors.push({ path: at('customer'), message: `${plural(ctx.module)} have no customer email to send to.` });
                    return;
                }
                const template = templateById.get(action.templateId);
                if (!template || !template.shared) errors.push({ path: at('templateId'), message: 'Pick a shared email template (a workflow can’t use someone’s personal template).' });
                else if (template.module !== 'general' && template.module !== ctx.module) errors.push({ path: at('templateId'), message: 'This template is for another module.' });
                const owner = action.owner && info.hasOwner;
                const manager = action.manager && info.hasOwner;
                const missingUsers = action.users.filter((u) => !activeUser(u));
                if (missingUsers.length) errors.push({ path: at('users'), message: `Not active users: ${missingUsers.slice(0, 5).join(', ')}.` });
                if (action.roleIds.some((id) => !roleSet.has(id))) errors.push({ path: at('roleIds'), message: 'A role no longer exists. Reload and pick again.' });
                if (!action.customer && !owner && !manager && !action.users.length && !action.roleIds.length && !action.addresses.length) {
                    errors.push({ path: at('customer'), message: 'Pick who gets the email.' });
                }
                out.push({ ...action, owner, manager, fromOwner: action.fromOwner && info.hasOwner, users: action.users.map((u) => activeUser(u) ?? u) });
                return;
            }
            case 'notify': {
                const owner = action.owner && info.hasOwner;
                const manager = action.manager && info.hasOwner;
                const missingUsers = action.users.filter((u) => !activeUser(u));
                if (missingUsers.length) errors.push({ path: at('users'), message: `Not active users: ${missingUsers.slice(0, 5).join(', ')}.` });
                if (action.roleIds.some((id) => !roleSet.has(id))) errors.push({ path: at('roleIds'), message: 'A role no longer exists. Reload and pick again.' });
                if (!owner && !manager && action.users.length === 0 && action.roleIds.length === 0) errors.push({ path: at('owner'), message: 'Pick who gets the notification.' });
                errors.push(...mergeErrors(at('title'), action.title, ctx), ...mergeErrors(at('message'), action.message, ctx));
                out.push({ ...action, owner, manager, users: action.users.map((u) => activeUser(u) ?? u) });
                return;
            }
            case 'webhook': {
                const problem = webhookUrlProblem(action.url);
                if (problem) errors.push({ path: at('url'), message: problem });
                const reserved = action.headers.find((h) => RESERVED_HEADERS.has(h.name.toLowerCase()));
                if (reserved) errors.push({ path: at('headers'), message: `The CRM sets ${reserved.name} itself.` });
                errors.push(...mergeErrors(at('body'), action.body, ctx));
                // A signed call keeps its secret (signing id and key) until "New secret" clears it; a new one is made here.
                let signing = { signingId: null as string | null, signingKid: null as string | null };
                if (action.signed) {
                    if (action.signingId && secretBox.hasKey(action.signingKid)) signing = { signingId: action.signingId, signingKid: action.signingKid };
                    else if (secretBox.ready()) signing = { signingId: randomBytes(12).toString('base64url'), signingKid: secretBox.activeKid() };
                    else errors.push({ path: at('signed'), message: "Signed calls need the server's encryption key (INTEGRATIONS_ENCRYPTION_KEY)." });
                }
                if (!problem) out.push({ ...action, url: new URL(action.url).toString(), ...signing });
                return;
            }
            default: {
                const unknown: never = action;
                errors.push({ path: at('type'), message: `Unknown action: ${(unknown as { type: string }).type}.` });
            }
        }
    });
    if (errors.length) throw invalid(errors);
    return out;
}

/** Actions a deleted record can't take (it is in the recycle bin: nothing writes to it or emails from it). */
function deletedActionErrors(trigger: WorkflowTrigger, actions: readonly WorkflowAction[], list: ActionList): ApiFieldError[] {
    if (trigger.type !== 'deleted') return [];
    return actions.flatMap((a, i) =>
        (DELETED_RECORD_ACTIONS as readonly string[]).includes(a.type)
            ? []
            : [{ path: [list, String(i), 'type'], message: 'A deleted record can only send an alert or call a web address.' }],
    );
}

/** A Wait needs an action after it, and two Waits in a row are one longer Wait. */
function waitErrors(actions: readonly WorkflowAction[], list: ActionList): ApiFieldError[] {
    return actions.flatMap((a, i) => {
        if (a.type !== 'wait') return [];
        if (i === actions.length - 1) return [{ path: [list, String(i), 'type'], message: 'Add the actions to run after the wait.' }];
        if (actions[i + 1].type === 'wait') return [{ path: [list, String(i + 1), 'type'], message: 'Two waits in a row: make the first one longer instead.' }];
        return [];
    });
}

/**
 * A scheduled rule picks its records in the database, so its conditions must be ones a list filter can test (the
 * report builder's rule, RPT-05). The "changed" tests never can: a schedule has no previous version.
 */
async function scheduleConditionErrors(trigger: WorkflowTrigger, module: WorkflowModule, conditions: ConditionGroup): Promise<ApiFieldError[]> {
    if (trigger.type !== 'schedule' || conditions.conditions.length === 0) return [];
    const extra = [...conditionKeys(conditions)].filter(isExtraField);
    if (extra.length) {
        return [{ path: ['conditions'], message: 'A scheduled rule can only test the record’s own fields, not related records or the change that was made.' }];
    }
    const problems = await WORKFLOW_RUNTIME[module].queries.conditionProblems({ conditions }, WORKFLOW_ACTOR);
    return problems.map((p) => ({ path: ['conditions', ...p.path.map(String)], message: p.message }));
}

/** A rule's body checked against its module. Returns the definition as it will be stored. */
export async function checkedRule(db: Db, module: WorkflowModule, body: RuleDraftInput, ctx?: RuleContext): Promise<Omit<WorkflowRuleDef, 'id'>> {
    const context = ctx ?? (await ruleContext(module));
    const triggerProblems = triggerErrors(body.trigger, context);
    if (triggerProblems.length) throw invalid(triggerProblems);
    assertValidConditions(body.conditions, context.fields);
    const scheduleProblems = await scheduleConditionErrors(body.trigger, module, body.conditions);
    if (scheduleProblems.length) throw invalid(scheduleProblems);
    const elseList = body.elseActions as WorkflowAction[];
    const flowProblems = [
        ...deletedActionErrors(body.trigger, body.actions as WorkflowAction[], 'actions'),
        ...deletedActionErrors(body.trigger, elseList, 'elseActions'),
        ...waitErrors(body.actions as WorkflowAction[], 'actions'),
        ...waitErrors(elseList, 'elseActions'),
        ...(body.trigger.type === 'schedule' && elseList.length
            ? [{ path: ['elseActions'], message: 'A scheduled rule only runs on records that meet its conditions, so it has no "Otherwise".' }]
            : []),
    ];
    if (flowProblems.length) throw invalid(flowProblems);
    const actions = await checkedActions(db, body.actions as WorkflowAction[], context, 'actions');
    const elseActions = elseList.length ? await checkedActions(db, elseList, context, 'elseActions') : [];
    return {
        module,
        name: body.name,
        description: body.description,
        isActive: body.isActive,
        trigger: body.trigger,
        conditions: body.conditions,
        actions,
        elseActions,
        stopLater: body.stopLater,
        // A date rule runs once per record and date anyway; "once" then means once per record ever.
        runOnce: body.runOnce,
        dailyCap: body.dailyCap,
        logSkipped: body.logSkipped,
    };
}

const ruleData = (def: Omit<WorkflowRuleDef, 'id'>) => ({
    name: def.name,
    description: def.description,
    isActive: def.isActive,
    ...triggerColumns(def.trigger),
    conditionsJson: JSON.stringify(def.conditions),
    actionsJson: JSON.stringify(def.actions),
    elseActionsJson: def.elseActions.length ? JSON.stringify(def.elseActions) : null,
    stopLater: def.stopLater,
    runOnce: def.runOnce,
    dailyCap: def.dailyCap,
    logSkipped: def.logSkipped,
});

export const workflowRulesService = {
    /** The module's rules, in order: an admin's own and the built-in ones (`builtIn` set). */
    async list(module: WorkflowModule): Promise<WorkflowRuleDto[]> {
        await ensureBuiltInRules(module);
        const rows = (await prisma.workflowRule.findMany({ where: { module }, orderBy: ORDER })) as WorkflowRuleRow[];
        return Promise.all(rows.map((row) => ruleDto(prisma, row)));
    },

    async create(body: RuleCreateInput, user: AuthUser): Promise<WorkflowRuleDto> {
        const def = await checkedRule(prisma, body.module, body);
        const row = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [`workflow-rules:${body.module}`]);
            const count = await tx.workflowRule.count({ where: { module: body.module, id: { notIn: [...IN_SAVE_RULE_IDS] } } });
            if (count >= MAX_RULES_PER_MODULE) {
                throw new HttpError(`A module can have at most ${MAX_RULES_PER_MODULE} workflow rules. Delete one first.`, StatusCodes.CONFLICT, { code: 'WORKFLOW_RULE_LIMIT' });
            }
            const last = await tx.workflowRule.aggregate({ where: { module: body.module }, _max: { sortOrder: true } });
            const created = (await tx.workflowRule.create({
                data: { module: body.module, sortOrder: (last._max.sortOrder ?? 0) + 1, ...ruleData(def), createdBy: user.username },
            })) as WorkflowRuleRow;
            await auditService.record(tx, {
                entityType: 'WorkflowRule',
                entityId: created.id,
                action: 'CREATE',
                changedBy: user.username,
                changes: { module: created.module, ...auditSnapshot(toRuleDef(created)) },
            });
            return created;
        });
        return toRuleDto(row);
    },

    async update(id: string, body: RuleUpdateInput, user: AuthUser): Promise<WorkflowRuleDto> {
        const before = (await prisma.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null;
        if (!before) throw HttpError.notFound('Rule not found');
        if (builtInRuleById(id)) throw builtInOnly('changed like a rule of your own');
        if (before.updatedAt.getTime() !== new Date(body.updatedAt).getTime()) throw stale();
        const def = await checkedRule(prisma, before.module as WorkflowModule, body);
        return this.write(before, ruleData(def), user);
    },

    /**
     * A built-in rule (CRM-642): on / off, the conditions that narrow it (the record's own fields: it runs inside the
     * save) and its settings. Its trigger and step stay as shipped.
     */
    async updateBuiltIn(id: string, body: BuiltInRuleUpdateInput, user: AuthUser): Promise<WorkflowRuleDto> {
        const info = builtInRuleById(id);
        const before = info ? ((await prisma.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null) : null;
        if (!info || !before) throw HttpError.notFound('Rule not found');
        if (before.updatedAt.getTime() !== new Date(body.updatedAt).getTime()) throw stale();
        assertValidConditions(body.conditions, await conditionFieldsFor(info.module as FormModuleKey));
        const settingsJson = await checkedBuiltInSettings(prisma, info, body.settings);
        return this.write(before, { isActive: body.isActive, conditionsJson: JSON.stringify(body.conditions), settingsJson }, user);
    },

    /** "Reset to built-in": the rule as shipped (on, no conditions, the built-in settings). */
    async resetBuiltIn(id: string, updatedAt: string, user: AuthUser): Promise<WorkflowRuleDto> {
        const info = builtInRuleById(id);
        const before = info ? ((await prisma.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null) : null;
        if (!info || !before) throw HttpError.notFound('Rule not found');
        if (before.updatedAt.getTime() !== new Date(updatedAt).getTime()) throw stale();
        return this.write(before, builtInRuleData(info), user);
    },

    /**
     * "Copy" (CRM-637): a new rule like this one, turned off, at the end, named "Copy of …". It is checked like a new
     * rule (what no longer exists is reported), and a signed webhook gets a secret of its own.
     */
    async copy(id: string, user: AuthUser): Promise<WorkflowRuleDto> {
        const row = (await prisma.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null;
        if (!row) throw HttpError.notFound('Rule not found');
        if (builtInRuleById(id)) throw builtInOnly('copied');
        const def = toRuleDef(row);
        const ownSecret = (a: WorkflowAction): WorkflowAction => (a.type === 'webhook' ? { ...a, signingId: null, signingKid: null } : a);
        return this.create(
            {
                module: def.module,
                name: copyNameOf(def.name),
                description: def.description,
                isActive: false,
                trigger: def.trigger,
                conditions: def.conditions,
                actions: def.actions.map(ownSecret),
                elseActions: def.elseActions.map(ownSecret),
                stopLater: def.stopLater,
                runOnce: def.runOnce,
                dailyCap: def.dailyCap,
                logSkipped: def.logSkipped,
            } as RuleCreateInput,
            user,
        );
    },

    /** The list's on / off switch: no other check (a rule that was valid when saved stays so). */
    async setActive(id: string, isActive: boolean, updatedAt: string, user: AuthUser): Promise<WorkflowRuleDto> {
        const before = (await prisma.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null;
        if (!before) throw HttpError.notFound('Rule not found');
        if (before.updatedAt.getTime() !== new Date(updatedAt).getTime()) throw stale();
        return this.write(before, { isActive }, user);
    },

    async write(before: WorkflowRuleRow, data: Partial<ReturnType<typeof ruleData>> & { settingsJson?: string | null }, user: AuthUser): Promise<WorkflowRuleDto> {
        const row = await runInTransaction(async (tx) => {
            const done = await tx.workflowRule.updateMany({ where: { id: before.id, updatedAt: unchangedSince(before.updatedAt) }, data: { ...data, updatedAt: new Date(), updatedBy: user.username } });
            if (done.count === 0) throw stale();
            const after = (await tx.workflowRule.findUnique({ where: { id: before.id } })) as WorkflowRuleRow;
            const prev = toRuleDef(before);
            const next = toRuleDef(after);
            // The once-markers start afresh when "Runs once" or the trigger changes (a date rule: only its date field).
            if (editResetsRunMarkers(prev, next)) {
                await tx.workflowFire.deleteMany({ where: { ruleId: before.id } });
            }
            // A round robin starts again from its first person, and paused runs are dropped (their next action may be
            // another one now), when the actions change; paused runs also go when the rule is turned off.
            if (JSON.stringify([prev.actions, prev.elseActions]) !== JSON.stringify([next.actions, next.elseActions])) {
                await tx.workflowCursor.deleteMany({ where: { ruleId: before.id } });
                await tx.workflowWait.deleteMany({ where: { ruleId: before.id } });
            } else if (!next.isActive) {
                await tx.workflowWait.deleteMany({ where: { ruleId: before.id } });
            }
            const settings = (r: WorkflowRuleRow) => (r.settingsJson ? { settings: parseJson<unknown>(r.settingsJson, null) } : {});
            const changes = diffRecords({ ...auditSnapshot(prev), ...settings(before) }, { ...auditSnapshot(next), ...settings(after) });
            if (Object.keys(changes).length > 0) {
                const action = Object.keys(changes).length === 1 && changes.isActive ? 'STATUS_CHANGE' : 'UPDATE';
                await auditService.record(tx, { entityType: 'WorkflowRule', entityId: before.id, action, changedBy: user.username, changes });
            }
            return after;
        });
        return ruleDto(prisma, row);
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        if (builtInRuleById(id)) throw builtInOnly('deleted');
        await runInTransaction(async (tx) => {
            const row = (await tx.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null;
            if (!row) throw HttpError.notFound('Rule not found');
            await tx.workflowRule.delete({ where: { id } });
            await auditService.record(tx, {
                entityType: 'WorkflowRule',
                entityId: id,
                action: 'DELETE',
                changedBy: user.username,
                changes: { module: row.module, ...auditSnapshot(toRuleDef(row)) },
            });
        });
    },

    /** New order of the module's own rules: `ids` must be exactly those (built-in rules have no order). */
    async reorder(module: WorkflowModule, ids: string[], user: AuthUser): Promise<WorkflowRuleDto[]> {
        await runInTransaction(async (tx) => {
            await acquireLocks(tx, [`workflow-rules:${module}`]);
            const rows = (await tx.workflowRule.findMany({ where: { module, id: { notIn: [...IN_SAVE_RULE_IDS] } }, orderBy: ORDER })) as WorkflowRuleRow[];
            const known = new Set(rows.map((r) => r.id));
            if (ids.length !== rows.length || new Set(ids).size !== rows.length || ids.some((id) => !known.has(id))) {
                throw new HttpError('The rules changed while you were ordering them. Reload and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
            }
            const before = rows.map((r) => r.name);
            for (const [i, id] of ids.entries()) {
                const row = rows.find((r) => r.id === id) as WorkflowRuleRow;
                if (row.sortOrder !== i + 1) await tx.workflowRule.updateMany({ where: { id }, data: { sortOrder: i + 1 } });
            }
            const after = ids.map((id) => (rows.find((r) => r.id === id) as WorkflowRuleRow).name);
            if (before.join('\u0000') !== after.join('\u0000')) {
                await auditService.record(tx, {
                    entityType: 'WorkflowRule',
                    entityId: module,
                    action: 'UPDATE',
                    changedBy: user.username,
                    changes: { name: `Rule order (${module})`, order: { from: before, to: after } },
                });
            }
        });
        return this.list(module);
    },
};
