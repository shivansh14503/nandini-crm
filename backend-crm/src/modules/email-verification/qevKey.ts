import { ENV } from '../../config/env.js';
import { connectorSnapshot } from '../integrations/connector.store.js';

/**
 * Which QuickEmailVerification API key the checks use (INT-07): the key saved on Admin › Integrations (sealed in the
 * Connector table), else the server's QUICKEMAILVERIFICATION_API_KEY. Switched off on the hub = no key (free checks
 * only); a saved key that can't be opened (encryption key missing or rotated away) = no key, never the server's.
 */
export type QevKeySource = 'page' | 'server' | null;

export function qevKeyState(): { key: string | undefined; source: QevKeySource; switchedOff: boolean; unreadable: boolean } {
    const c = connectorSnapshot('quickemailverification');
    if (c.saved && !c.enabled) return { key: undefined, source: null, switchedOff: true, unreadable: false };
    if (c.unreadable) return { key: undefined, source: null, switchedOff: false, unreadable: true };
    if (c.secrets.apiKey) return { key: c.secrets.apiKey, source: 'page', switchedOff: false, unreadable: false };
    const server = ENV.EMAIL_VERIFICATION.QEV_API_KEY;
    return { key: server, source: server ? 'server' : null, switchedOff: false, unreadable: false };
}

/** The key provider calls use now (undefined: only the free local checks run). */
export const qevApiKey = (): string | undefined => qevKeyState().key;
