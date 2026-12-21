import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { decimalToNumber } from '../../utils/mappers.js';
import { APPROVAL_USER } from '../audit/auditUsers.js';
import { loadApprovals } from '../approvals/approval.setting.js';
import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import {
    DISCOUNT_APPROVAL_PROCESS_NAME,
    DISCOUNT_BREACH_FIELD,
    NO_LIMITS,
    breachErrors,
    breachText,
    discountBreaches,
    discountFigures,
    hasLimits,
    isDiscountPolicyModule,
    limitsFor,
    type DiscountLimits,
    type DiscountPolicy,
    type DiscountPolicyAction,
    type DiscountPolicyModule,
    type PolicyLine,
} from './discountPolicy.core.js';
import { loadDiscountPolicy } from './discountPolicy.setting.js';

/**
 * The discount policy at work (SAL-03): a save over the saver's limits is refused (`block`), or goes through and the
 * record is sent for approval (`approval`: the approvals engine reads what is over the policy as a condition field).
 */

type Db = TransactionClient | typeof prisma;

/** What a save or a saved record holds that the policy looks at. */
export interface DiscountedLines {
    lineItems: readonly PolicyLine[];
    lumpSumDiscount: number;
    /** Rupees for one unit of the record's currency; null or 1 for rupee records. */
    exchangeRate?: number | null;
}

/**
 * `approval` only works while approvals are switched on (AUT-03); until then a policy set to it blocks, so a limit is
 * never silently without effect.
 */
async function actionInForce(policy: DiscountPolicy): Promise<DiscountPolicyAction> {
    if (policy.action === 'block') return 'block';
    return (await loadApprovals()).enabled ? 'approval' : 'block';
}

async function roleLimits(db: Db, policy: DiscountPolicy, roleName: string): Promise<DiscountLimits> {
    const role = policy.roles.length > 0 && roleName ? await db.role.findFirst({ where: { name: roleName }, select: { id: true } }) : null;
    return limitsFor(policy, role?.id ?? null);
}

async function figuresOf(db: Db, record: DiscountedLines, needsMsp: boolean) {
    const ids = needsMsp ? [...new Set(record.lineItems.map((l) => l.productId).filter((id): id is string => Boolean(id)))] : [];
    const products = ids.length > 0 ? await db.product.findMany({ where: { id: { in: ids }, msp: { not: null } }, select: { id: true, msp: true } }) : [];
    const msp = new Map(products.map((p) => [p.id, p.msp ? decimalToNumber(p.msp) : 0]));
    return discountFigures(record.lineItems, record.lumpSumDiscount, msp, record.exchangeRate ?? 1);
}

/**
 * Refuses (400 with the fields at fault) a save that puts the record's discounts over the saver's limits, while the
 * policy blocks. `before`: the record as it was saved (or what a new record starts from); only what this save made
 * worse counts.
 */
