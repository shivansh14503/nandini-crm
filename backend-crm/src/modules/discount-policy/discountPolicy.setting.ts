import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { DISCOUNT_POLICY_ACTIONS, DISCOUNT_POLICY_MODULES, MAX_POLICY_ROLES, defaultDiscountPolicy, type DiscountPolicy } from './discountPolicy.core.js';

/**
 * The discount policy (admin plan SAL-03, Jira CRM-424; Admin › Sales setup › Discount policy). Off by default: any
 * discount can be saved. A company setting of the settings registry (Sales setup area).
 */

const percent = (label: string) =>
    z
        .number({ error: `Enter ${label} as a percentage.` })
        .min(0, { message: 'A percentage cannot be negative.' })
        .max(100, { message: 'A percentage cannot exceed 100.' })
        .refine((n) => Math.round(n * 100) === n * 100, { message: 'Use at most 2 decimals.' })
        .nullable();

const limits = {
    lineDiscountPercent: percent('the line item limit'),
    lumpSumPercent: percent('the Lump Sum Discount limit'),
    belowMsp: z.boolean(),
};

export const discountPolicySchema = z
    .object({
        enabled: z.boolean(),
        action: z.enum(DISCOUNT_POLICY_ACTIONS),
        modules: z
            .array(z.enum(DISCOUNT_POLICY_MODULES))
            .min(1, { message: 'Pick at least one module.' })
            .transform((list) => DISCOUNT_POLICY_MODULES.filter((m) => list.includes(m))),
        everyone: z.object(limits),
        roles: z.array(z.object({ roleId: z.number().int().positive(), ...limits })).max(MAX_POLICY_ROLES, { message: `At most ${MAX_POLICY_ROLES} roles.` }),
    })
    .superRefine((policy, ctx) => {
        const seen = new Set<number>();
        policy.roles.forEach((row, i) => {
            if (seen.has(row.roleId)) ctx.addIssue({ code: 'custom', path: ['roles', i, 'roleId'], message: 'Each role can have one row.' });
            seen.add(row.roleId);
        });
    }) satisfies z.ZodType<DiscountPolicy>;

export const DISCOUNT_POLICY_SETTING = defineSetting<DiscountPolicy>({
    key: 'sales.discountPolicy',
    area: 'sales',
    label: 'Discount policy',
    schema: discountPolicySchema,
    defaultValue: defaultDiscountPolicy,
    afterChange: async (value) => {
        if (!value.enabled || value.action !== 'approval') return;
        const { ensureDiscountApprovalProcesses } = await import('./discountPolicy.service.js');
        await ensureDiscountApprovalProcesses(value);
    },
});

/** The policy in force. Never throws: when it can't be read there is no policy. */
export async function loadDiscountPolicy(): Promise<DiscountPolicy> {
    try {
        return await settingsService.read(DISCOUNT_POLICY_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'The discount policy could not be read; no discount limits apply');
        return defaultDiscountPolicy();
    }
}
