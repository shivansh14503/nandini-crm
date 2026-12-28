import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { ApprovalRequest, ApprovalTask } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { ConditionField } from '../conditions/core/conditions.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import type { DiscountOver } from '../discount-policy/discountPolicy.core.js';
import { WORKFLOW_MODULE_INFO, WORKFLOW_RUNTIME } from '../workflows/workflow.modules.js';
import { canAccessRecord, hasAdminArea } from '../shared/accessControl.js';
import { canEditRecord, VIEW_ONLY_RECORD_MESSAGE, type EditableRow } from '../shared/recordEditAccess.js';
import { APPROVAL_USER, type ApprovalModule, type HoldAction, type RequestStatus, type TaskSource, type TaskStatus } from './approval.constants.js';
import { describeStep, mayRecall, type GateState } from './approval.core.js';
import { approvalStanding, fillFigures, holdsOf } from './approval.engine.js';
import { approvalConditionFields, parseSteps } from './approval.processes.js';
import { loadApprovals } from './approval.setting.js';
import type { adminRequestListSchema, myRequestListSchema } from './approval.validator.js';

/**
 * What the approval screens read (AUT-03): a request with its steps and people, a record's standing for its drawer,
 * a person's lists (waiting for me, sent by me, decided by me), the admin's request log and the process editor's
 * options.
 */

export interface ApprovalTaskDto {
    approver: string;
    approverName: string;
    status: TaskStatus;
    source: TaskSource;
    comment: string | null;
    decidedAt: string | null;
}

export interface ApprovalStepDto {
    /** From 1. */
    step: number;
    /** Who the step asks, in words. */
    label: string;
    mode: 'any' | 'all';
    /** done: passed; current: being decided; upcoming: not started; skipped: nobody could be asked. */
    state: 'done' | 'current' | 'upcoming' | 'skipped';
    tasks: ApprovalTaskDto[];
}

export interface ApprovalRequestDto {
    id: string;
    module: ApprovalModule;
    entityId: string;
    /** The record's page. */
    recordHref: string;
    recordLabel: string;
    /** "Quotation". */
    recordType: string;
    processName: string;
    status: RequestStatus;
    step: number;
    steps: ApprovalStepDto[];
    /** The entry conditions that held. */
    reasons: string[];
    /** The reasons that are discounts over the policy, as figures (CRM-736); empty for a request that ended before they were kept. */
    discounts: DiscountOver[];
    submittedBy: string;
    submittedByName: string;
    submittedAt: string;
    closedAt: string | null;
    closedByName: string | null;
    closeComment: string | null;
    /** The reader is asked to decide the current step. */
    canDecide: boolean;
    /** The reader may take the request back (its requester, or an Automation admin who isn't one of its approvers). */
    canRecall: boolean;
}

export interface RecordApprovalDto {
    enabled: boolean;
    state: GateState;
    /** The pending request, or the last one for the record's present values. */
    request: ApprovalRequestDto | null;
    /** The record's earlier requests, newest first (at most 10). */
    history: ApprovalRequestDto[];
    /** "Send for approval" is offered: approval is needed, or the last request was rejected or recalled. Never for an opportunity (CRM-684). */
    canSubmit: boolean;
    /** What the record can't do until it is approved (CRM-653); empty while it is approved or needs no approval. */
    holds: HoldAction[];
    /** Why it needs approval, in words, while "Send for approval" is offered (CRM-679); a pending request has its own. */
    reasons: string[];
}

type RequestWithTasks = ApprovalRequest & { tasks: ApprovalTask[] };

/**
 * Whether the reader may edit the record (only they ask for its approval, CRM-489). A sub-opportunity has no owner of
 * its own: its parent's owner and creator decide, with the Sub-opportunities row of the role (CRM-639).
 */
