import { WORKFLOW_MODULE_INFO, WORKFLOW_RUNTIME } from './workflow.modules.js';
import { withApprovalStatus } from '../approvals/approval.status.js';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { runWithAuditOrigin } from '../../services/auditContext.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays, instantToZonedWallClock, zonedStartOfDay } from '../../utils/zonedTime.js';
import { businessNow } from '../../validators/notInPast.js';
import { isBusinessDay } from '../business-hours/businessTime.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { conditionRecord, recordValue } from '../conditions/conditionFields.js';
import { businessConditionContext } from '../conditions/conditions.validator.js';
import { evaluateConditions, toDay, type ConditionField, type RuleResult } from '../conditions/core/conditions.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { recordLabel } from '../mass-actions/massAction.runner.js';
import type { RecordEvent, RecordEventHandler } from '../record-events/recordEvents.handlers.js';
import { runActions, waitText } from './workflow.actions.js';
import {
    CATCH_UP_DAYS,
    DATE_SWEEP_BATCH,
    MANUAL_TRIGGER,
    MAX_PENDING_WAITS,
    QUEUED_RUN,
    RESUME_MAX_MS,
    SCHEDULE_MAX_RECORDS,
    WAIT_RESUME_BATCH,
    WORKFLOW_ACTOR,
    WORKFLOW_ENGINE,
    WORKFLOW_MODULES,
    type RunBranch,
    type RunOutcome,
    type WorkflowModule,
} from './workflow.constants.js';
import {
    chainGuard,
    chainRequestId,
    dateRuleDay,
    dateRuleDue,
    manualRunDay,
    previousRecord,
    runOutcome,
    runSummary,
    scheduleRuleDue,
    triggerMatches,
    triggerTypesFor,
    WORKFLOW_EVENT_TYPES,
    branchActions,
    notMetText,
    waitUntil,
    type ActionResult,
    type WorkflowAction,
    type WorkflowRuleDef,
    type WorkflowRunDetail,
} from './workflow.core.js';
import { conditionExtras, conditionKeys, isExtraField, workflowConditionFields, type RunChange } from './workflow.context.js';
import { activeRules, activeTimedRules, toRuleDef, type WorkflowRuleRow } from './workflow.rules.js';
import { storedRecord } from './workflow.inSave.js';

/**
 * The workflow engine (AUT-01): runs the rules a record event (F-03), a date or a schedule (CRM-630) sets off. For each rule it tests the
 * conditions on the record as it is now (and, for "changed" tests, as it was before the update), checks the daily cap
 * and the once-markers, runs the actions as the user `workflow` with the chain's request id, and writes a run log row
 * (F-05 RuleRun, engine `workflow`). Rules whose conditions don't hold (and that have no "Otherwise") leave no row,
 * unless the rule logs them ("Log runs that don't match") or someone started the run (Run workflow, CRM-637): then a
 * `skipped` row says why.
 */

const isWorkflowModule = (module: string): module is WorkflowModule => (WORKFLOW_MODULES as readonly string[]).includes(module);

const isStatus = (err: unknown, status: number) => err instanceof HttpError && err.statusCode === status;

/** The record as its drawer shows it, with full access; null when it is gone. */
export async function loadWorkflowRecord(module: WorkflowModule, id: string): Promise<Record<string, unknown> | null> {
    try {
        const record = (await WORKFLOW_RUNTIME[module].service.getById(id, WORKFLOW_ACTOR)) as Record<string, unknown>;
        // Where it stands with approvals (CRM-652), for conditions and "changed" tests.
        const [withStatus] = await withApprovalStatus(module, [record]);
        return withStatus;
    } catch (err) {
        if (isStatus(err, 404)) return null;
        throw err;
    }
}

