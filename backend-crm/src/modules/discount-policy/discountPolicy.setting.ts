import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { defaultDiscountPolicy, type DiscountPolicy } from './discountPolicy.core.js';

/**
 * The discount policy (Jira CRM-696; Admin › Sales setup › Discount policy). Off by default: no discount needs approval.
 * A company setting of the settings registry (Sales setup area).
 */

export const discountPolicySchema = z
    .object({
        enabled: z.boolean(),
        defaultPercent: z
            .number({ error: 'Enter the default permissible discount as a percentage.' })
            .min(0, { message: 'A percentage cannot be negative.' })
            .max(100, { message: 'A percentage cannot exceed 100.' })
            .refine((n) => Math.round(n * 100) === Number((n * 100).toFixed(6)), { message: 'Use at most 2 decimals.' })
            .nullable(),
        checkProducts: z.boolean(),
        checkCombined: z.boolean(),
        countCommission: z.boolean(),
        countLumpSum: z.boolean(),
    })
    .superRefine((policy, ctx) => {
        if (!policy.enabled) return;
        if (policy.defaultPercent === null) ctx.addIssue({ code: 'custom', path: ['defaultPercent'], message: 'Enter the default permissible discount before you switch the policy on.' });
        if (!policy.checkProducts && !policy.checkCombined) ctx.addIssue({ code: 'custom', path: ['checkProducts'], message: 'Pick at least one check, or switch the policy off.' });
    }) satisfies z.ZodType<DiscountPolicy>;

export const DISCOUNT_POLICY_SETTING = defineSetting<DiscountPolicy>({
    key: 'sales.discountPolicy',
    area: 'sales',
    label: 'Discount policy',
    schema: discountPolicySchema,
    defaultValue: defaultDiscountPolicy,
    afterChange: async (value) => {
        if (!value.enabled) return;
        const { ensureDiscountApprovalProcess } = await import('./discountPolicy.service.js');
        await ensureDiscountApprovalProcess();
    },
});

/** The policy in force. Never throws: when it can't be read there is no policy. */
export async function loadDiscountPolicy(): Promise<DiscountPolicy> {
    try {
        return await settingsService.read(DISCOUNT_POLICY_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'The discount policy could not be read; no discount needs approval');
        return defaultDiscountPolicy();
    }
}
