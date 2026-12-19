import { ownerSettable, recordsDeletable, WORKFLOW_MODULE_INFO, WORKFLOW_RUNTIME } from './workflow.modules.js';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { StatusCodes } from 'http-status-codes';
import { secretBox } from '../../services/secretBox.js';
import { HttpError } from '../../utils/httpError.js';
import { ACTIVITY_RELATED_MODULES } from '../activities/activity.schedule.js';
import type { ConditionField, RuleResult } from '../conditions/core/conditions.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { CUSTOMER_EMAIL_MODULES } from '../customer-emails/customerEmail.constants.js';
import { massSettableFields, ownerLabelOf, type MassFieldDto } from '../mass-actions/massAction.fields.js';
import { recordLabel } from '../mass-actions/massAction.runner.js';
import {
    MANUAL_TRIGGER,
    MAX_MANUAL_RECORDS,
    MAX_PENDING_WAITS,
    QUEUED_RUN,
    SIGNING_KEY_MISSING,
    WORKFLOW_ACTOR,
    WORKFLOW_ENGINE,
    type RunBranch,
    type RunOutcome,
    type WorkflowModule,
} from './workflow.constants.js';
import { createTargets, type CreateTarget } from './workflow.create.js';
import { webhookSigningSecret } from './workflow.webhook.js';
import { branchActions, parseRunDetail, type ActionResult, type WorkflowRuleDef, type WorkflowRunDetail } from './workflow.core.js';
import { loadWorkflowRecord, runRule } from './workflow.engine.js';
import { conditionKeys, conditionRelations, isExtraField, workflowConditionFields } from './workflow.context.js';
import { activityTypesOf, checkedRule, ruleContext, toRuleDef, type WorkflowRuleRow } from './workflow.rules.js';
import { workflowTemplates, type WorkflowTemplate } from './workflow.templates.js';
import { builtInRuleById } from './workflow.builtIn.js';
import type { RunBodyInput, runListQuerySchema, testBodySchema } from './workflow.validator.js';

/** Admin › Automation › Workflows (AUT-01): what the rule editor offers, "Test on a record" and the run log. */

export interface WorkflowOptions {
    /** Fields conditions, "field changed" and date triggers can use. */
    fields: ConditionField[];
    /** Fields "Set a field" may set (the Mass Update rules). */
    settableFields: MassFieldDto[];
    /** The owner field's label ("Assigned To"), null when the module has none (products). */
    ownerLabel: string | null;
    /** Whether a rule may change the owner ("Owner changed", "Change the owner"): not a sub-opportunity's (CRM-640). */
    ownerSettable: boolean;
    /** Whether its records can be deleted ("Deleted", "Restored"): sub-opportunities never are. */
    deletable: boolean;
    /** Activity types "Create an activity" offers; empty when the module's records can't have activities. */
    activityTypes: { value: string; label: string }[];
    /** Shared customer email templates of the module (and general ones). */
    emailTemplates: { id: string; name: string; module: string }[];
    /** Whether "Send an email" can go to the record's customer (the customer email modules, COM-01). */
    customerEmail: boolean;
    /** Whether "Add a note" can file a note on the module's records. */
    notes: boolean;
    /** The record's organization / contact / opportunity: what "Update a related record" and "its owner" can reach (CRM-632). */
    relations: { key: string; label: string; module: string; hasOwner: boolean; settableFields: MassFieldDto[] }[];
    roles: { id: number; name: string }[];
    /** What "Create a record" can make, with each module's form fields (CRM-635). */
    createTargets: CreateTarget[];
    /** Whether webhooks can be signed (the server has its encryption key, INTEGRATIONS_ENCRYPTION_KEY). */
    signing: boolean;
}

export interface WorkflowTestResult {
    record: { id: string; label: string };
    matched: boolean;
    conditions: RuleResult[];
    /** The branch that would run: the actions, "Otherwise", or none. */
    branch: RunBranch | null;
    /** What each action of that branch would do (null: none would run). */
    actions: ActionResult[] | null;
}

export interface WorkflowRunDto {
    id: string;
    at: string;
    module: string;
    entityId: string;
    ruleId: string | null;
    ruleName: string | null;
    outcome: string;
    result: string | null;
    detail: WorkflowRunDetail;
}

/** Run workflow (CRM-637): one record runs at once and answers what happened; more are queued. */
export interface WorkflowManualRunResult {
    /** Records queued (0 when one record ran at once). */
    queued: number;
    /** Records of the selection already waiting for this rule, not queued again. */
    alreadyQueued: number;
    /** The one record's run. */
    result: {
        record: { id: string; label: string };
        matched: boolean;
        conditions: RuleResult[];
        branch: RunBranch | null;
        /** `once`: the rule runs once per record and already ran on it. */
        held: 'once' | 'capped' | null;
        outcome: RunOutcome | null;
        actions: ActionResult[] | null;
    } | null;
}