/** A record in the recycle bin as stored (a "deleted" rule, CRM-630), since the module's own read refuses deleted records. */
export const loadDeletedRecord = (module: WorkflowModule, id: string): Promise<Record<string, unknown> | null> =>
    WORKFLOW_RUNTIME[module].deletedRecord?.(id) ?? storedRecord(prisma, WORKFLOW_MODULE_INFO[module].entityType, id);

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
    /** A run someone started (Run workflow, CRM-637): their username. Not held by the daily cap, and always logged. */
    startedBy?: string;
    depth: number;
    dryRun?: boolean;
    fields: ConditionField[];
    configs: FormConfigsPayload;
    now?: Date;
}

export interface RuleRunReport {
    matched: boolean;
    conditions: RuleResult[];
    /** The branch that ran (or would run): the actions (`then`), "Otherwise" (`else`), or none. */
    branch: RunBranch | null;
    /** Set when the rule ran (or would run, in a test). */
    actions: ActionResult[] | null;
    /** Why it didn't run although a branch applied: `once` (already ran on the record), `capped`. */
    held: 'once' | 'capped' | null;
    outcome: RunOutcome | null;
    /** The record after the actions (changed when an action wrote to it). */
    record: Record<string, unknown>;
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** Runs a trigger started since the start of today's business day (capped, stopped, skipped and manual rows not counted). */
async function runsToday(ruleId: string, now: Date): Promise<{ runs: number; capped: boolean }> {
    const since = zonedStartOfDay(businessNow().slice(0, 10), ENV.BUSINESS_TIMEZONE);
    const [runs, capped] = await Promise.all([
        prisma.ruleRun.count({
            where: { engine: WORKFLOW_ENGINE, ruleId, trigger: AUTOMATIC, createdAt: { gte: since, lte: now }, outcome: { notIn: ['capped', 'stopped', 'skipped'] } },
        }),
        prisma.ruleRun.count({ where: { engine: WORKFLOW_ENGINE, ruleId, createdAt: { gte: since }, outcome: 'capped' } }),
    ]);
    return { runs, capped: capped > 0 };
}

/** RuleRun.trigger (the audit source) of a run a trigger started; a run someone started (Run workflow) is `UI`. */
const AUTOMATIC = 'JOB';

async function writeRun(rule: WorkflowRuleDef, recordId: string, outcome: RunOutcome, result: string, detail: WorkflowRunDetail): Promise<void> {
    await prisma.ruleRun.create({
        data: {
            engine: WORKFLOW_ENGINE,
            module: rule.module,
            entityType: WORKFLOW_MODULE_INFO[rule.module].entityType,
            entityId: recordId,
            ruleId: rule.id,
            ruleName: rule.name.slice(0, 120),
            outcome,
            result: result.slice(0, 200),
            detailJson: JSON.stringify(detail),
            trigger: detail.startedBy ? 'UI' : AUTOMATIC,
            actor: detail.startedBy ?? WORKFLOW_ACTOR.username,
        },
    });
}

interface ConditionCheck {
    rule: WorkflowRuleDef;
    record: Record<string, unknown>;
    previous?: Record<string, unknown>;
    change?: RunChange | null;
    fields: ConditionField[];
    now: Date;
}

/** The rule's conditions on the record (and, for "changed" tests, on the record before the update). */
async function checkConditions({ rule, record, previous, change, fields, now }: ConditionCheck): Promise<{ matched: boolean; rules: RuleResult[] }> {
    const creator = typeof record.createdBy === 'string' ? record.createdBy : WORKFLOW_ACTOR.username;
    // `run.*` and related record values, read only when the conditions name them (CRM-631).
    const keys = conditionKeys(rule.conditions);
    const extras = [...keys].some(isExtraField) ? await conditionExtras({ module: rule.module, record, keys, change: change ?? null, now, load: loadWorkflowRecord }) : {};
    const current = { ...conditionRecord(record, creator, now), ...extras };
    const before = previous ? { ...conditionRecord(previous, creator, now), ...extras } : undefined;
    return evaluateConditions(rule.conditions, current, fields, businessConditionContext(recordValue, before));
}

interface BranchRun {
    rule: WorkflowRuleDef;
    branch: RunBranch;
    startAt: number;
    recordId: string;
    record: Record<string, unknown>;
    configs: FormConfigsPayload;
    runKey: string;
    trigger: string;
    depth: number;
    deleted: boolean;
    dryRun: boolean;
    now: Date;
    /** The log row's detail besides the actions. */
    detail: Omit<WorkflowRunDetail, 'actions'>;
}

/**
 * Runs a branch's actions from `startAt` as the user `workflow` (with the chain's request id) and logs the run. A Wait
 * pauses it: the rest is kept in `WorkflowWait` for the sweep, and the log row says until when.
 */
async function runBranch(input: BranchRun): Promise<{ actions: ActionResult[]; outcome: RunOutcome; record: Record<string, unknown> }> {
    const { rule } = input;
    const actions = branchActions(rule, input.branch);
    const run = {
        rule,
        module: rule.module,
        recordId: input.recordId,
        record: { ...input.record },
        configs: input.configs,
        runKey: input.runKey,
        trigger: input.trigger,
        dryRun: input.dryRun,
        deleted: input.deleted,
        branch: input.branch,
        actions,
        startAt: input.startAt,
    };
    const { results, pausedAt } = input.dryRun
        ? await runActions(run)
        : await runWithAuditOrigin({ source: 'JOB', route: 'job:workflow', requestId: chainRequestId(input.depth, rule.id) }, () => runActions(run));
    const outcome = runOutcome(results);
    if (input.dryRun) return { actions: results, outcome, record: run.record };

    let summary = runSummary(results);
    let waitingUntil: string | undefined;
    if (pausedAt !== null) {
        const wait = actions[pausedAt] as Extract<WorkflowAction, { type: 'wait' }>;
        const pending = await prisma.workflowWait.count({ where: { ruleId: rule.id } });
        if (pending >= MAX_PENDING_WAITS) {
            results.push({ type: 'wait', status: 'failed', message: `The rule already has ${MAX_PENDING_WAITS.toLocaleString('en-IN')} runs waiting; the rest of this one was dropped.` });
        } else {
            const resumeAt = waitUntil(input.now, wait);
            await prisma.workflowWait.create({
                data: {
                    ruleId: rule.id,
                    entityId: input.recordId,
                    branch: input.branch,
                    nextAction: pausedAt + 1,
                    resumeAt,
                    recheck: wait.recheck,
                    runKey: input.runKey.slice(0, 100),
                    trigger: input.trigger.slice(0, 60),
                    depth: input.depth,
                    startedBy: input.detail.startedBy ?? null,
                },
            });
            waitingUntil = resumeAt.toISOString();
            results.push({ type: 'wait', status: 'done', message: `Waiting ${waitText(wait)}, until ${businessWallClock(resumeAt)}` });
            summary = `${summary}; waiting ${waitText(wait)}`;
        }
    }
    const final = pausedAt !== null ? runOutcome(results) : outcome;
    await writeRun(rule, input.recordId, final, summary, { ...input.detail, actions: results, ...(waitingUntil ? { waitingUntil } : {}) });
    return { actions: results, outcome: final, record: run.record };
}

/** "18-12-2026 14:30" in the business time zone, for the run log. */
const businessWallClock = (at: Date) => {
    const wall = instantToZonedWallClock(at, ENV.BUSINESS_TIMEZONE);
    return `${wall.slice(8, 10)}-${wall.slice(5, 7)}-${wall.slice(0, 4)} ${wall.slice(11, 16)}`;
};

/** A date rule's record date that a manual run counts as run (see `manualRunDay`), in the business calendar. */
function manualDateRunDay(rule: WorkflowRuleDef, record: Record<string, unknown>, now: Date): string | undefined {
    if (rule.trigger.type !== 'date') return undefined;
    const today = instantToZonedWallClock(now, ENV.BUSINESS_TIMEZONE).slice(0, 10);
    return manualRunDay(rule.trigger, toDay(recordValue(record, rule.trigger.field), ENV.BUSINESS_TIMEZONE), today);
}

/** Why a manual run was held by the once-marker `key` ('once', or a date rule's record date). */
function alreadyRanText(rule: WorkflowRuleDef, key: string, fields: readonly ConditionField[]): string {
    const noun = WORKFLOW_MODULE_INFO[rule.module].singular;
    if (key === 'once' || rule.trigger.type !== 'date') return `Already ran on this ${noun} (runs once per ${noun})`;
    const field = rule.trigger.field;
    const label = fields.find((f) => f.key === field)?.label ?? field;
    return `Already ran for this ${noun}'s ${label} ${key.slice(8, 10)}-${key.slice(5, 7)}-${key.slice(0, 4)} (each date runs once)`;
}

/**
 * Tests one rule on one record and runs the branch that applies: its actions when the conditions hold, else its
 * "Otherwise" actions (or, in a test, says what they would do).
 */
export async function runRule(input: RuleRunInput): Promise<RuleRunReport> {
    const { rule } = input;
    const now = input.now ?? new Date();
    const evaluation = await checkConditions({ rule, record: input.record, previous: input.previous, change: input.change, fields: input.fields, now });
    const branch: RunBranch | null = evaluation.matched ? 'then' : rule.elseActions.length ? 'else' : null;
    const base: RuleRunReport = { matched: evaluation.matched, conditions: evaluation.rules, branch, actions: null, held: null, outcome: null, record: input.record };
    const startedBy = input.startedBy;
    const detail: Omit<WorkflowRunDetail, 'actions'> = {
        trigger: input.trigger,
        record: recordLabel(WORKFLOW_MODULE_INFO[rule.module], input.recordId, input.record),
        depth: input.depth,
        conditions: evaluation.rules,
        ...(branch ? { branch } : {}),
        ...(startedBy ? { startedBy } : {}),
    };
    if (!branch) {
        if (!input.dryRun && (rule.logSkipped || startedBy)) {
            const labels = new Map(input.fields.map((f) => [f.key, f.label]));
            await writeRun(rule, input.recordId, 'skipped', notMetText(evaluation.rules, (key) => labels.get(key) ?? key), { ...detail, actions: [] });
        }
        return base;
    }

    if (!input.dryRun) {
        // A run someone started isn't held by (and doesn't count towards) the daily cap.
        const today = startedBy ? null : await runsToday(rule.id, now);
        if (today && today.runs >= rule.dailyCap) {
            // One row a day says the cap was reached; later matches that day leave none.
            if (!today.capped) await writeRun(rule, input.recordId, 'capped', `Daily limit of ${rule.dailyCap} runs reached`, { ...detail, actions: [], cap: rule.dailyCap });
            return { ...base, held: 'capped' };
        }
        // A manual run of a date rule counts as its record date's run once that date's turn has come (CRM-665).
        const day = input.day ?? (startedBy ? manualDateRunDay(rule, input.record, now) : undefined);
        const key = rule.runOnce ? 'once' : day;
        if (key) {
            try {
                await prisma.workflowFire.create({ data: { ruleId: rule.id, entityId: input.recordId, key } });
            } catch (err) {
                if (!isUniqueViolation(err)) throw err;
                if (startedBy) await writeRun(rule, input.recordId, 'skipped', alreadyRanText(rule, key, input.fields), { ...detail, actions: [] });
                return { ...base, held: 'once' };
            }
        }
    }

    const ran = await runBranch({
        rule,
        branch,
        startAt: 0,
        recordId: input.recordId,
        record: input.record,
        configs: input.configs,
        runKey: input.runKey,
        trigger: input.trigger,
        depth: input.depth,
        deleted: Boolean(input.deleted),
        dryRun: Boolean(input.dryRun),
        now,
        detail,
    });
    return { ...base, actions: ran.actions, outcome: ran.outcome, record: ran.record };
}

// ── Record events ────────────────────────────────────────────────────────────

/** The rules a record event sets off, run in order on the record; a "stop later rules" rule whose conditions hold ends it. */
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
    const [fields, configs] = await Promise.all([workflowConditionFields(event.module, WORKFLOW_MODULE_INFO[event.module].hasOwner), formConfigService.getAllConfigs(true)]);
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
        if (rule.stopLater && report.matched) break;
    }
}

