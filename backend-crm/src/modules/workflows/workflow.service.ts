import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { StatusCodes } from 'http-status-codes';
import { secretBox } from '../../services/secretBox.js';
import { HttpError } from '../../utils/httpError.js';
import { ACTIVITY_RELATED_MODULES } from '../activities/activity.schedule.js';
import type { ConditionField, RuleResult } from '../conditions/core/conditions.js';
import { CUSTOMER_EMAIL_MODULES } from '../customer-emails/customerEmail.constants.js';
import { massSettableFields, ownerLabelOf, type MassFieldDto } from '../mass-actions/massAction.fields.js';
import { MASS_MODULES } from '../mass-actions/massAction.modules.js';
import { MASS_RUNTIME } from '../mass-actions/massAction.registry.js';
import { recordLabel } from '../mass-actions/massAction.runner.js';
import { SIGNING_KEY_MISSING, WORKFLOW_ACTOR, WORKFLOW_ENGINE, type RunBranch, type WorkflowModule } from './workflow.constants.js';
import { createTargets, type CreateTarget } from './workflow.create.js';
import { webhookSigningSecret } from './workflow.webhook.js';
import { branchActions, type ActionResult, type WorkflowRunDetail } from './workflow.core.js';
import { loadWorkflowRecord, runRule } from './workflow.engine.js';
import { conditionRelations } from './workflow.context.js';
import { activityTypesOf, checkedRule, ruleContext, toRuleDef, type WorkflowRuleRow } from './workflow.rules.js';
import type { runListQuerySchema, testBodySchema } from './workflow.validator.js';

/** Admin › Automation › Workflows (AUT-01): what the rule editor offers, "Test on a record" and the run log. */

export interface WorkflowOptions {
    /** Fields conditions, "field changed" and date triggers can use. */
    fields: ConditionField[];
    /** Fields "Set a field" may set (the Mass Update rules). */
    settableFields: MassFieldDto[];
    /** The owner field's label ("Assigned To"), null when the module has none (products). */
    ownerLabel: string | null;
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

function parseDetail(json: string): WorkflowRunDetail {
    try {
        const raw = JSON.parse(json) as Partial<WorkflowRunDetail>;
        return {
            trigger: String(raw.trigger ?? ''),
            record: String(raw.record ?? ''),
            depth: Number(raw.depth) || 1,
            conditions: Array.isArray(raw.conditions) ? raw.conditions : [],
            actions: Array.isArray(raw.actions) ? raw.actions : [],
            ...(raw.cap ? { cap: Number(raw.cap) } : {}),
        };
    } catch {
        return { trigger: '', record: '', depth: 1, conditions: [], actions: [] };
    }
}

/** A record of the module by id or by its number (`LD-1004`); 404 when there's none. */
async function findRecord(module: WorkflowModule, ref: string): Promise<{ id: string; record: Record<string, unknown> }> {
    const byId = await loadWorkflowRecord(module, ref);
    if (byId) return { id: ref, record: byId };
    const info = MASS_MODULES[module];
    if (info.codeKey) {
        const { problems, ids } = await MASS_RUNTIME[module].queries.massSelection({ conditions: { [info.codeKey]: { op: 'equals', value: ref } } }, WORKFLOW_ACTOR, 2);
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
        const info = MASS_MODULES[module];
        const [templates, roles] = await Promise.all([
            prisma.customerEmailTemplate.findMany({ where: { shared: true, module: { in: ['general', module] } }, select: { id: true, name: true, module: true }, orderBy: { name: 'asc' } }),
            prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        ]);
        const activities = (ACTIVITY_RELATED_MODULES as readonly string[]).includes(module);
        return {
            fields: ctx.fields,
            settableFields: massSettableFields(module, ctx.configs),
            ownerLabel: ownerLabelOf(module, ctx.configs, info.hasOwner),
            activityTypes: activities ? activityTypesOf(ctx.configs) : [],
            emailTemplates: templates,
            customerEmail: (CUSTOMER_EMAIL_MODULES as readonly string[]).includes(module),
            notes: activities,
            relations: conditionRelations(module).map((rel) => ({
                key: rel.key,
                label: rel.label,
                module: rel.module,
                hasOwner: MASS_MODULES[rel.module as WorkflowModule].hasOwner,
                settableFields: massSettableFields(rel.module as WorkflowModule, ctx.configs),
            })),
            roles,
            createTargets: createTargets(ctx.configs),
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
        return { record: { id, label: recordLabel(MASS_MODULES[body.module], id, record) }, matched: report.matched, conditions: report.conditions, branch: report.branch, actions: report.actions };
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
                detail: parseDetail(r.detailJson),
            })),
            nextCursor: rows.length > query.limit ? page[page.length - 1].id.toString() : null,
        };
    },
};
