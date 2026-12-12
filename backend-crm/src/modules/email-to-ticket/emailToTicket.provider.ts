import { loadEnrolmentContext, providerServing } from '../calendar-sync/enrolment.js';
import { mailProviderUsable } from '../email-log/emailLog.ingest.js';
import { isMailProvider } from '../email-log/providers/registry.js';
import type { MailProviderKey } from '../email-log/providers/types.js';

/**
 * The mail connection that reads a support address (SVC-02): the Google Workspace or Microsoft 365 provider whose
 * domains include the address's domain (Admin › Integrations › Calendar & email), when it is switched on with
 * credentials; the dev-only test provider for domains no real one claims. Null when none can read it.
 */
export async function mailProviderFor(address: string): Promise<MailProviderKey | null> {
    const provider = providerServing(address, null, await loadEnrolmentContext());
    return provider && isMailProvider(provider) && (await mailProviderUsable(provider)) ? provider : null;
}