/** The record events handler (registered by the `crm-events` worker). */
export const workflowRecordEventHandler: RecordEventHandler = {
    name: 'workflows',
    accepts: (event) => WORKFLOW_EVENT_TYPES.includes(event.type) && isWorkflowModule(event.module),
    handle: handleWorkflowEvent,
};

// ── Date and scheduled rules ─────────────────────────────────────────────────

/** Ids of the module's live records whose `field` falls between `from` and `to` (through the list engine, like the Filter dialog). */
async function recordsBetween(module: WorkflowModule, field: string, from: string, to: string): Promise<string[] | null> {
    const { problems, ids } = await WORKFLOW_RUNTIME[module].queries.massSelection({ conditions: { [field]: { op: 'between', value: from, value2: to } } }, WORKFLOW_ACTOR, 10_000);
    return problems.length ? null : ids;
}

export interface TimedSweepResult {
    rules: number;
    runs: number;
    failed: number;
}

/** A rule's own marker for a sweep day it handled in full (`WorkflowFire` with this entity id, key = the day). */
const SWEPT = '*';

/** Sweep days within the catch-up window the rule was due on but never handled in full (oldest first). */
async function missedDays(rule: WorkflowRuleDef, today: string, due: (day: string) => boolean): Promise<string[]> {
    const days: string[] = [];
    for (let back = CATCH_UP_DAYS; back >= 1; back--) {
        const day = addDays(today, -back);
        if ((!rule.savedOn || day > rule.savedOn) && due(day)) days.push(day);
    }
    if (days.length === 0) return [];
    const swept = await prisma.workflowFire.findMany({ where: { ruleId: rule.id, entityId: SWEPT, key: { in: days } }, select: { key: true } });
    const done = new Set(swept.map((r) => r.key));
    return days.filter((d) => !done.has(d));
}

