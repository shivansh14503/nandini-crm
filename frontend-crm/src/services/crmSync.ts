import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * Global CRM Synchronization Service & Hooks
 *
 * Provides reactive event broadcasting and window/tab focus synchronization
 * across all master views, side drawers, and detail pages in the CRM.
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
 * Subscribes to window focus, document visibility change, cross-tab storage updates,
 * local CRM sync events, and BroadcastChannel messages.
 * Debounces calls to prevent rapid duplicate re-renders.
 */
export function subscribeCrmSync(onSync: () => void, debounceMs = 50): () => void {
    if (typeof window === 'undefined') {
        return () => {};
    }

    let timer: ReturnType<typeof setTimeout> | null = null;

    const triggerSync = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            onSync();
        }, debounceMs);
    };

    const handleFocus = () => {
        triggerSync();
    };

    const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
            triggerSync();
        }
    };

    const handleStorage = (e: StorageEvent) => {
        // Check for any CRM-related key changes
        if (
            !e.key ||
            e.key.includes('crm') ||
            e.key.includes('org') ||
            e.key.includes('lead') ||
            e.key.includes('opp') ||
            e.key.includes('quote') ||
            e.key.includes('contact') ||
            e.key.includes('product')
        ) {
            triggerSync();
        }
    };

    const handleCustomEvent = () => {
        triggerSync();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(CRM_SYNC_EVENT, handleCustomEvent);

    let channelListener: ((ev: MessageEvent) => void) | null = null;
    if (syncChannel) {
        channelListener = () => triggerSync();
        syncChannel.addEventListener('message', channelListener);
    }

    return () => {
        if (timer) clearTimeout(timer);
        window.removeEventListener('focus', handleFocus);
        document.removeEventListener('visibilitychange', handleVisibility);
        window.removeEventListener('storage', handleStorage);
        window.removeEventListener(CRM_SYNC_EVENT, handleCustomEvent);
        if (syncChannel && channelListener) {
            syncChannel.removeEventListener('message', channelListener);
        }
    };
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

let crmDataVersion = 0;

const subscribeCrmDataVersion = (onChange: () => void) =>
    subscribeCrmUpdates(() => {
        crmDataVersion += 1;
        onChange();
    });

/**
 * Counter that changes whenever any CRM entity is updated (this tab or another). Use it as a memo
 * dependency for values derived from several entities at once, such as related-module counts.
 */
export function useCrmDataVersion(): number {
    return useSyncExternalStore(subscribeCrmDataVersion, () => crmDataVersion, () => 0);
}

/**
 * React hook that triggers a re-fetch or re-evaluation whenever the browser
 * gains focus, the tab becomes visible, or any CRM entity is updated.
 */
export function useCrmSync(callback: () => void, deps: React.DependencyList = []): void {
    const callbackRef = useRef(callback);
    useEffect(() => {
        callbackRef.current = callback;
    });

    useEffect(() => {
        const unsubscribe = subscribeCrmSync(() => {
            callbackRef.current();
        });
        return unsubscribe;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
}