function canEdit(user: AuthUser, module: ApprovalModule, row: EditableRow): boolean {
    if (module !== 'sub-opportunities') return canEditRecord(user, module, row);
    const sub = row as EditableRow & { opportunityCreatedBy?: string };
    return canAccessRecord(user, { assignedTo: sub.assignedTo, createdBy: sub.opportunityCreatedBy }, 'sub-opportunities', 'edit');
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const cap = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`;

function parseList(json: string): string[] {
    try {
        const raw = JSON.parse(json) as unknown;
        return Array.isArray(raw) ? raw.map(String) : [];
    } catch {
        return [];
    }
}

function parseDiscounts(json: string | null): DiscountOver[] {
    if (!json) return [];
    try {
        const raw = JSON.parse(json) as unknown;
        return Array.isArray(raw) ? (raw as DiscountOver[]) : [];
    } catch {
        return [];
    }
}

interface Names {
    users: Map<string, string>;
    roles: Map<number, string>;
    groups: Map<number, string>;
}

/** Display names of everyone and everything the requests mention, read once. */
async function namesFor(requests: readonly RequestWithTasks[]): Promise<Names> {
    const usernames = new Set<string>();
    const roleIds = new Set<number>();
    const groupIds = new Set<number>();
    for (const request of requests) {
        usernames.add(request.submittedBy);
        if (request.closedBy) usernames.add(request.closedBy);
        request.tasks.forEach((t) => usernames.add(t.approver));
        for (const step of parseSteps(request.stepsJson)) {
            step.users.forEach((u) => usernames.add(u));
            step.roleIds.forEach((r) => roleIds.add(r));
            step.groupIds.forEach((g) => groupIds.add(g));
        }
    }
    const [users, roles, groups] = await Promise.all([
        usernames.size ? prisma.user.findMany({ where: { username: { in: [...usernames] } }, select: { username: true, fullName: true } }) : Promise.resolve([]),
        roleIds.size ? prisma.role.findMany({ where: { id: { in: [...roleIds] } }, select: { id: true, name: true } }) : Promise.resolve([]),
        groupIds.size ? prisma.securityGroup.findMany({ where: { id: { in: [...groupIds] } }, select: { id: true, name: true } }) : Promise.resolve([]),
    ]);
    return {
        users: new Map([[APPROVAL_USER, 'The CRM'], ...users.map((u): [string, string] => [u.username.toLowerCase(), u.fullName.trim() || u.username])]),
        roles: new Map(roles.map((r) => [r.id, r.name])),
        groups: new Map(groups.map((g) => [g.id, g.name])),
    };
}

function toRequestDto(request: RequestWithTasks, names: Names, user: AuthUser): ApprovalRequestDto {
    const module = request.module as ApprovalModule;
    const name = (username: string) => names.users.get(username.toLowerCase()) ?? username;
    const pending = request.status === 'pending';
    const steps = parseSteps(request.stepsJson).map((step, i): ApprovalStepDto => {
        const n = i + 1;
        const tasks = request.tasks.filter((t) => t.step === n).sort((a, b) => Number(a.id - b.id));
        // A step without tasks before the current one, or where the request ended, found nobody to ask.
        const state = n === request.step && pending ? 'current' : tasks.length > 0 ? 'done' : n < request.step || request.status === 'approved' || (n === request.step && request.status === 'rejected') ? 'skipped' : 'upcoming';
        return {
            step: n,
            label: describeStep(step, names),
            mode: step.mode,
            state,
            tasks: tasks.map((t) => ({
                approver: t.approver,
                approverName: name(t.approver),
                status: t.status as TaskStatus,
                source: t.source as TaskSource,
                comment: t.comment,
                decidedAt: t.decidedAt ? t.decidedAt.toISOString() : null,
            })),
        };
    });
    return {
        id: request.id,
        module,
        entityId: request.entityId,
        recordHref: `/${module}/${encodeURIComponent(request.entityId)}`,
        recordLabel: request.recordLabel,
        recordType: cap(WORKFLOW_MODULE_INFO[module]?.singular ?? 'record'),
        processName: request.processName,
        status: request.status as RequestStatus,
        step: request.step,
        steps,
        reasons: parseList(request.reasonsJson),
        discounts: parseDiscounts(request.discountsJson),
        submittedBy: request.submittedBy,
        submittedByName: name(request.submittedBy),
        submittedAt: request.submittedAt.toISOString(),
        closedAt: request.closedAt ? request.closedAt.toISOString() : null,
        closedByName: request.closedBy ? name(request.closedBy) : null,
        closeComment: request.closeComment,
        canDecide: pending && request.tasks.some((t) => t.step === request.step && t.status === 'waiting' && same(t.approver, user.username)),
        canRecall: pending && mayRecall({ username: user.username, automationAdmin: hasAdminArea(user, 'automation') }, request.submittedBy, request.tasks.map((t) => t.approver)),
    };
}

async function toDtos(requests: RequestWithTasks[], user: AuthUser): Promise<ApprovalRequestDto[]> {
    if (requests.length === 0) return [];
    const [names, shown] = await Promise.all([
        namesFor(requests),
        Promise.all(requests.map(async (r) => (r.discountsJson === null && r.status === 'pending' && r.module === 'opportunities' ? { ...r, discountsJson: await fillFigures(r) } : r))),
    ]);
    return shown.map((r) => toRequestDto(r, names, user));
}

export interface RequestPage {
    items: ApprovalRequestDto[];
    nextCursor: string | null;
}

/** Keyset page by `submittedAt` then id, newest first. */
async function page(where: object, cursor: string | undefined, limit: number, user: AuthUser): Promise<RequestPage> {
    const [at, id] = cursor ? cursor.split('|') : [];
    const before = at && id && !Number.isNaN(Date.parse(at)) ? { OR: [{ submittedAt: { lt: new Date(at) } }, { submittedAt: new Date(at), id: { lt: id } }] } : {};
    const rows = await prisma.approvalRequest.findMany({
        where: { AND: [where, before] },
        include: { tasks: true },
        orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
    });
    const shown = rows.slice(0, limit);
    const last = shown[shown.length - 1];
    return { items: await toDtos(shown, user), nextCursor: rows.length > limit && last ? `${last.submittedAt.toISOString()}|${last.id}` : null };
}

export interface ApprovalOptions {
    /** Fields the entry conditions can test. */
    fields: ConditionField[];
    roles: { id: number; name: string }[];
    groups: { id: number; name: string }[];
}

export const approvalService = {
    /** The process editor's pickers. People come from the shared user lookup. */
    async options(module: ApprovalModule): Promise<ApprovalOptions> {
        const [fields, roles, groups] = await Promise.all([
            approvalConditionFields(module),
            prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
            prisma.securityGroup.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        ]);
        return { fields, roles, groups };
    },

    /** Whether approvals are on, and how many requests wait for the reader's decision (the navbar's Approvals button). */
    async summary(user: AuthUser): Promise<{ enabled: boolean; waiting: number }> {
        const [settings, waiting] = await Promise.all([
            loadApprovals(),
            prisma.approvalRequest.count({ where: { status: 'pending', tasks: { some: { approver: user.username, status: 'waiting' } } } }),
        ]);
        return { enabled: settings.enabled, waiting };
    },

    async mine(query: z.infer<typeof myRequestListSchema>, user: AuthUser): Promise<RequestPage> {
        const where =
            query.tab === 'sent'
                ? { submittedBy: user.username }
                : query.tab === 'decided'
                  ? { tasks: { some: { approver: user.username, status: { in: ['approved', 'rejected'] } } } }
                  : { status: 'pending', tasks: { some: { approver: user.username, status: 'waiting' } } };
        return page(where, query.cursor, query.limit, user);
    },

    /** The admin's log: every request, newest first. */
    async adminList(query: z.infer<typeof adminRequestListSchema>, user: AuthUser): Promise<RequestPage> {
        const where = { ...(query.module ? { module: query.module } : {}), ...(query.status ? { status: query.status } : {}), ...(query.processId ? { processId: query.processId } : {}) };
        return page(where, query.cursor, query.limit, user);
    },

    /**
     * One request, for the people it concerns: its requester, anyone asked, an Automation admin, or whoever may open
     * the record. An approver needs no access to the record itself: the request says what is asked and why.
     */
    async get(id: string, user: AuthUser): Promise<ApprovalRequestDto> {
        const request = await prisma.approvalRequest.findUnique({ where: { id }, include: { tasks: true } });
        if (!request) throw HttpError.notFound('Approval request not found');
        const involved = same(request.submittedBy, user.username) || request.tasks.some((t) => same(t.approver, user.username)) || hasAdminArea(user, 'automation');
        if (!involved) await WORKFLOW_RUNTIME[request.module as ApprovalModule].service.getById(request.entityId, user);
        return (await toDtos([request], user))[0];
    },

    /** A record's standing, for its drawer and page. The reader must be able to open the record. */
    async record(module: ApprovalModule, entityId: string, user: AuthUser): Promise<RecordApprovalDto> {
        const dto = (await WORKFLOW_RUNTIME[module].service.getById(entityId, user)) as EditableRow;
        const standing = await approvalStanding(module, entityId);
        const rows = await prisma.approvalRequest.findMany({ where: { module, entityId }, include: { tasks: true }, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }], take: 11 });
        if (!standing.enabled && rows.length === 0) return { enabled: false, state: 'open', request: null, history: [], canSubmit: false, holds: [], reasons: [] };
        const dtos = await toDtos(rows, user);
        const holds = standing.enabled && standing.state !== 'open' ? await holdsOf(module, standing) : [];
        const current = standing.request ? (dtos.find((d) => d.id === standing.request?.id) ?? null) : null;
        return {
            enabled: standing.enabled,
            state: standing.state,
            request: current,
            history: dtos.filter((d) => d.id !== current?.id).slice(0, 10),
            // Only someone who may edit the record asks for its approval (CRM-489); an opportunity's only by closing it as won (CRM-684).
            canSubmit: module !== 'opportunities' && (standing.state === 'needed' || standing.state === 'rejected' || standing.state === 'recalled') && canEdit(user, module, dto),
            holds,
            reasons: standing.state === 'open' ? [] : standing.reasons,
        };
    },

    /** "Send for approval": asks (again) for the record as it is now. The user must be able to edit this record (CRM-489). */
    async submit(module: ApprovalModule, entityId: string, user: AuthUser): Promise<RecordApprovalDto> {
        if (module === 'opportunities') throw HttpError.conflict(`An opportunity is sent for approval when its Sales Stage is changed to ${CLOSED_WON_STAGE}.`);
        if (!canEdit(user, module, (await WORKFLOW_RUNTIME[module].service.getById(entityId, user)) as EditableRow)) throw HttpError.forbidden(VIEW_ONLY_RECORD_MESSAGE);
        const standing = await approvalStanding(module, entityId, user.username);
        if (!standing.enabled) throw HttpError.conflict('Approvals are switched off.');
        return this.record(module, entityId, user);
    },
};
