import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { HttpError } from '../../utils/httpError.js';
import { parseCustomFields } from '../../utils/mappers.js';
import { zonedStartOfDay } from '../../utils/zonedTime.js';
import { businessNow } from '../../validators/notInPast.js';
import { isBusinessDay } from '../business-hours/businessTime.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { conditionRecord, recordValue } from '../conditions/conditionFields.js';
import { businessConditionContext } from '../conditions/conditions.validator.js';
import { evaluateConditions, type ConditionField, type RuleResult } from '../conditions/core/conditions.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { MASS_MODULES } from '../mass-actions/massAction.modules.js';
import { MASS_RUNTIME } from '../mass-actions/massAction.registry.js';
import { recordLabel } from '../mass-actions/massAction.runner.js';
import type { RecordEvent, RecordEventHandler } from '../record-events/recordEvents.handlers.js';
import { runActions } from './workflow.actions.js';
import { DATE_SWEEP_BATCH, SCHEDULE_MAX_RECORDS, WORKFLOW_ACTOR, WORKFLOW_ENGINE, WORKFLOW_MODULES, type RunOutcome, type WorkflowModule } from './workflow.constants.js';
import {
    chainGuard,
    chainRequestId,
    dateRuleDay,
    dateRuleDue,
    previousRecord,
    runOutcome,
    runSummary,
    scheduleRuleDue,
    triggerMatches,
    triggerTypesFor,
    WORKFLOW_EVENT_TYPES,
    type ActionResult,
    type WorkflowRuleDef,
    type WorkflowRunDetail,
} from './workflow.core.js';
import { conditionExtras, conditionKeys, isExtraField, workflowConditionFields, type RunChange } from './workflow.context.js';
import { activeRules, activeTimedRules } from './workflow.rules.js';

/**
 * The workflow engine (AUT-01): runs the rules a record event (F-03), a date or a schedule (CRM-630) sets off. For each rule it tests the
 * conditions on the record as it is now (and, for "changed" tests, as it was before the update), checks the daily cap
 * and the once-markers, runs the actions as the user `workflow` with the chain's request id, and writes a run log row
 * (F-05 RuleRun, engine `workflow`). Rules whose conditions don't hold leave no row.
 */

const isWorkflowModule = (module: string): module is WorkflowModule => (WORKFLOW_MODULES as readonly string[]).includes(module);

const isStatus = (err: unknown, status: number) => err instanceof HttpError && err.statusCode === status;

/** The record as its drawer shows it, with full access; null when it is gone. */
export async function loadWorkflowRecord(module: WorkflowModule, id: string): Promise<Record<string, unknown> | null> {
    try {
        return (await MASS_RUNTIME[module].service.getById(id, WORKFLOW_ACTOR)) as Record<string, unknown>;
    } catch (err) {
        if (isStatus(err, 404)) return null;
        throw err;
    }
}

const asStoredValue = (value: unknown): unknown => {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'bigint') return Number(value);
    // Prisma decimals.
    if (value && typeof value === 'object' && typeof (value as { toNumber?: unknown }).toNumber === 'function') return (value as { toNumber: () => number }).toNumber();
    return value;
};

/**
 * A record in the recycle bin as stored (a "deleted" rule, CRM-630): its table row with the custom fields opened up,
 * since the module's own read refuses deleted records. Null when the row is gone (purged).
 */
export async function loadDeletedRecord(module: WorkflowModule, id: string): Promise<Record<string, unknown> | null> {
    const entity = MASS_MODULES[module].entityType;
    const delegate = (prisma as unknown as Record<string, { findUnique(args: { where: { id: string } }): Promise<Record<string, unknown> | null> }>)[
        `${entity[0].toLowerCase()}${entity.slice(1)}`
    ];
    const row = await delegate.findUnique({ where: { id } });
    if (!row) return null;
    const { customDataJson, ...fields } = row;
    const record: Record<string, unknown> = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, asStoredValue(v)]));
    record.customFields = parseCustomFields(typeof customDataJson === 'string' ? customDataJson : null);
    return record;
}

