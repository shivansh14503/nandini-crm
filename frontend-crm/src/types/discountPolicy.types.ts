/**
 * Discount policy (SAL-03, Jira CRM-424). Mirrors backend modules/discount-policy (discountPolicy.core.ts,
 * discountPolicy.service.ts).
 */

export const DISCOUNT_POLICY_SETTING_KEY = 'sales.discountPolicy';

/** Modules with line items and a Lump Sum Discount. */
export const DISCOUNT_POLICY_MODULES = ['quotations', 'opportunities'] as const;
export type DiscountPolicyModule = (typeof DISCOUNT_POLICY_MODULES)[number];

/** Over the limit: `block` refuses the save; `approval` saves and sends the record for approval. */
export const DISCOUNT_POLICY_ACTIONS = ['block', 'approval'] as const;
export type DiscountPolicyAction = (typeof DISCOUNT_POLICY_ACTIONS)[number];

export const MAX_POLICY_ROLES = 100;

export interface DiscountLimits {
    /** Highest discount on one line, as a % of its Gross Amount; null: no limit. */
    lineDiscountPercent: number | null;
    /** Highest Lump Sum Discount, as a % of the Total Taxable Amount; null: no limit. */
    lumpSumPercent: number | null;
    /** A line may sell below its product's MSP after the line's discount. */
    belowMsp: boolean;
}

export interface RoleDiscountLimits extends DiscountLimits {
    roleId: number;
}

export interface DiscountPolicy {
    enabled: boolean;
    action: DiscountPolicyAction;
    modules: DiscountPolicyModule[];
    /** Every role without a row of its own. */
    everyone: DiscountLimits;
    roles: RoleDiscountLimits[];
}

export const defaultDiscountPolicy = (): DiscountPolicy => ({
    enabled: false,
    action: 'block',
    modules: [...DISCOUNT_POLICY_MODULES],
    everyone: { lineDiscountPercent: null, lumpSumPercent: null, belowMsp: true },
    roles: [],
});

export interface DiscountPolicyOptions {
    roles: { id: number; name: string }[];
    /** "Send for approval" only works while approvals are switched on. */
    approvalsEnabled: boolean;
}

/** The reader's own limits; `action` is what happens over them as things stand now. */
export interface MyDiscountLimits extends DiscountLimits {
    enabled: boolean;
    /** Some products have a Maximum Discount of their own (Own limit or No limit, CRM-669) in place of these. */
    productLimits: boolean;
    action: DiscountPolicyAction;
    modules: DiscountPolicyModule[];
}