interface SweepTask {
    /** The sweep day handled (its `*` marker once every record is done). */
    sweepDay: string;
    /** The once-marker key and run key day: a date rule's record date, a scheduled rule's day. */
    day: string;
    ids: string[];
    caughtUp: boolean;
}

/**
 * The date and scheduled rules' sweep (every 15 minutes on the `crm-events` queue). A date rule whose hour has come
 * takes the records whose date is `days` before / after today; a scheduled rule on its day, from its hour, takes the
 * records that meet its conditions (picked in the database). Each runs once per record and day (`WorkflowFire`), at
 * most DATE_SWEEP_BATCH records per rule and sweep; the rest follow on the next sweep. Days the workers missed are
 * caught up (#6): a date rule's missed sweep days within CATCH_UP_DAYS, a scheduled rule's latest missed run, never
 * from before the rule was last saved.
 */
export async function sweepTimedRules(now = new Date()): Promise<TimedSweepResult> {
    const result: TimedSweepResult = { rules: 0, runs: 0, failed: 0 };
    const clock = businessNow();
    const today = clock.slice(0, 10);
    const hour = Number(clock.slice(11, 13));
    const timed = (await activeTimedRules(prisma)).filter((r) => isWorkflowModule(r.module));
    const calendar = timed.some((r) => r.trigger.type === 'schedule' && r.trigger.frequency === 'workdays') ? await businessCalendar(now) : null;
    const isWorkday = (day: string) => (calendar ? isBusinessDay(calendar, day) : true);
    const configs = await formConfigService.getAllConfigs(true);
    const fieldsOf = fieldsCache();

    for (const rule of timed) {
        const trigger = rule.trigger;
        const tasks: SweepTask[] = [];
        if (trigger.type === 'date') {
            const dueToday = dateRuleDue(trigger, hour);
            const missed = await missedDays(rule, today, () => true);
            for (const sweepDay of [...missed, ...(dueToday ? [today] : [])]) {
                const day = dateRuleDay(trigger, sweepDay);
                const ids = await recordsBetween(rule.module, trigger.field, day, day);
                if (!ids) {
                    logger.warn({ ruleId: rule.id, field: trigger.field }, 'Workflow date rule: its date field can no longer be filtered');
                    break;
                }
                tasks.push({ sweepDay, day, ids, caughtUp: sweepDay !== today });
            }
        } else if (trigger.type === 'schedule') {
            const dueToday = scheduleRuleDue(trigger, today, hour, isWorkday);
            // One catch-up: the latest missed run, when today's isn't due yet.
            const missed = dueToday ? [] : (await missedDays(rule, today, (day) => scheduleRuleDue(trigger, day, 23, isWorkday))).slice(-1);
            for (const sweepDay of [...missed, ...(dueToday ? [today] : [])]) {
                const ids = await WORKFLOW_RUNTIME[rule.module].queries.conditionSelection(rule.conditions, WORKFLOW_ACTOR, SCHEDULE_MAX_RECORDS);
                tasks.push({ sweepDay, day: sweepDay, ids, caughtUp: sweepDay !== today });
            }
        }
        if (tasks.length === 0) continue;
        result.rules++;
        let budget = DATE_SWEEP_BATCH;
        for (const task of tasks) {
            if (budget <= 0) break;
            const key = rule.runOnce ? 'once' : task.day;
            const fired = new Set<string>();
            for (let i = 0; i < task.ids.length; i += 1000) {
                const rows = await prisma.workflowFire.findMany({ where: { ruleId: rule.id, key, entityId: { in: task.ids.slice(i, i + 1000) } }, select: { entityId: true } });
                rows.forEach((r) => fired.add(r.entityId));
            }
            const pending = task.ids.filter((id) => !fired.has(id));
            const due = pending.slice(0, budget);
            budget -= due.length;
            const fields = await fieldsOf(rule.module);
            const label = `${trigger.type} ${task.day}${task.caughtUp ? ' (caught up)' : ''}`;
            let capped = false;
            for (const id of due) {
                try {
                    const record = await loadWorkflowRecord(rule.module, id);
                    if (!record) continue;
                    const report = await runRule({ rule, recordId: id, record, trigger: label, runKey: `${trigger.type === 'date' ? 'd' : 's'}${task.day}`, day: task.day, depth: 1, fields, configs, now });
                    if (report.held === 'capped') {
                        capped = true;
                        break;
                    }
                    if (report.actions) result.runs++;
                } catch (err) {
                    result.failed++;
                    logger.error({ ruleId: rule.id, recordId: id, err: (err as Error).message }, 'Workflow timed rule failed on a record');
                }
            }
            if (capped) break;
            // Every record of the day handled: the day needs no catch-up.
            if (due.length === pending.length) {
                await prisma.workflowFire.create({ data: { ruleId: rule.id, entityId: SWEPT, key: task.sweepDay } }).catch((err: unknown) => {
                    if (!isUniqueViolation(err)) throw err;
                });
            }
        }
    }
    return result;
}

