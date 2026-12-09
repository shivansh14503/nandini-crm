/**
 * Browser notifications (COM-02): the contract of `/api/me/push` (backend-crm/src/modules/push/push.routes.ts,
 * docs/api-plan.md).
 */

export interface PushDevice {
    id: string;
    /** "Chrome on Windows". */
    label: string;
    createdAt: string;
    lastSentAt: string | null;
}

export interface PushStatus {
    /** The server can send browser notifications (a key pair is in force). */
    available: boolean;
    /** Why not: no keys set up, or the stored keys can't be opened. */
    reason: 'no_keys' | 'keys_unreadable' | null;
    /** The key browsers subscribe with (null while unavailable). */
    publicKey: string | null;
    devices: PushDevice[];
}

/** `PushSubscription.toJSON()` of this browser. */
export interface BrowserSubscriptionJson {
    endpoint: string;
    keys: { p256dh: string; auth: string };
}
