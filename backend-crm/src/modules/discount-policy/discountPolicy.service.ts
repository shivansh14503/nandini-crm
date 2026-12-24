import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { decimalToNumber } from '../../utils/mappers.js';
import { loadApprovals } from '../approvals/approval.setting.js';
import { APPROVAL_USER } from '../audit/auditUsers.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { discountBenefit, type DiscountProduct } from '../shared/discountBenefit.js';
import { DISCOUNT_APPROVAL_PROCESS_NAME, DISCOUNT_BREACH_FIELD, discountBreaches, isDiscountBreachField, type DiscountBreaches, type DiscountPolicy } from './discountPolicy.core.js';
import { loadDiscountPolicy } from './discountPolicy.setting.js';

/**
 * The discount policy at work (Jira CRM-696): what an opportunity has over it, for the approvals engine, which reads it
 * as condition fields and decides who approves; and the approval process that asks. Nothing is refused by the policy
 * itself, and quotations aren't checked.
 */

/** An opportunity as its lines and money are read: its DTO, or the values a save is about to store. */
interface DealLine {
    productId?: string | null;
    productName: string;
    grossAmount: number;
    discountAmount: number;
}

async function productsById(ids: readonly string[]): Promise<Map<string, DiscountProduct>> {
    if (ids.length === 0) return new Map();
    const rows = await prisma.product.findMany({ where: { id: { in: [...ids] } }, select: { id: true, maxDiscount: true, maxDiscountPercent: true } });
    return new Map(rows.map((row) => [row.id, { maxDiscount: row.maxDiscount, maxDiscountPercent: row.maxDiscountPercent === null ? null : decimalToNumber(row.maxDiscountPercent) }]));
}

/** What an opportunity has over the policy, by approval condition field ({} when nothing, or while the policy is off). */
export async function dealDiscountBreaches(deal: Record<string, unknown>): Promise<DiscountBreaches> {
    const policy = await loadDiscountPolicy();
    if (!policy.enabled) return {};
    const lines = Array.isArray(deal.lineItems) ? (deal.lineItems as DealLine[]) : [];
    const products = await productsById([...new Set(lines.map((line) => line.productId).filter((id): id is string => Boolean(id)))]);
    const benefit = discountBenefit(
        {
            lines: lines.map((line) => ({ productName: line.productName, grossAmount: line.grossAmount, discountAmount: line.discountAmount, product: line.productId ? products.get(line.productId) : null })),
            commission: deal.commission as string | null | undefined,
            commissionAmount: deal.commissionAmount as number | null | undefined,
            lumpSumDiscount: deal.lumpSumDiscount as number | null | undefined,
        },
        policy,
    );
    return benefit ? discountBreaches(benefit, await companyFormatsService.load()) : {};
}

/** Makes the approval process of what the engine does by itself. */
const ACTOR: AuthUser = { id: 0, username: APPROVAL_USER, role: SUPER_ADMIN_ROLE };

/** The opportunities' approval processes that test the policy. */
async function policyProcesses() {
    const { approvalProcessesService } = await import('../approvals/approval.processes.js');
    const { conditionFieldKeys } = await import('../approvals/approval.core.js');
    return (await approvalProcessesService.list('opportunities')).filter((process) => conditionFieldKeys(process.conditions).some(isDiscountBreachField));
}

/**
 * A policy that is on needs an approval process that asks for it. When no process of the opportunities tests the
 * policy, one is made: the requester's manager approves, and an admin with no manager needs no approval. The admin can
 * change it in Admin › Automation › Approvals.
 */
export async function ensureDiscountApprovalProcess(): Promise<void> {
    if ((await policyProcesses()).length > 0) return;
    const { approvalProcessesService } = await import('../approvals/approval.processes.js');
    await approvalProcessesService.create(
        {
            module: 'opportunities',
            name: DISCOUNT_APPROVAL_PROCESS_NAME,
            description: 'Made by the discount policy: an opportunity over its permissible discounts waits for the manager of the person who closes it as won.',
            isActive: true,
            conditions: { match: 'all', conditions: [{ field: DISCOUNT_BREACH_FIELD, op: 'is', value: 'yes' }] },
            steps: [{ manager: true, users: [], roleIds: [], groupIds: [], mode: 'any' }],
            reminderHours: null,
            escalateHours: null,
            escalateTo: null,
            fallbackApprover: null,
            whenNobody: 'admins',
            exemptAdmins: true,
            holds: null,
        },
        ACTOR,
    );
}

export interface DiscountPolicyStatus {
    /** Approvals are switched on: without them the policy checks nothing. */
    approvalsEnabled: boolean;
    /** An active approval process of the opportunities tests the policy and holds Closed Won. */
    asked: boolean;
}

export const discountPolicyService = {
    /** The policy as it works now, for the opportunity form: off while no approval process would ask for it. */
    async current(): Promise<DiscountPolicy> {
        const policy = await loadDiscountPolicy();
        if (!policy.enabled) return policy;
        const { approvalsEnabled, asked } = await discountPolicyService.status();
        return { ...policy, enabled: approvalsEnabled && asked };
    },

    /** Whether the approvals the policy relies on are in place, for the admin page. */
    async status(): Promise<DiscountPolicyStatus> {
        const [approvals, processes] = await Promise.all([loadApprovals(), policyProcesses()]);
        return { approvalsEnabled: approvals.enabled, asked: processes.some((process) => process.isActive && process.holds.includes('closedWon')) };
    },
};