/** "Run on existing records": how many records meet the rule's conditions now (up to MAX_MANUAL_RECORDS). */
export interface WorkflowMatchingResult {
    count: number;
    /** More than MAX_MANUAL_RECORDS meet them: only the first that many would run. */
    more: boolean;
}

/** A new run key per manual run, so its emails and alerts are never taken for another run's. */
const manualRunKey = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A rule someone may run now: an active rule of the module that isn't for deleted records. */
async function runnableRule(module: WorkflowModule, ruleId: string): Promise<WorkflowRuleDef> {
    const row = (await prisma.workflowRule.findUnique({ where: { id: ruleId } })) as WorkflowRuleRow | null;
    if (!row || row.module !== module) throw HttpError.notFound('Rule not found');
    if (builtInRuleById(row.id)) {
        throw new HttpError('A built-in rule runs inside the save of its records, so it can’t be run by hand.', StatusCodes.CONFLICT, { code: 'WORKFLOW_RULE_BUILT_IN' });
    }
    if (!row.isActive) throw new HttpError('This rule is off. Turn it on to run it.', StatusCodes.CONFLICT, { code: 'WORKFLOW_RULE_OFF' });
    const rule = toRuleDef(row);
    if (rule.trigger.type === 'deleted') {
        throw new HttpError('This rule runs on deleted records only, so it can’t be run on records in the list.', StatusCodes.CONFLICT, { code: 'WORKFLOW_RULE_DELETED_ONLY' });
    }
    return rule;
}

/** The rule's records now, picked in the database from its conditions (which must be ones a list filter can test). */
async function matchingIds(rule: WorkflowRuleDef, take: number): Promise<string[]> {
    const keys = [...conditionKeys(rule.conditions)];
    const problems = keys.some(isExtraField)
        ? [{ message: 'Its conditions test related records or the change that was made, which existing records don’t have.' }]
        : await WORKFLOW_RUNTIME[rule.module].queries.conditionProblems({ conditions: rule.conditions }, WORKFLOW_ACTOR);
    if (problems.length) {
        throw new HttpError(`This rule can’t pick its records: ${problems[0].message} Select the records in the list and use Bulk action › Run workflow instead.`, StatusCodes.CONFLICT, {
            code: 'WORKFLOW_CONDITIONS_NOT_LISTABLE',
        });
    }
    return WORKFLOW_RUNTIME[rule.module].queries.conditionSelection(rule.conditions, WORKFLOW_ACTOR, take);
}

/** Queues the rule on the records (skipping those already waiting for it); runs start within seconds, in turn. */
async function queueRuns(rule: WorkflowRuleDef, ids: readonly string[], user: AuthUser): Promise<{ queued: number; alreadyQueued: number }> {
    const waiting = new Set<string>();
    for (let i = 0; i < ids.length; i += 1000) {
        const rows = await prisma.workflowWait.findMany({ where: { ruleId: rule.id, branch: QUEUED_RUN, entityId: { in: ids.slice(i, i + 1000) } }, select: { entityId: true } });
        rows.forEach((r) => waiting.add(r.entityId));
    }
    const fresh = ids.filter((id) => !waiting.has(id));
    const pending = await prisma.workflowWait.count({ where: { ruleId: rule.id } });
    if (pending + fresh.length > MAX_PENDING_WAITS) {
        throw new HttpError(
            `This rule already has ${pending.toLocaleString('en-IN')} runs waiting; it can hold ${MAX_PENDING_WAITS.toLocaleString('en-IN')}. Try again when they have run.`,
            StatusCodes.CONFLICT,
            { code: 'WORKFLOW_QUEUE_FULL' },
        );
    }
    const runKey = manualRunKey();
    const resumeAt = new Date();
    // 10 columns a row: 200 rows stay under SQL Server's 2,100 parameters.
    for (let i = 0; i < fresh.length; i += 200) {
        await prisma.workflowWait.createMany({
            data: fresh.slice(i, i + 200).map((entityId) => ({
                ruleId: rule.id,
                entityId,
                branch: QUEUED_RUN,
                nextAction: 0,
                resumeAt,
                recheck: false,
                runKey,
                trigger: MANUAL_TRIGGER,
                depth: 1,
                startedBy: user.username,
            })),
        });
    }
    return { queued: fresh.length, alreadyQueued: ids.length - fresh.length };
}