// ── Paused and queued runs ───────────────────────────────────────────────────

/** Loads each module's condition fields once per pass. */
function fieldsCache(): (module: WorkflowModule) => Promise<ConditionField[]> {
    const byModule = new Map<WorkflowModule, ConditionField[]>();
    return async (module) => {
        let fields = byModule.get(module);
        if (!fields) {
            fields = await workflowConditionFields(module, WORKFLOW_MODULE_INFO[module].hasOwner);
            byModule.set(module, fields);
        }
        return fields;
    };
}

export interface QueuedRunsResult {
    /** Paused runs (Wait) that went on or stopped. */
    resumed: number;
    /** Manual runs (Run workflow) that ran. */
    ran: number;
}

/**
 * Runs the `WorkflowWait` rows whose time has come (every 10 seconds, with the record events drain): paused runs go
 * on from the action after their Wait, and queued manual runs (Run workflow, CRM-637) run the whole rule on their
 * record. WAIT_RESUME_BATCH at a time, starting no new one after RESUME_MAX_MS. Each is claimed by deleting its row, so
 * two workers never both run it. A rule turned off or deleted, or a record gone, drops it; a paused run with `recheck`
 * goes on only while the rule's conditions still choose the same branch, else the log says it stopped.
 */
export async function runQueuedWorkflows(now = new Date()): Promise<QueuedRunsResult> {
    const result: QueuedRunsResult = { resumed: 0, ran: 0 };
    const due = await prisma.workflowWait.findMany({ where: { resumeAt: { lte: now } }, orderBy: { resumeAt: 'asc' }, take: WAIT_RESUME_BATCH });
    if (due.length === 0) return result;
    const started = Date.now();
    const configs = await formConfigService.getAllConfigs(true);
    const fieldsOf = fieldsCache();
    const rules = new Map<string, WorkflowRuleDef | null>();
    for (const wait of due) {
        if (Date.now() - started > RESUME_MAX_MS) break;
        const claimed = await prisma.workflowWait.deleteMany({ where: { id: wait.id } });
        if (claimed.count === 0) continue;
        try {
            if (!rules.has(wait.ruleId)) {
                const row = (await prisma.workflowRule.findUnique({ where: { id: wait.ruleId } })) as WorkflowRuleRow | null;
                rules.set(wait.ruleId, row && row.isActive && isWorkflowModule(row.module) ? toRuleDef(row) : null);
            }
            const rule = rules.get(wait.ruleId);
            if (!rule) continue;
            const record = await loadWorkflowRecord(rule.module, wait.entityId);
            if (!record) continue;
            const fields = await fieldsOf(rule.module);
            const startedBy = wait.startedBy ?? undefined;
            if (wait.branch === QUEUED_RUN) {
                result.ran++;
                await runRule({
                    rule,
                    recordId: wait.entityId,
                    record,
                    trigger: MANUAL_TRIGGER,
                    runKey: wait.runKey,
                    depth: 1,
                    change: startedBy ? { actor: startedBy, source: 'UI', requestId: null } : null,
                    startedBy,
                    fields,
                    configs,
                    now,
                });
                continue;
            }
            const branch: RunBranch = wait.branch === 'else' ? 'else' : 'then';
            const evaluation = await checkConditions({ rule, record, fields, now });
            const detail: Omit<WorkflowRunDetail, 'actions'> = {
                trigger: wait.trigger,
                record: recordLabel(WORKFLOW_MODULE_INFO[rule.module], wait.entityId, record),
                depth: wait.depth,
                conditions: evaluation.rules,
                branch,
                resumed: true,
                ...(startedBy ? { startedBy } : {}),
            };
            result.resumed++;
            if (wait.recheck && evaluation.matched !== (branch === 'then')) {
                const why = branch === 'then' ? 'the conditions no longer hold' : 'the conditions hold now';
                await writeRun(rule, wait.entityId, 'stopped', `Stopped after the wait: ${why}`, { ...detail, actions: [] });
                continue;
            }
            await runBranch({
                rule,
                branch,
                startAt: wait.nextAction,
                recordId: wait.entityId,
                record,
                configs,
                runKey: wait.runKey,
                trigger: wait.trigger,
                depth: wait.depth,
                deleted: false,
                dryRun: false,
                now,
                detail,
            });
        } catch (err) {
            logger.error({ ruleId: wait.ruleId, recordId: wait.entityId, err: (err as Error).message }, 'Workflow paused or queued run failed');
        }
    }
    return result;
}
