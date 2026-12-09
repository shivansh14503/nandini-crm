import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * How customer emails go out (COM-01; Admin › Email › Outbound Email › Customer emails, Channels area). A company
 * setting of the settings registry (versioned saves, audited as Configuration). Frontend `types/customerEmail.types.ts`
 * mirrors the key.
 */

export interface CustomerEmailSettings {
    /**
     * Gmail only: send from the user's own mailbox (the service account sends as them, so the email is in their Sent
     * folder) when their address is on the sender's domain. Off: from the company sender with the user's name, replies
     * to the user's address.
     */
    sendAsUser: boolean;
}

export const customerEmailSettingsSchema = z.object({
    sendAsUser: z.boolean({ error: 'Send from the user’s own mailbox must be on or off.' }),
}) satisfies z.ZodType<CustomerEmailSettings>;

/** Built-in: from the company sender (works with every provider and needs nothing more in Google Workspace). */
export const defaultCustomerEmailSettings = (): CustomerEmailSettings => ({ sendAsUser: false });

export const CUSTOMER_EMAIL_SETTING = defineSetting<CustomerEmailSettings>({
    key: 'email.customerEmails',
    area: 'channels',
    label: 'Customer emails',
    schema: customerEmailSettingsSchema,
    defaultValue: defaultCustomerEmailSettings,
});

/** The settings in force. Never throws: unreadable settings send from the company sender. */
export async function loadCustomerEmailSettings(): Promise<CustomerEmailSettings> {
    try {
        return await settingsService.read(CUSTOMER_EMAIL_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Customer email settings could not be read; sending from the company sender');
        return defaultCustomerEmailSettings();
    }
}