/** A record of the module by id or by its number (`LD-1004`); 404 when there's none. */
async function findRecord(module: WorkflowModule, ref: string): Promise<{ id: string; record: Record<string, unknown> }> {
    const byId = await loadWorkflowRecord(module, ref);
    if (byId) return { id: ref, record: byId };
    const info = WORKFLOW_MODULE_INFO[module];
    const byCode = WORKFLOW_RUNTIME[module].idByCode;
    if (byCode) {
        const id = await byCode(ref);
        const record = id ? await loadWorkflowRecord(module, id) : null;
        if (id && record) return { id, record };
    } else if (info.codeKey) {
        const { problems, ids } = await WORKFLOW_RUNTIME[module].queries.massSelection({ conditions: { [info.codeKey]: { op: 'equals', value: ref } } }, WORKFLOW_ACTOR, 2);
        if (!problems.length && ids.length === 1) {
            const record = await loadWorkflowRecord(module, ids[0]);
            if (record) return { id: ids[0], record };
        }
    }
    throw HttpError.notFound(`No ${info.singular} "${ref}". Enter its number${info.codeKey ? '' : ' or id'}, or open it and copy it from the address bar.`);
}

export const workflowService = {
    async options(module: WorkflowModule): Promise<WorkflowOptions> {
        const ctx = await ruleContext(module);
        const info = WORKFLOW_MODULE_INFO[module];
        const [templates, roles] = await Promise.all([
            prisma.customerEmailTemplate.findMany({ where: { shared: true, module: { in: ['general', module] } }, select: { id: true, name: true, module: true }, orderBy: { name: 'asc' } }),
            prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        ]);
        const activities = (ACTIVITY_RELATED_MODULES as readonly string[]).includes(module);
        return {
            fields: ctx.fields,
            settableFields: massSettableFields(module, ctx.configs),
            ownerLabel: ownerLabelOf(module, ctx.configs, info.hasOwner),
            ownerSettable: ownerSettable(module),
            deletable: recordsDeletable(module),
            activityTypes: activities ? activityTypesOf(ctx.configs) : [],
            emailTemplates: templates,
            customerEmail: (CUSTOMER_EMAIL_MODULES as readonly string[]).includes(module),
            notes: activities,
            relations: conditionRelations(module).map((rel) => ({
                key: rel.key,
                label: rel.label,
                module: rel.module,
                hasOwner: WORKFLOW_MODULE_INFO[rel.module as WorkflowModule].hasOwner,
                settableFields: massSettableFields(rel.module as WorkflowModule, ctx.configs),
            })),
            roles,
            createTargets: createTargets(ctx.configs, module),
            signing: secretBox.ready(),
        };
    },

    /** The signing secret of a saved rule's signed webhook action (`index`), for the receiving system's setup. */
    async signingSecret(id: string, branch: RunBranch, index: number): Promise<{ secret: string }> {
        const row = await prisma.workflowRule.findUnique({ where: { id } });
        if (!row) throw HttpError.notFound('Rule not found');
        const action = branchActions(toRuleDef(row as WorkflowRuleRow), branch)[index];
        if (action?.type !== 'webhook' || !action.signed || !action.signingId) throw HttpError.notFound('This action is not a signed webhook. Save the rule first.');
        if (!secretBox.hasKey(action.signingKid)) throw new HttpError(SIGNING_KEY_MISSING, StatusCodes.CONFLICT, { code: 'SIGNING_KEY_MISSING' });
        return { secret: webhookSigningSecret(secretBox.webhookKey(action.signingKid ?? undefined), action.signingId) };
    },

    /** "Test on a record": the rule (as being edited) on a saved record. Nothing is written or sent. */
    async test(body: z.infer<typeof testBodySchema>, user: AuthUser): Promise<WorkflowTestResult> {
        const ctx = await ruleContext(body.module);
        const def = await checkedRule(prisma, body.module, body.rule, ctx);
        const { id, record } = await findRecord(body.module, body.record);
        const report = await runRule({
            rule: { ...def, id: 'test' },
            recordId: id,
            record,
            trigger: 'test',
            runKey: `test:${user.username}`,
            depth: 1,
            dryRun: true,
            fields: ctx.fields,
            configs: ctx.configs,
        });
        return { record: { id, label: recordLabel(WORKFLOW_MODULE_INFO[body.module], id, record) }, matched: report.matched, conditions: report.conditions, branch: report.branch, actions: report.actions };
    },

    /** The run log of a module (one rule's with `ruleId`), newest first. */
    async runs(query: z.infer<typeof runListQuerySchema>): Promise<{ items: WorkflowRunDto[]; nextCursor: string | null }> {
        const rows = await prisma.ruleRun.findMany({
            where: {
                engine: WORKFLOW_ENGINE,
                module: query.module,
                ...(query.ruleId ? { ruleId: query.ruleId } : {}),
                ...(query.outcome ? { outcome: query.outcome } : {}),
                ...(query.cursor ? { id: { lt: BigInt(query.cursor) } } : {}),
            },
            orderBy: { id: 'desc' },
            take: query.limit + 1,
        });
        const page = rows.slice(0, query.limit);
        return {
            items: page.map((r) => ({
                id: r.id.toString(),
                at: r.createdAt.toISOString(),
                module: r.module,
                entityId: r.entityId,
                ruleId: r.ruleId,
                ruleName: r.ruleName,
                outcome: r.outcome,
                result: r.result,
                detail: parseRunDetail(r.detailJson),
            })),
            nextCursor: rows.length > query.limit ? page[page.length - 1].id.toString() : null,
        };
    },

    /** Templates: the module's ready-made rules (CRM-637), as drafts for the editor. */
    async templates(module: WorkflowModule): Promise<WorkflowTemplate[]> {
        const ctx = await ruleContext(module);
        const info = WORKFLOW_MODULE_INFO[module];
        const activities = (ACTIVITY_RELATED_MODULES as readonly string[]).includes(module);
        return workflowTemplates({
            module,
            noun: info.singular,
            plural: info.plural,
            fields: ctx.fields,
            hasOwner: info.hasOwner,
            ownerSettable: ownerSettable(module),
            deletable: recordsDeletable(module),
            activityTypes: activities ? activityTypesOf(ctx.configs) : [],
            createTargets: createTargets(ctx.configs, module),
        });
    },

    /**
     * Run workflow (CRM-637): the rule now on records of its module, as a trigger would run it (conditions, "Otherwise",
     * once per record), but not held by its daily cap. Every run is logged, also when the conditions don't hold. One
     * record runs at once; more are queued and run within seconds, in turn (with the record events worker).
     */
    async run(body: RunBodyInput, user: AuthUser): Promise<WorkflowManualRunResult> {
        const rule = await runnableRule(body.module, body.ruleId);
        if (body.ids.length > 1) return { ...(await queueRuns(rule, body.ids, user)), result: null };
        const id = body.ids[0];
        const record = await loadWorkflowRecord(body.module, id);
        if (!record) throw HttpError.notFound(`This ${WORKFLOW_MODULE_INFO[body.module].singular} no longer exists.`);
        const [fields, configs] = await Promise.all([workflowConditionFields(body.module, WORKFLOW_MODULE_INFO[body.module].hasOwner), formConfigService.getAllConfigs(true)]);
        const report = await runRule({
            rule,
            recordId: id,
            record,
            trigger: MANUAL_TRIGGER,
            runKey: manualRunKey(),
            depth: 1,
            change: { actor: user.username, source: 'UI', requestId: null },
            startedBy: user.username,
            fields,
            configs,
        });
        return {
            queued: 0,
            alreadyQueued: 0,
            result: {
                record: { id, label: recordLabel(WORKFLOW_MODULE_INFO[body.module], id, report.record) },
                matched: report.matched,
                conditions: report.conditions,
                branch: report.branch,
                held: report.held,
                outcome: report.outcome,
                actions: report.actions,
            },
        };
    },

    /** "Run on existing records": how many of the module's records meet the rule's conditions now. */
    async matching(id: string): Promise<WorkflowMatchingResult> {
        const row = (await prisma.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null;
        if (!row) throw HttpError.notFound('Rule not found');
        const rule = await runnableRule(row.module as WorkflowModule, id);
        const ids = await matchingIds(rule, MAX_MANUAL_RECORDS + 1);
        return { count: Math.min(ids.length, MAX_MANUAL_RECORDS), more: ids.length > MAX_MANUAL_RECORDS };
    },

    /** "Run on existing records": queues the rule on every record that meets its conditions now (the first MAX_MANUAL_RECORDS). */
    async runExisting(id: string, user: AuthUser): Promise<WorkflowManualRunResult> {
        const row = (await prisma.workflowRule.findUnique({ where: { id } })) as WorkflowRuleRow | null;
        if (!row) throw HttpError.notFound('Rule not found');
        const rule = await runnableRule(row.module as WorkflowModule, id);
        const ids = await matchingIds(rule, MAX_MANUAL_RECORDS);
        if (ids.length === 0) return { queued: 0, alreadyQueued: 0, result: null };
        return { ...(await queueRuns(rule, ids, user)), result: null };
    },
};
