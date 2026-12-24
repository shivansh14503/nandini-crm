import type { DiscountRules } from '@/lib/line-items/discountBenefit';

/** Discount policy (Jira CRM-696). Mirrors backend modules/discount-policy (discountPolicy.core.ts, discountPolicy.service.ts). */

export const DISCOUNT_POLICY_SETTING_KEY = 'sales.discountPolicy';

/** An admin's setting: when an opportunity's discounts need approval. */
export interface DiscountPolicy extends DiscountRules {
    enabled: boolean;
}

/** Off, and without a permissible discount: an admin enters it, there is no built-in one. */
export const defaultDiscountPolicy = (): DiscountPolicy => ({
    enabled: false,
    defaultPercent: null,
    checkProducts: true,
    checkCombined: true,
    countCommission: true,
    countLumpSum: true,
});

/** Whether the approvals the policy relies on are in place. */
export interface DiscountPolicyStatus {
    /** Approvals are switched on: without them the policy checks nothing. */
    approvalsEnabled: boolean;
    /** An active approval process of the opportunities tests the policy and holds Closed Won. */
    asked: boolean;
}
