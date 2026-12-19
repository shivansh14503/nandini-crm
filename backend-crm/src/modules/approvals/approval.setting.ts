import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Approvals on / off (admin plan AUT-03, Jira CRM-419; Admin › Automation › Approvals). Off by default: no record
 * needs approval, whatever processes exist. Turning it off cancels the requests still waiting, so no record stays
 * locked, and clears every record's Approval Status. A company setting of the settings registry (Automation area).
 */

export interface ApprovalSettings {
    enabled: boolean;
}

export const approvalSettingsSchema = z.object({ enabled: z.boolean() }) satisfies z.ZodType<ApprovalSettings>;

export const defaultApprovals = (): ApprovalSettings => ({ enabled: false });

export const APPROVALS_SETTING = defineSetting<ApprovalSettings>({
    key: 'automation.approvals',
    area: 'automation',
    label: 'Approvals',
    schema: approvalSettingsSchema,
    defaultValue: defaultApprovals,
    afterChange: async (value) => {
        if (value.enabled) return;
        const { cancelPendingRequests } = await import('./approval.requests.js');
        await cancelPendingRequests({}, 'Approvals were turned off');
        // No record needs or has an approval any more (CRM-652).
        const { clearApprovalStatuses } = await import('./approval.status.js');
        await clearApprovalStatuses();
    },
});

/** The setting in force. Never throws: when it can't be read approvals are off. */
export async function loadApprovals(): Promise<ApprovalSettings> {
    try {
        return await settingsService.read(APPROVALS_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Approval settings could not be read; approvals are off');
        return defaultApprovals();
    }
}