export interface RuleRunInput {
    rule: WorkflowRuleDef;
    recordId: string;
    record: Record<string, unknown>;
    /** The record before the update (updates only), for "changed" tests. */
    previous?: Record<string, unknown>;
    /** What set it off, for the log: created | updated | fieldChanged | date <day> | test. */
    trigger: string;
    /** Tells this run from another of the same rule and record (the event id, the date). */
    runKey: string;
    /** Date and scheduled rules: the day being handled (the once-marker's key). */
    day?: string;
    /** The record is in the recycle bin (a "deleted" rule). */
    deleted?: boolean;
    /** The change behind an event run (who, how), for the `run.*` conditions; null on date and scheduled runs. */
    change?: RunChange | null;
    depth: number;
    dryRun?: boolean;
    fields: ConditionField[];
    configs: FormConfigsPayload;
    now?: Date;
}

export interface RuleRunReport {
    matched: boolean;
    conditions: RuleResult[];
    /** Set when the rule ran (or would run, in a test). */
    actions: ActionResult[] | null;
    /** Why it didn't run although it matched: `once` (already ran on the record), `capped`. */
    held: 'once' | 'capped' | null;
    outcome: RunOutcome | null;
    /** The record after the actions (changed when an action wrote to it). */
    record: Record<string, unknown>;
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** Runs of the rule since the start of today's business day (capped rows not counted). */
async function runsToday(ruleId: string, now: Date): Promise<{ runs: number; capped: boolean }> {
    const since = zonedStartOfDay(businessNow().slice(0, 10), ENV.BUSINESS_TIMEZONE);
    const [runs, capped] = await Promise.all([
        prisma.ruleRun.count({ where: { engine: WORKFLOW_ENGINE, ruleId, createdAt: { gte: since, lte: now }, outcome: { not: 'capped' } } }),
        prisma.ruleRun.count({ where: { engine: WORKFLOW_ENGINE, ruleId, createdAt: { gte: since }, outcome: 'capped' } }),
    ]);
    return { runs, capped: capped > 0 };
}

async function writeRun(input: RuleRunInput, outcome: RunOutcome, result: string, detail: WorkflowRunDetail): Promise<void> {
    const { rule } = input;
    await prisma.ruleRun.create({
        data: {
            engine: WORKFLOW_ENGINE,
            module: rule.module,
            entityType: MASS_MODULES[rule.module].entityType,
            entityId: input.recordId,
            ruleId: rule.id,
            ruleName: rule.name.slice(0, 120),
            outcome,
            result: result.slice(0, 200),
            detailJson: JSON.stringify(detail),
            trigger: 'JOB',
            actor: WORKFLOW_ACTOR.username,
        },
    });
}

/** Tests one rule on one record and, when it holds, runs its actions (or, in a test, says what they would do). */
export async function runRule(input: RuleRunInput): Promise<RuleRunReport> {
    const { rule } = input;
    const now = input.now ?? new Date();
    const creator = typeof input.record.createdBy === 'string' ? input.record.createdBy : WORKFLOW_ACTOR.username;
    // `run.*` and related record values, read only when the conditions name them (CRM-631).
    const keys = conditionKeys(rule.conditions);
    const extras = [...keys].some(isExtraField)
        ? await conditionExtras({ module: rule.module, record: input.record, keys, change: input.change ?? null, now, load: loadWorkflowRecord })
        : {};
    const current = { ...conditionRecord(input.record, creator, now), ...extras };
    const before = input.previous ? { ...conditionRecord(input.previous, creator, now), ...extras } : undefined;
    const evaluation = evaluateConditions(rule.conditions, current, input.fields, businessConditionContext(recordValue, before));
    const base: RuleRunReport = { matched: evaluation.matched, conditions: evaluation.rules, actions: null, held: null, outcome: null, record: input.record };
    if (!evaluation.matched) return base;
    const label = recordLabel(MASS_MODULES[rule.module], input.recordId, input.record);
    const detail = (actions: ActionResult[], extra: Partial<WorkflowRunDetail> = {}): WorkflowRunDetail => ({
        trigger: input.trigger,
        record: label,
        depth: input.depth,
        conditions: evaluation.rules,
        actions,
        ...extra,
    });

    if (!input.dryRun) {
        const today = await runsToday(rule.id, now);
        if (today.runs >= rule.dailyCap) {
            // One row a day says the cap was reached; later matches that day leave none.
            if (!today.capped) await writeRun(input, 'capped', `Daily limit of ${rule.dailyCap} runs reached`, detail([], { cap: rule.dailyCap }));
            return { ...base, held: 'capped' };
        }
        const key = rule.runOnce ? 'once' : input.day;
        if (key) {
            try {
                await prisma.workflowFire.create({ data: { ruleId: rule.id, entityId: input.recordId, key } });
            } catch (err) {
                if (isUniqueViolation(err)) return { ...base, held: 'once' };
                throw err;
            }
        }
    }

    const run = {
        rule,
        module: rule.module,
        recordId: input.recordId,
        record: { ...input.record },
        configs: input.configs,
        runKey: input.runKey,
        trigger: input.trigger,
        dryRun: Boolean(input.dryRun),
        deleted: Boolean(input.deleted),
    };
    const actions = input.dryRun
        ? await runActions(run)
        : await runWithAuditOrigin({ source: 'JOB', route: 'job:workflow', requestId: chainRequestId(input.depth, rule.id) }, () => runActions(run));
    const outcome = runOutcome(actions);
    if (!input.dryRun) await writeRun(input, outcome, runSummary(actions), detail(actions));
    return { ...base, actions, outcome, record: run.record };
}

// ── Record events ────────────────────────────────────────────────────────────

/** The rules a record event sets off, run in order on the record. */
export async function handleWorkflowEvent(event: RecordEvent): Promise<void> {
    if (!isWorkflowModule(event.module)) return;
    const candidates = (await activeRules(prisma, event.module, triggerTypesFor(event.type))).filter((rule) => triggerMatches(rule.trigger, event));
    const { rules, depth } = chainGuard(candidates, event.requestId);
    if (rules.length === 0) {
        if (candidates.length > 0 && depth > 1) logger.debug({ eventId: event.id, depth }, 'Workflow chain stopped');
        return;
    }
    const deleted = event.type === 'deleted';
    let record = deleted ? await loadDeletedRecord(event.module, event.entityId) : await loadWorkflowRecord(event.module, event.entityId);
    if (!record) return;
    const [fields, configs] = await Promise.all([workflowConditionFields(event.module, MASS_MODULES[event.module].hasOwner), formConfigService.getAllConfigs(true)]);
    const change: RunChange = { actor: event.actor, source: event.source, requestId: event.requestId };
    const previous = event.type === 'updated' ? previousRecord(record, event.changes) : undefined;
    for (const rule of rules) {
        const report = await runRule({
            rule,
            recordId: event.entityId,
            record,
            previous,
            trigger: event.type !== 'updated' ? event.type : rule.trigger.type === 'fieldChanged' || rule.trigger.type === 'ownerChanged' ? rule.trigger.type : 'updated',
            runKey: `e${event.id}`,
            depth,
            deleted,
            change,
            fields,
            configs,
        });
        record = report.record;
    }
}

/** The record events handler (registered by the `crm-events` worker). */
export const workflowRecordEventHandler: RecordEventHandler = {
    name: 'workflows',
    accepts: (event) => WORKFLOW_EVENT_TYPES.includes(event.type) && isWorkflowModule(event.module),
    handle: handleWorkflowEvent,
};

// ── Date and scheduled rules ─────────────────────────────────────────────────

/** Ids of the module's live records whose `field` falls on `day` (through the list engine, like the Filter dialog). */
async function recordsOnDay(module: WorkflowModule, field: string, day: string): Promise<string[] | null> {
    const { problems, ids } = await MASS_RUNTIME[module].queries.massSelection({ conditions: { [field]: { op: 'between', value: day, value2: day } } }, WORKFLOW_ACTOR, 10_000);
    return problems.length ? null : ids;
}

export interface TimedSweepResult {
    rules: number;
    runs: number;
    failed: number;
}

/**
 * The date and scheduled rules' sweep (every 15 minutes on the `crm-events` queue). A date rule whose hour has come
 * takes the records whose date is `days` before / after today; a scheduled rule on its day, from its hour, takes the
 * records that meet its conditions (picked in the database). Each runs once per record and day (`WorkflowFire`), at
 * most DATE_SWEEP_BATCH records per rule and sweep; the rest follow on the next sweep.
 */
export async function sweepTimedRules(now = new Date()): Promise<TimedSweepResult> {
    const result: TimedSweepResult = { rules: 0, runs: 0, failed: 0 };
    const clock = businessNow();
    const today = clock.slice(0, 10);
    const hour = Number(clock.slice(11, 13));
    const timed = (await activeTimedRules(prisma)).filter((r) => isWorkflowModule(r.module));
    const calendar = timed.some((r) => r.trigger.type === 'schedule' && r.trigger.frequency === 'workdays') ? await businessCalendar(now) : null;
    const isWorkday = (day: string) => (calendar ? isBusinessDay(calendar, day) : true);
    const rules = timed.filter((r) => (r.trigger.type === 'date' ? dateRuleDue(r.trigger, hour) : r.trigger.type === 'schedule' && scheduleRuleDue(r.trigger, today, hour, isWorkday)));
    if (rules.length === 0) return result;
    const configs = await formConfigService.getAllConfigs(true);
    const fieldsByModule = new Map<WorkflowModule, ConditionField[]>();
    for (const rule of rules) {
        result.rules++;
        let day = today;
        let ids: string[] | null;
        if (rule.trigger.type === 'date') {
            day = dateRuleDay(rule.trigger, today);
            ids = await recordsOnDay(rule.module, rule.trigger.field, day);
            if (!ids) logger.warn({ ruleId: rule.id, field: rule.trigger.field }, 'Workflow date rule: its date field can no longer be filtered');
        } else {
            ids = await MASS_RUNTIME[rule.module].queries.conditionSelection(rule.conditions, WORKFLOW_ACTOR, SCHEDULE_MAX_RECORDS);
        }
        if (!ids) continue;
        const key = rule.runOnce ? 'once' : day;
        const fired = new Set<string>();
        for (let i = 0; i < ids.length; i += 1000) {
            const rows = await prisma.workflowFire.findMany({ where: { ruleId: rule.id, key, entityId: { in: ids.slice(i, i + 1000) } }, select: { entityId: true } });
            rows.forEach((r) => fired.add(r.entityId));
        }
        const due = ids.filter((id) => !fired.has(id)).slice(0, DATE_SWEEP_BATCH);
        if (due.length === 0) continue;
        let fields = fieldsByModule.get(rule.module);
        if (!fields) {
            fields = await workflowConditionFields(rule.module, MASS_MODULES[rule.module].hasOwner);
            fieldsByModule.set(rule.module, fields);
        }
        const trigger = `${rule.trigger.type} ${day}`;
        for (const id of due) {
            try {
                const record = await loadWorkflowRecord(rule.module, id);
                if (!record) continue;
                const report = await runRule({ rule, recordId: id, record, trigger, runKey: `${rule.trigger.type === 'date' ? 'd' : 's'}${day}`, day, depth: 1, fields, configs, now });
                if (report.held === 'capped') break;
                if (report.actions) result.runs++;
            } catch (err) {
                result.failed++;
                logger.error({ ruleId: rule.id, recordId: id, err: (err as Error).message }, 'Workflow timed rule failed on a record');
            }
        }
    }
    return result;
}
