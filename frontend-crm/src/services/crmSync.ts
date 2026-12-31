/**
 * CRM update notices: a record that was created, saved or deleted is announced in this tab (a window event) and to
 * the other open tabs (a BroadcastChannel), so lists, drawers and record pages show it.
 */

export const CRM_SYNC_EVENT = 'crm:data-updated';
export const CRM_SYNC_CHANNEL_NAME = 'crm_sync_channel';

export interface CrmSyncEventDetail {
    entity?: string;
    id?: string;
    /**
     * The record as the API returned it from the write (create / update), in this tab only: QueryProvider writes it
     * into the record's detail cache and the cached list pages instead of asking the server again. Never broadcast to
     * other tabs (they refresh the record by `id`).
     */
    record?: unknown;
    timestamp: number;
}

// Global broadcast channel for immediate multi-tab synchronization
let syncChannel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
        syncChannel = new BroadcastChannel(CRM_SYNC_CHANNEL_NAME);
    } catch {
        syncChannel = null;
    }
}

/**
 * Dispatches a global notification indicating that a CRM record was created,
 * updated, or deleted. Automatically alerts all open drawers, master views,
 * and background tabs. Pass the saved `record` the API returned (create / update) so this tab's caches take it
 * as is (see `CrmSyncEventDetail.record`).
 */
export function notifyCrmUpdate(entity?: string, id?: string, record?: unknown): void {
    if (typeof window === 'undefined') return;

    const detail: CrmSyncEventDetail = {
        entity,
        id,
        timestamp: Date.now(),
    };

    try {
        window.dispatchEvent(new CustomEvent(CRM_SYNC_EVENT, { detail: record === undefined ? detail : { ...detail, record } }));
    } catch {
        // Fallback for environments where CustomEvent might fail
    }

    try {
        // Other tabs get the id only and refetch the record themselves.
        syncChannel?.postMessage(detail);
    } catch {
        // Fallback if BroadcastChannel was closed or failed
    }
}

/**
 * Subscribes to CRM update notifications with their detail: local `notifyCrmUpdate` calls in this tab
 * and BroadcastChannel messages from other tabs (a channel never receives its own posts, so each
 * update arrives exactly once).
 */
export function subscribeCrmUpdates(onUpdate: (detail: CrmSyncEventDetail) => void): () => void {
    if (typeof window === 'undefined') {
        return () => {};
    }

    const handleLocal = (event: Event) => {
        onUpdate((event as CustomEvent<CrmSyncEventDetail>).detail ?? { timestamp: Date.now() });
    };
    const handleRemote = (event: MessageEvent<CrmSyncEventDetail>) => {
        // A user switch is not a data update: AuthContext handles it (and drops every cached query).
        if (isIdentitySwitch(event.data)) return;
        onUpdate(event.data ?? { timestamp: Date.now() });
    };

    window.addEventListener(CRM_SYNC_EVENT, handleLocal);
    syncChannel?.addEventListener('message', handleRemote);

    return () => {
        window.removeEventListener(CRM_SYNC_EVENT, handleLocal);
        syncChannel?.removeEventListener('message', handleRemote);
    };
}

/**
 * "Sign in as" and back (SEC-11c): the session cookie, shared by every tab of this browser, now belongs to another
 * user. Sent on the same channel as the data updates, flagged `identitySwitch`, which `subscribeCrmUpdates` skips.
 */
export interface IdentitySwitchMessage {
    identitySwitch: true;
    /** The user the cookie now signs in as. */
    userId: number;
    timestamp: number;
}

const isIdentitySwitch = (data: unknown): data is IdentitySwitchMessage =>
    typeof data === 'object' && data !== null && (data as Partial<IdentitySwitchMessage>).identitySwitch === true;

/** Tells the other tabs that this browser now signs in as `userId` (they re-read the user and drop their cache). */
export function notifyIdentitySwitch(userId: number): void {
    try {
        syncChannel?.postMessage({ identitySwitch: true, userId, timestamp: Date.now() } satisfies IdentitySwitchMessage);
    } catch {
        // Closed or failed channel: the other tabs find out on their next request or focus.
    }
}

/** Another tab switched this browser's signed-in user ("Sign in as" or back). */
export function subscribeIdentitySwitch(onSwitch: (userId: number) => void): () => void {
    if (!syncChannel) return () => {};
    const channel = syncChannel;
    const handle = (event: MessageEvent) => {
        if (isIdentitySwitch(event.data)) onSwitch(event.data.userId);
    };
    channel.addEventListener('message', handle);
    return () => channel.removeEventListener('message', handle);
}
