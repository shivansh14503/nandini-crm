import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { ApprovalRequest } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { businessMinutesBetween } from '../business-hours/businessTime.js';
import { conditionRecord, recordValue } from '../conditions/conditionFields.js';
import { businessConditionContext } from '../conditions/conditions.validator.js';
import { evaluateConditions } from '../conditions/core/conditions.js';
import { WORKFLOW_MODULE_INFO, WORKFLOW_RUNTIME } from '../workflows/workflow.modules.js';
import { recordLabel } from '../mass-actions/massAction.runner.js';
import { notify, type NotificationInput } from '../notifications/notification.producer.js';
import { closeApprovedDeal } from '../opportunities/opportunity.approvalClose.js';
import { APPROVAL_PENDING_STAGE, asClosedWon } from '../opportunities/opportunity.closedWon.js';
import type { RecordEvent, RecordEventHandler } from '../record-events/recordEvents.handlers.js';
import { normalizeRole, SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { adminRoleNames } from '../roles/roleRegistry.js';
import { hasAdminArea, isFullAdmin } from '../shared/accessControl.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { APPROVALS_ENTITY_MODULE, APPROVAL_USER, isApprovalModule, MAX_STEP_APPROVERS, MODULE_HOLDS, SWEEP_BATCH, type ApprovalModule, type HoldAction, type RequestStatus, type TaskSource, type TaskStatus } from './approval.constants.js';
import { DISCOUNT_BREACH_FIELDS, isDiscountBreachField, type DiscountBreaches, type DiscountOver } from '../discount-policy/discountPolicy.core.js';
import { dealDiscountBreaches } from '../discount-policy/discountPolicy.service.js';
import { approvalRecord, figuresOfReasons, fingerprintOf, gateState, heldText, matchedReasons, mayRecall, parseHolds, policyFigures, statusOfGate, stepOutcome, withPolicyReasons, type ApprovalNeed, type ApprovalProcessDef, type ApprovalStep, type GateState } from './approval.core.js';
import { setApprovalStatus, syncApprovalStatus } from './approval.status.js';
import { openKeyOf } from './approval.lock.js';
import { activeProcesses, approvalConditionFields, parseSteps, toProcessDef, type ApprovalProcessRow } from './approval.processes.js';
import { alreadyClosed, closeRequest } from './approval.requests.js';
import { loadApprovals } from './approval.setting.js';

/**
 * The approvals engine (AUT-03). A record of an approval module needs approval when approvals are on and the first
 * active process whose entry conditions hold has not approved the record's present values. The request is made only when
 * a person sends the record for approval (CRM-678: a save, or a held action, never makes one), runs step by step, and
 * ends approved, rejected, recalled or cancelled. While it is pending the record is locked (approval.lock.ts); a record
 * that needs approval but wasn't sent stays editable. An opportunity is sent only by the save that closes it as won
 * (`closingHold`, CRM-684) and waits at another Sales Stage meanwhile (CRM-682, opportunity.approvalStage.ts).
 */

/** Reads records with full access; the audit `changedBy` of what the engine does by itself. */
const ACTOR: AuthUser = { id: 0, username: APPROVAL_USER, role: SUPER_ADMIN_ROLE };

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const cap = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`;

async function loadRecord(module: ApprovalModule, id: string): Promise<Record<string, unknown> | null> {
    try {
        return (await WORKFLOW_RUNTIME[module].service.getById(id, ACTOR)) as Record<string, unknown>;
    } catch (err) {
        if (err instanceof HttpError && err.statusCode === StatusCodes.NOT_FOUND) return null;
        throw err;
    }
}

// ── Where a record stands ────────────────────────────────────────────────────

export interface ApprovalStanding {
    /** Approvals are switched on. */
    enabled: boolean;
    state: GateState;
    /** The request the state comes from (pending, or the last one for the record's present values). */
    request: ApprovalRequest | null;
    /** The process that applies to the record now (null: none, or a request is pending). */
    process: ApprovalProcessDef | null;
    /** Why the process applies, in words (empty: none does, or a request is pending). */
    reasons: string[];
}

const OPEN = (enabled: boolean): ApprovalStanding => ({ enabled, state: 'open', request: null, process: null, reasons: [] });

/** Days-since figures move by themselves: they never make an approval stale. */
const DRIFTING_FIELDS: ReadonlySet<string> = new Set(['ageDays', 'unmodifiedDays']);
const steadyValue = (record: unknown, key: string): unknown => (DRIFTING_FIELDS.has(key) ? null : recordValue(record, key));

/**
 * Where the record stands with approvals. With `sendBy` (the person who sends it for approval) the request it needs is
 * made on the way, also after one for the same values was rejected or recalled. The record's Approval Status (CRM-652)
 * is brought in line with what was found, so a save that makes a process apply or stop applying shows.
 */
export async function approvalStanding(module: ApprovalModule, entityId: string, sendBy?: string): Promise<ApprovalStanding> {
    const standing = await standingOf(module, entityId, sendBy);
    if (standing.enabled) {
        const { request } = standing;
        await syncApprovalStatus({
            module,
            entityId,
            status: standing.state === 'pending' ? 'Waiting for Approval' : statusOfGate(standing.state, request),
            processId: standing.process?.id ?? request?.processId ?? null,
            requestId: request?.id ?? null,
            by: APPROVAL_USER,
        });
    }
    return standing;
}

/** A process that applies to a record's values, and where the record stands with it. */
interface Assessment extends ApprovalNeed {
    process: ApprovalProcessDef;
    state: GateState;
    /** The values the process reads, as an approval would cover them. */
    fingerprint: string;
    /** The newest request of this process for the record. */
    last: ApprovalRequest | null;
}

/** A record as the entry conditions read it, and what an opportunity has over the discount policy. */
async function readable(module: ApprovalModule, raw: Record<string, unknown>, now: Date): Promise<{ record: ReturnType<typeof conditionRecord>; breaches: DiscountBreaches }> {
    // Whether it is over the discount policy, and over which check (CRM-696), are Yes / No condition fields like the line item figures.
    const breaches = module === 'opportunities' ? await dealDiscountBreaches(raw) : {};
    const values = approvalRecord(module, { ...raw, ...(module === 'opportunities' ? Object.fromEntries(DISCOUNT_BREACH_FIELDS.map((key) => [key, key in breaches])) : {}) });
    return { record: conditionRecord(values, text(raw.createdBy) || APPROVAL_USER, now), breaches };
}

/** What an approval of these values by `process` covers. The policy's figures, not just Yes, so a changed discount over the policy asks for approval again. */
const coveredValues = (process: ApprovalProcessDef, { record, breaches }: Awaited<ReturnType<typeof readable>>): string =>
    fingerprintOf(process.conditions, record, (r, key) => (isDiscountBreachField(key) ? (breaches[key]?.figures ?? '') : steadyValue(r, key)));

/** The person whose save a record's values are: who sends it, else who saved it last. */
const personBehind = (raw: Record<string, unknown>, sendBy?: string): string => sendBy ?? (text(raw.updatedBy) || text(raw.createdBy));

/** A full admin who reports to nobody (CRM-699): there is no manager to ask, so a process may let them pass. */
async function isAdminWithoutManager(username: string): Promise<boolean> {
    if (!username) return false;
    const user = await prisma.user.findUnique({ where: { username }, select: { role: true, reportsTo: { select: { isActive: true, isGroupUser: true } } } });
    return Boolean(user && isFullAdmin(user) && !(user.reportsTo?.isActive && !user.reportsTo.isGroupUser));
}

/** The first process that applies to these values of a record (`entityId` null: not saved yet), saved by `person`, or null when none does. */
async function assess(module: ApprovalModule, entityId: string | null, raw: Record<string, unknown>, processes: readonly ApprovalProcessDef[], person: string): Promise<Assessment | null> {
    const fields = await approvalConditionFields(module);
    const read = await readable(module, raw, new Date());
    const context = businessConditionContext(recordValue);
    for (const process of processes) {
        const evaluation = evaluateConditions(process.conditions, read.record, fields, context);
        if (!evaluation.matched) continue;
        if (process.exemptAdmins && (await isAdminWithoutManager(person))) continue;
        const reasons = withPolicyReasons(process.conditions, matchedReasons(process.conditions, evaluation.rules, fields), read.breaches);
        const fingerprint = coveredValues(process, read);
        const last = entityId ? await prisma.approvalRequest.findFirst({ where: { module, entityId, processId: process.id }, orderBy: { submittedAt: 'desc' } }) : null;
        const state = gateState(true, fingerprint, last ? { status: last.status as RequestStatus, fingerprint: last.fingerprint } : null);
        return { process, state, fingerprint, reasons, discounts: policyFigures(process.conditions, read.breaches), last };
    }
    return null;
}

/**
 * The figures of a waiting request sent before they were kept (CRM-736), worked out from its deal, which is locked while
 * it waits: only those that read as the reasons it was sent with. Stored, so each request is looked at once.
 */
export async function fillFigures(request: ApprovalRequest): Promise<string> {
    const deal = await loadRecord('opportunities', request.entityId);
    const breaches = deal ? await dealDiscountBreaches(deal) : {};
    const discountsJson = JSON.stringify(figuresOfReasons(reasonsOf(request), breaches));
    await prisma.approvalRequest.updateMany({ where: { id: request.id, discountsJson: null }, data: { discountsJson } });
    return discountsJson;
}

async function standingOf(module: ApprovalModule, entityId: string, sendBy: string | undefined): Promise<ApprovalStanding> {
    const settings = await loadApprovals();
    if (!settings.enabled) return OPEN(false);
    const pending = await prisma.approvalRequest.findUnique({ where: { openKey: openKeyOf(module, entityId) } });
    if (pending) return { enabled: true, state: 'pending', request: pending, process: null, reasons: [] };
    const processes = await activeProcesses(prisma, module);
    if (processes.length === 0) return OPEN(true);
    const stored = await loadRecord(module, entityId);
    if (!stored) return OPEN(true);
    // A deal waiting at Approval Pending is asked about as the won deal it becomes (CRM-682).
    const raw = module === 'opportunities' && stored.salesStage === APPROVAL_PENDING_STAGE ? asClosedWon(stored) : stored;
    const found = await assess(module, entityId, raw, processes, personBehind(raw, sendBy));
    if (!found) return OPEN(true);
    const { process, state, reasons, discounts, fingerprint, last } = found;
    // Asked about only by the save that closes it as won (CRM-684): until then it needs nothing.
    if (module === 'opportunities' && state === 'needed') return OPEN(true);
    if (!sendBy || state === 'open' || state === 'pending') return { enabled: true, state, request: state === 'needed' ? null : last, process, reasons };

    const request = await createRequest({
        process,
        module,
        entityId,
        label: recordLabel(WORKFLOW_MODULE_INFO[module], entityId, raw),
        fingerprint,
        reasons,
        discounts,
        submitter: sendBy,
    });
    const made: GateState = request.status === 'approved' ? 'open' : request.status === 'pending' || request.status === 'rejected' ? request.status : state;
    return { enabled: true, state: made, request, process, reasons };
}

// ── People ───────────────────────────────────────────────────────────────────

type Db = TransactionClient | typeof prisma;

/**
 * The people a step asks: its manager, named people, role holders and group members together (CRM-650); active,
 * non-group users, never the requester, each once, by name; at most MAX_STEP_APPROVERS.
 */
export async function stepApprovers(db: Db, step: ApprovalStep, submitter: string): Promise<string[]> {
    const person = { isActive: true, isGroupUser: false };
    const select = { username: true, fullName: true };
    const found: { username: string; fullName: string }[] = [];
    if (step.manager) {
        const row = await db.user.findUnique({ where: { username: submitter }, select: { reportsTo: { select: { ...select, ...person } } } });
        const manager = row?.reportsTo;
        if (manager && manager.isActive && !manager.isGroupUser) found.push(manager);
    }
    if (step.users.length) found.push(...(await db.user.findMany({ where: { username: { in: step.users }, ...person }, select })));
    if (step.roleIds.length) {
        const roles = await db.role.findMany({ where: { id: { in: step.roleIds } }, select: { name: true } });
        found.push(...(await usersInRoles(db, roles.map((r) => r.name))));
    }
    if (step.groupIds.length) {
        found.push(...(await db.user.findMany({ where: { ...person, securityGroups: { some: { groupId: { in: step.groupIds }, group: { isActive: true } } } }, select })));
    }
    return peopleAsked(found, submitter);
}

/** Active, non-group users holding one of the roles (role names compare normalized). */
async function usersInRoles(db: Db, roleNames: readonly string[]): Promise<{ username: string; fullName: string }[]> {
    const names = new Set(roleNames.map(normalizeRole));
    if (names.size === 0) return [];
    const everyone = await db.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { username: true, fullName: true, role: true } });
    return everyone.filter((u) => names.has(normalizeRole(u.role)));
}

/** Each person once, never the requester, by name; at most MAX_STEP_APPROVERS. */
function peopleAsked(found: readonly { username: string; fullName: string }[], submitter: string): string[] {
    const byKey = new Map<string, { username: string; fullName: string }>();
    for (const u of found) if (!same(u.username, submitter)) byKey.set(u.username.toLowerCase(), u);
    return [...byKey.values()]
        .sort((a, b) => (a.fullName || a.username).localeCompare(b.fullName || b.username))
        .slice(0, MAX_STEP_APPROVERS)
        .map((u) => u.username);
}

/** The Automation admins (who keep the approval processes), asked by a step that finds nobody else (CRM-651). */
async function automationAdmins(db: Db, submitter: string): Promise<string[]> {
    return peopleAsked(await usersInRoles(db, adminRoleNames('automation')), submitter);
}

async function nameOf(db: Db, username: string): Promise<string> {
    if (same(username, APPROVAL_USER)) return 'The CRM';
    const user = await db.user.findUnique({ where: { username }, select: { fullName: true } });
    return user?.fullName.trim() || username;
}

// ── Notices ──────────────────────────────────────────────────────────────────

const what = (request: Pick<ApprovalRequest, 'module' | 'recordLabel'>) => `${cap(WORKFLOW_MODULE_INFO[request.module as ApprovalModule]?.singular ?? 'record')} ${request.recordLabel}`;

function reasonsOf(request: Pick<ApprovalRequest, 'reasonsJson'>): string[] {
    try {
        const raw = JSON.parse(request.reasonsJson) as unknown;
        return Array.isArray(raw) ? raw.map(String) : [];
    } catch {
        return [];
    }
}

function askNotice(request: ApprovalRequest, approver: string, submitterName: string, key: string, lead = 'Approval needed'): NotificationInput {
    const reasons = reasonsOf(request);
    return {
        username: approver,
        kind: 'approval_request',
        title: `${lead}: ${what(request)}`,
        body: [`Asked by ${submitterName}`, request.processName, ...reasons].join(' · '),
        entityModule: APPROVALS_ENTITY_MODULE,
        entityId: request.id,
        actor: request.submittedBy,
        dedupeKey: `approval:${request.id}:${key}:${approver.toLowerCase()}`,
    };
}

const DECISION_LEADS: Readonly<Record<string, string>> = { approved: 'Approved', rejected: 'Rejected', recalled: 'Approval request recalled' };

/** Tells the requester how their request ended, unless they ended it themselves. It opens the record (CRM-681). */
function decisionNotice(request: ApprovalRequest, by: string, byName: string): NotificationInput | null {
    if (same(request.submittedBy, by) || same(request.submittedBy, APPROVAL_USER)) return null;
    return {
        username: request.submittedBy,
        kind: 'approval_decision',
        title: `${DECISION_LEADS[request.status] ?? 'Approval cancelled'}: ${what(request)}`,
        body: [`By ${byName}`, request.closeComment].filter(Boolean).join(' · '),
        entityModule: request.module,
        entityId: request.entityId,
        actor: by,
        dedupeKey: `approval:${request.id}:${request.status}`,
    };
}

async function send(notices: NotificationInput[]): Promise<void> {
    if (notices.length === 0) return;
    try {
        await notify(notices);
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'Approval notifications could not be written');
    }
}

// ── Steps ────────────────────────────────────────────────────────────────────

async function addTasks(tx: TransactionClient, requestId: string, step: number, approvers: readonly string[], source: TaskSource, now: Date): Promise<void> {
    if (approvers.length === 0) return;
    await tx.approvalTask.createMany({ data: approvers.map((approver) => ({ requestId, step, approver, status: 'waiting', source, createdAt: now })) });
}

/** Who a step that found nobody asks instead: the fallback approver, else (unless the process skips it) the Automation admins. */
async function standIns(tx: TransactionClient, request: ApprovalRequest): Promise<{ approvers: string[]; source: TaskSource }> {
    const process = await tx.approvalProcess.findUnique({ where: { id: request.processId }, select: { fallbackApprover: true, whenNobody: true } });
    const fallback = process?.fallbackApprover;
    if (fallback && !same(fallback, request.submittedBy)) {
        const user = await tx.user.findFirst({ where: { username: fallback, isActive: true, isGroupUser: false }, select: { username: true } });
        if (user) return { approvers: [user.username], source: 'fallback' };
    }
    // A deleted process cancels its requests, so a missing one only happens in a race: be safe and ask the admins.
    if (process?.whenNobody === 'skip') return { approvers: [], source: 'step' };
    return { approvers: await automationAdmins(tx, request.submittedBy), source: 'admins' };
}

/**
 * Starts the first step from `from` that has someone to ask. A step that finds nobody asks the fallback approver,
 * else the Automation admins, unless its process skips such steps (CRM-651). A step nobody at all can approve rejects
 * the request with the reason: it is never approved quietly. With no step left the request is approved, and a request
 * whose every step was skipped says so. `by` is who brought it here.
 */
async function advance(tx: TransactionClient, request: ApprovalRequest, from: number, by: string, comment: string | null, notices: NotificationInput[], now: Date): Promise<ApprovalRequest> {
    const steps = parseSteps(request.stepsJson);
    const submitterName = await nameOf(tx, request.submittedBy);
    let skipped = 0;
    for (let n = from; n <= steps.length; n++) {
        let approvers = await stepApprovers(tx, steps[n - 1], request.submittedBy);
        let source: TaskSource = 'step';
        if (approvers.length === 0) {
            const instead = await standIns(tx, request);
            if (instead.approvers.length === 0 && instead.source === 'admins') {
                const reason = `Nobody could be asked to approve step ${n}: no one it names is an active user other than the requester, and there is no other approver.`;
                await tx.approvalRequest.update({ where: { id: request.id }, data: { step: n } });
                const rejected = await closeRequest(tx, { ...request, step: n }, 'rejected', APPROVAL_USER, reason, now);
                const notice = decisionNotice(rejected, APPROVAL_USER, await nameOf(tx, APPROVAL_USER));
                if (notice) notices.push(notice);
                return rejected;
            }
            ({ approvers, source } = instead);
        }
        if (approvers.length === 0) {
            skipped++;
            continue;
        }
        await addTasks(tx, request.id, n, approvers, source, now);
        await tx.approvalRequest.update({ where: { id: request.id }, data: { step: n, stepStartedAt: now, remindedAt: null, escalatedAt: null } });
        const started = { ...request, step: n, stepStartedAt: now, remindedAt: null, escalatedAt: null };
        approvers.forEach((approver) => notices.push(askNotice(started, approver, submitterName, `s${n}`)));
        return started;
    }
    const allSkipped = from === 1 && skipped === steps.length;
    const note = comment ?? (allSkipped ? 'Every step was skipped: nobody could be asked to approve it.' : skipped ? `${skipped} step${skipped > 1 ? 's were' : ' was'} skipped: nobody could be asked.` : null);
    const approved = await closeRequest(tx, request, 'approved', by, note, now);
    const notice = decisionNotice(approved, by, await nameOf(tx, by));
    if (notice) notices.push(notice);
    return approved;
}

interface NewRequest {
    process: ApprovalProcessDef;
    module: ApprovalModule;
    entityId: string;
    label: string;
    fingerprint: string;
    reasons: string[];
    discounts: DiscountOver[];
    submitter: string;
    /** Set when the caller's save put a deal at Approval Pending: the stage it goes back to (CRM-682). */
    returnStage?: string | null;
}

/** Makes the request and starts its first step, in the caller's transaction. */
async function openRequest(tx: TransactionClient, input: NewRequest, notices: NotificationInput[]): Promise<ApprovalRequest> {
    const { process, module, entityId } = input;
    const now = new Date();
    const created = await tx.approvalRequest.create({
        data: {
            processId: process.id,
            processName: process.name,
            module,
            entityType: WORKFLOW_MODULE_INFO[module].entityType,
            entityId,
            recordLabel: input.label.slice(0, 300),
            openKey: openKeyOf(module, entityId),
            status: 'pending',
            stepsJson: JSON.stringify(process.steps),
            step: 1,
            stepStartedAt: now,
            fingerprint: input.fingerprint,
            reasonsJson: JSON.stringify(input.reasons),
            discountsJson: JSON.stringify(input.discounts),
            returnStage: input.returnStage ?? null,
            submittedBy: input.submitter,
            submittedAt: now,
        },
    });
    await auditService.record(tx, {
        entityType: 'ApprovalRequest',
        entityId: created.id,
        action: 'CREATE',
        changedBy: input.submitter,
        changes: { recordLabel: created.recordLabel, module, process: process.name, reasons: input.reasons },
    });
    const started = await advance(tx, created, 1, APPROVAL_USER, null, notices, now);
    if (started.status === 'pending') {
        await setApprovalStatus(tx, { module, entityId, status: 'Waiting for Approval', processId: process.id, requestId: created.id, by: input.submitter });
    }
    return started;
}

/**
 * What follows once a request's change is committed: what waits for whom is read again on the dashboards, which keep
 * their numbers for a while, the notices go out, and an approved deal closes as won (CRM-682).
 */
async function settle(request: ApprovalRequest, notices: NotificationInput[]): Promise<void> {
    // The Sales Stage of a deal that waited moved with its request.
    await (request.returnStage === null ? cacheService.invalidateAreas('dashboard') : cacheService.invalidateEntityCaches('opportunities'));
    await send(notices);
    if (request.returnStage !== null && request.status === 'approved') await closeApprovedDeal(request);
}

/** `openRequest` in a transaction of its own. Two callers at once: the second gets the first one's request. */
async function createRequest(input: NewRequest): Promise<ApprovalRequest> {
    const notices: NotificationInput[] = [];
    try {
        const request = await runInTransaction((tx) => openRequest(tx, input, notices));
        await settle(request, notices);
        return request;
    } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        const pending = await prisma.approvalRequest.findUnique({ where: { openKey: openKeyOf(input.module, input.entityId) } });
        if (!pending) throw err;
        return pending;
    }
}

// ── Closing a deal as won (CRM-682) ──────────────────────────────────────────

/** A deal sent for approval by its save. */
export interface SentDeal {
    /** False when the request ended at once (nobody to ask): the deal's stage moved on, so the save's answer is read again. */
    waiting: boolean;
    /** Once the save is committed: notifies the approvers and closes a deal approved at once. */
    finish(): Promise<void>;
}

/** A deal about to be saved as Closed Won that isn't approved: why, and what sends it for approval with the save. */
export interface ClosingHold extends ApprovalNeed {
    state: Exclude<GateState, 'open'>;
    /**
     * Sends the saved deal for approval in the save's own transaction. `won`: the saved record as the won deal it
     * becomes; `returnStage`: where it goes back to unless it is approved (null: its stage doesn't follow the request).
     * `finish` follows once the save is committed. `note`: what the approver is told ahead of the reasons.
     */
    send(tx: TransactionClient, won: Record<string, unknown> & { id: string }, submitter: string, returnStage: string | null, note?: string): Promise<SentDeal>;
}

/**
 * Whether a deal may be saved as Closed Won with these values: null when it may. `before` is the deal as it was saved,
 * when it is Closed Won already: an edit that changes nothing the process reads isn't held.
 */
export async function closingHold(entityId: string | null, deal: Record<string, unknown>, before?: Record<string, unknown>): Promise<ClosingHold | null> {
    if (!(await loadApprovals()).enabled) return null;
    const processes = await activeProcesses(prisma, 'opportunities');
    if (processes.length === 0) return null;
    const found = await assess('opportunities', entityId, deal, processes, personBehind(deal));
    if (!found || found.state === 'open' || !found.process.holds.includes('closedWon')) return null;
    const { process, state, reasons, discounts, fingerprint } = found;
    if (before) {
        const was = await assess('opportunities', entityId, before, processes, personBehind(before));
        if (was?.process.id === process.id && was.fingerprint === fingerprint) return null;
    }
    return {
        state,
        reasons,
        discounts,
        async send(tx, won, submitter, returnStage, note) {
            const notices: NotificationInput[] = [];
            const covered = coveredValues(process, await readable('opportunities', won, new Date()));
            const label = recordLabel(WORKFLOW_MODULE_INFO.opportunities, won.id, won);
            const request = await openRequest(tx, { process, module: 'opportunities', entityId: won.id, label, fingerprint: covered, reasons: note ? [note, ...reasons] : reasons, discounts, submitter, returnStage }, notices);
            return { waiting: request.status === 'pending', finish: () => settle(request, notices) };
        },
    };
}

// ── Decisions ────────────────────────────────────────────────────────────────

/** An approver's decision on the step being decided. A rejection ends the request; the last approval moves it on. */
export async function decideRequest(id: string, user: AuthUser, approve: boolean, comment: string | null): Promise<ApprovalRequest> {
    const notices: NotificationInput[] = [];
    const result = await runInTransaction(async (tx) => {
        await acquireLocks(tx, [`approval-request:${id}`]);
        const request = await tx.approvalRequest.findUnique({ where: { id } });
        if (!request) throw HttpError.notFound('Approval request not found');
        if (request.status !== 'pending') throw alreadyClosed(request.status);
        const tasks = await tx.approvalTask.findMany({ where: { requestId: id, step: request.step } });
        const mine = tasks.find((t) => t.status === 'waiting' && same(t.approver, user.username));
        if (!mine) throw HttpError.forbidden('You are not asked to approve this request.');
        const now = new Date();
        const status = approve ? 'approved' : 'rejected';
        await tx.approvalTask.update({ where: { id: mine.id }, data: { status, comment, decidedAt: now } });
        await auditService.record(tx, {
            entityType: 'ApprovalRequest',
            entityId: id,
            action: 'UPDATE',
            changedBy: user.username,
            changes: { recordLabel: request.recordLabel, [`step${request.step}`]: { from: 'Waiting', to: `${approve ? 'Approved' : 'Rejected'}${comment ? `: ${comment}` : ''}` } },
        });
        const step = parseSteps(request.stepsJson)[request.step - 1];
        const outcome = stepOutcome(
            step?.mode ?? 'any',
            tasks.map((t) => ({ status: t.id === mine.id ? status : (t.status as TaskStatus), source: t.source as TaskSource })),
        );
        if (outcome === 'waiting') return request;
        if (outcome === 'rejected') {
            const rejected = await closeRequest(tx, request, 'rejected', user.username, comment, now);
            const notice = decisionNotice(rejected, user.username, await nameOf(tx, user.username));
            if (notice) notices.push(notice);
            return rejected;
        }
        await tx.approvalTask.updateMany({ where: { requestId: id, step: request.step, status: 'waiting' }, data: { status: 'closed', decidedAt: now } });
        return advance(tx, request, request.step + 1, user.username, comment, notices, now);
    });
    await settle(result, notices);
    return result;
}

/** The requester (or an Automation admin who isn't asked to approve it, and then the requester is told) takes the request back: the record can be changed again. */
export async function recallRequest(id: string, user: AuthUser, comment: string | null): Promise<ApprovalRequest> {
    const notices: NotificationInput[] = [];
    const recalled = await runInTransaction(async (tx) => {
        await acquireLocks(tx, [`approval-request:${id}`]);
        const request = await tx.approvalRequest.findUnique({ where: { id } });
        if (!request) throw HttpError.notFound('Approval request not found');
        if (request.status !== 'pending') throw alreadyClosed(request.status);
        const tasks = await tx.approvalTask.findMany({ where: { requestId: id }, select: { approver: true } });
        const reader = { username: user.username, automationAdmin: hasAdminArea(user, 'automation') };
        if (!mayRecall(reader, request.submittedBy, tasks.map((t) => t.approver))) throw HttpError.forbidden('Only the person who asked for the approval can recall it.');
        const closed = await closeRequest(tx, request, 'recalled', user.username, comment);
        const notice = decisionNotice(closed, user.username, await nameOf(tx, user.username));
        if (notice) notices.push(notice);
        return closed;
    });
    await settle(recalled, notices);
    return recalled;
}

// ── Held actions ────────────────────────────────────────────────────────────

/** The holds of the process behind a standing: the one that applies, else the pending request's. */
export async function holdsOf(module: ApprovalModule, standing: ApprovalStanding): Promise<HoldAction[]> {
    if (standing.process) return standing.process.holds;
    const processId = standing.request?.processId;
    if (!processId) return [...MODULE_HOLDS[module]];
    const row = await prisma.approvalProcess.findUnique({ where: { id: processId }, select: { holdsJson: true } });
    return parseHolds(module, row?.holdsJson ?? null);
}

/** Whether a record is held from `hold`: approvals on, its process holds it, and it isn't approved. */
export async function approvalHold(module: string, entityId: string, hold: HoldAction): Promise<{ state: Exclude<GateState, 'open'> } | null> {
    if (!isApprovalModule(module) || !MODULE_HOLDS[module].includes(hold)) return null;
    const standing = await approvalStanding(module, entityId);
    if (standing.state === 'open') return null;
    if (!(await holdsOf(module, standing)).includes(hold)) return null;
    return { state: standing.state };
}

/**
 * A held action (CRM-653): a record's PDF, its customer email, converting a lead, closing a deal as won. 409
 * APPROVAL_REQUIRED unless the record needs no approval, has it, or its process doesn't hold that action.
 */
export async function assertApproved(module: string, entityId: string, hold: HoldAction): Promise<void> {
    const held = await approvalHold(module, entityId, hold);
    if (!held || !isApprovalModule(module)) return;
    throw new HttpError(heldText(held.state, WORKFLOW_MODULE_INFO[module].singular, hold), StatusCodes.CONFLICT, { code: 'APPROVAL_REQUIRED' });
}

// ── Record events ────────────────────────────────────────────────────────────

/**
 * The record events handler (registered by the `crm-events` worker): a saved record's Approval Status follows its new
 * values. It never sends the record for approval (CRM-678).
 */
export const approvalRecordEventHandler: RecordEventHandler = {
    name: 'approvals',
    accepts: (event: RecordEvent) => (event.type === 'created' || event.type === 'updated') && isApprovalModule(event.module),
    handle: async (event: RecordEvent) => {
        if (isApprovalModule(event.module)) await approvalStanding(event.module, event.entityId);
    },
};

// ── Reminders and escalation ─────────────────────────────────────────────────

export interface ApprovalSweepResult {
    looked: number;
    reminded: number;
    escalated: number;
}

/**
 * Every 15 minutes on the `crm-events` queue: pending requests whose step has waited the process's reminder span (in
 * business hours) remind the people still asked, again after each such span; a step past the escalation span also
 * asks the escalation person (or each waiting approver's manager), once.
 */
export async function sweepApprovals(now = new Date()): Promise<ApprovalSweepResult> {
    const result: ApprovalSweepResult = { looked: 0, reminded: 0, escalated: 0 };
    if (!(await loadApprovals()).enabled) return result;
    const rows = (await prisma.approvalProcess.findMany({ where: { OR: [{ reminderHours: { not: null } }, { escalateHours: { not: null } }] } })) as ApprovalProcessRow[];
    if (rows.length === 0) return result;
    const processes = new Map(rows.map((r) => [r.id, toProcessDef(r)]));
    const requests = await prisma.approvalRequest.findMany({ where: { status: 'pending', processId: { in: [...processes.keys()] } }, orderBy: { stepStartedAt: 'asc' }, take: SWEEP_BATCH });
    if (requests.length === 0) return result;
    const calendar = await businessCalendar(requests[0].stepStartedAt);
    for (const request of requests) {
        result.looked++;
        const process = processes.get(request.processId) as ApprovalProcessDef;
        try {
            const waited = businessMinutesBetween(calendar, request.stepStartedAt, now);
            if (process.escalateHours && !request.escalatedAt && waited >= process.escalateHours * 60 && (await escalate(request, process, now))) result.escalated++;
            const sinceReminder = businessMinutesBetween(calendar, request.remindedAt ?? request.stepStartedAt, now);
            if (process.reminderHours && sinceReminder >= process.reminderHours * 60 && (await remind(request, now))) result.reminded++;
        } catch (err) {
            logger.error({ requestId: request.id, err: (err as Error).message }, 'Approval reminder failed on a request');
        }
    }
    return result;
}

const waitingApprovers = async (db: Db, request: ApprovalRequest): Promise<string[]> =>
    (await db.approvalTask.findMany({ where: { requestId: request.id, step: request.step, status: 'waiting' }, select: { approver: true } })).map((t) => t.approver);

async function remind(request: ApprovalRequest, now: Date): Promise<boolean> {
    // The stamp is the claim: two workers never both remind.
    const claimed = await prisma.approvalRequest.updateMany({ where: { id: request.id, status: 'pending', step: request.step, remindedAt: request.remindedAt }, data: { remindedAt: now } });
    if (claimed.count === 0) return false;
    const approvers = await waitingApprovers(prisma, request);
    const submitterName = await nameOf(prisma, request.submittedBy);
    await send(approvers.map((approver) => askNotice(request, approver, submitterName, `s${request.step}:r${now.getTime()}`, 'Still waiting for your approval')));
    return approvers.length > 0;
}

async function escalate(request: ApprovalRequest, process: ApprovalProcessDef, now: Date): Promise<boolean> {
    const notices: NotificationInput[] = [];
    await runInTransaction(async (tx) => {
        await acquireLocks(tx, [`approval-request:${request.id}`]);
        const claimed = await tx.approvalRequest.updateMany({ where: { id: request.id, status: 'pending', step: request.step, escalatedAt: null }, data: { escalatedAt: now } });
        if (claimed.count === 0) return;
        const tasks = await tx.approvalTask.findMany({ where: { requestId: request.id, step: request.step }, select: { approver: true, status: true } });
        const waiting = tasks.filter((t) => t.status === 'waiting').map((t) => t.approver);
        const person = { isActive: true, isGroupUser: false };
        const targets = process.escalateTo
            ? await tx.user.findMany({ where: { username: process.escalateTo, ...person }, select: { username: true } })
            : await tx.user.findMany({ where: { ...person, directReports: { some: { username: { in: waiting } } } }, select: { username: true } });
        const asked = new Set([...tasks.map((t) => t.approver.toLowerCase()), request.submittedBy.toLowerCase()]);
        const added = targets.map((u) => u.username).filter((u) => !asked.has(u.toLowerCase()));
        if (added.length === 0) return;
        await addTasks(tx, request.id, request.step, added, 'escalation', now);
        await auditService.record(tx, {
            entityType: 'ApprovalRequest',
            entityId: request.id,
            action: 'UPDATE',
            changedBy: APPROVAL_USER,
            changes: { recordLabel: request.recordLabel, [`step${request.step}`]: { from: 'Waiting', to: `Escalated to ${added.join(', ')}` } },
        });
        const submitterName = await nameOf(tx, request.submittedBy);
        added.forEach((approver) => notices.push(askNotice(request, approver, submitterName, `s${request.step}:esc`, 'Escalated for your approval')));
    });
    await send(notices);
    return notices.length > 0;
}