export async function assertDiscountPolicy(
    tx: TransactionClient,
    module: DiscountPolicyModule,
    user: AuthUser,
    after: DiscountedLines,
    /** Read only when the policy applies to this save. */
    before?: DiscountedLines | (() => Promise<DiscountedLines | undefined>),
): Promise<void> {
    const policy = await loadDiscountPolicy();
    if (!policy.enabled || !policy.modules.includes(module)) return;
    if ((await actionInForce(policy)) !== 'block') return;
    const limits = await roleLimits(tx, policy, user.role);
    if (!hasLimits(limits)) return;
    const figures = await figuresOf(tx, after, !limits.belowMsp);
    const saved = typeof before === 'function' ? await before() : before;
    const was = saved ? { lines: saved.lineItems, figures: await figuresOf(tx, saved, !limits.belowMsp) } : undefined;
    const breaches = discountBreaches(after.lineItems, figures, limits, was);
    if (breaches.length > 0) throw HttpError.badRequest(breaches[0].message, breachErrors(breaches));
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * What a saved record has over the limits of the person who last saved it, in words ('' when nothing, or while the
 * policy doesn't send records for approval). The approvals engine tests whether there is any as the Yes / No condition
 * field `discountPolicyBreach`, gives these words to the approver, and asks again when they change.
 */
export async function discountBreachText(module: string, record: Record<string, unknown>): Promise<string> {
    if (!isDiscountPolicyModule(module)) return '';
    const policy = await loadDiscountPolicy();
    if (!policy.enabled || policy.action !== 'approval' || !policy.modules.includes(module)) return '';
    const saver = text(record.updatedBy) || text(record.createdBy);
    const user = saver ? await prisma.user.findFirst({ where: { username: saver }, select: { role: true } }) : null;
    const limits = await roleLimits(prisma, policy, user?.role ?? '');
    if (!hasLimits(limits)) return '';
    const lines = Array.isArray(record.lineItems) ? (record.lineItems as PolicyLine[]) : [];
    const exchangeRate = typeof record.exchangeRate === 'number' ? record.exchangeRate : null;
    const figures = await figuresOf(prisma, { lineItems: lines, lumpSumDiscount: Number(record.lumpSumDiscount) || 0, exchangeRate }, !limits.belowMsp);
    return breachText(discountBreaches(lines, figures, limits));
}

/** Makes the approval processes of what the engine does by itself. */
const ACTOR: AuthUser = { id: 0, username: APPROVAL_USER, role: SUPER_ADMIN_ROLE };

/**
 * A policy that sends records for approval needs an approval process that asks for it. For each of the policy's
 * modules without a process testing "Over the Discount Policy", one is made: the requester's manager approves. The
 * admin can change it in Admin › Automation › Approvals.
 */
export async function ensureDiscountApprovalProcesses(policy: DiscountPolicy): Promise<void> {
    const { approvalProcessesService } = await import('../approvals/approval.processes.js');
    const { conditionFieldKeys } = await import('../approvals/approval.core.js');
    for (const module of policy.modules) {
        const existing = await approvalProcessesService.list(module);
        if (existing.some((p) => conditionFieldKeys(p.conditions).includes(DISCOUNT_BREACH_FIELD))) continue;
        await approvalProcessesService.create(
            {
                module,
                name: DISCOUNT_APPROVAL_PROCESS_NAME,
                description: 'Made by the discount policy: a record whose discounts are over the limits of the person who saved it waits for their manager.',
                isActive: true,
                conditions: { match: 'all', conditions: [{ field: DISCOUNT_BREACH_FIELD, op: 'is', value: 'yes' }] },
                steps: [{ manager: true, users: [], roleIds: [], groupIds: [], mode: 'any' }],
                reminderHours: null,
                escalateHours: null,
                escalateTo: null,
                fallbackApprover: null,
                whenNobody: 'admins',
                holds: null,
            },
            ACTOR,
        );
    }
}

export interface MyDiscountLimits extends DiscountLimits {
    enabled: boolean;
    /** What happens over the limit, as it works now (`approval` needs approvals switched on). */
    action: DiscountPolicyAction;
    modules: DiscountPolicyModule[];
}

export interface DiscountPolicyOptions {
    roles: { id: number; name: string }[];
    /** "Send for approval" only works while approvals are switched on (AUT-03). */
    approvalsEnabled: boolean;
}

export const discountPolicyService = {
    /** What the admin page picks from. */
    async options(): Promise<DiscountPolicyOptions> {
        const [roles, approvals] = await Promise.all([prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }), loadApprovals()]);
        return { roles, approvalsEnabled: approvals.enabled };
    },


    /** The reader's own limits, for the hint on the quotation and opportunity forms. */
    async mine(user: AuthUser): Promise<MyDiscountLimits> {
        const policy = await loadDiscountPolicy();
        const limits = policy.enabled ? await roleLimits(prisma, policy, user.role) : NO_LIMITS;
        return { enabled: policy.enabled, action: await actionInForce(policy), modules: policy.modules, ...limits };
    },
};
