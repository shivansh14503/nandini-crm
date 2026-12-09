import type { BrowserSubscriptionJson } from '@/types/push.types';

/**
 * This browser's side of browser notifications (COM-02): the service worker (`public/push-sw.js`) and its Web Push
 * subscription. Browser-only; every function answers safely where push isn't supported.
 */

export const PUSH_SERVICE_WORKER_URL = '/push-sw.js';

/** What this browser can do. `ios-home-screen`: iPhone / iPad Safari, which needs the CRM added to the home screen first. */
export type BrowserPushSupport = 'supported' | 'unsupported' | 'ios-home-screen' | 'insecure';

export function browserPushSupport(): BrowserPushSupport {
    if (typeof window === 'undefined') return 'unsupported';
    if (!window.isSecureContext) return 'insecure';
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported) return ios ? 'ios-home-screen' : 'unsupported';
    return 'supported';
}

/** The browser's permission for notifications ('default' = not asked yet). */
export const notificationPermission = (): NotificationPermission => (typeof Notification === 'undefined' ? 'denied' : Notification.permission);

/** The VAPID public key (base64url) as the bytes PushManager wants. */
export function applicationServerKey(base64Url: string): Uint8Array<ArrayBuffer> {
    const padded = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(raw.length));
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
}

async function registration(): Promise<ServiceWorkerRegistration> {
    const existing = await navigator.serviceWorker.getRegistration(PUSH_SERVICE_WORKER_URL);
    return existing ?? navigator.serviceWorker.register(PUSH_SERVICE_WORKER_URL, { scope: '/' });
}

/** This browser's current subscription, or null (none, or push unsupported). */
export async function currentSubscription(): Promise<PushSubscription | null> {
    if (browserPushSupport() !== 'supported') return null;
    const reg = await navigator.serviceWorker.getRegistration(PUSH_SERVICE_WORKER_URL);
    return (await reg?.pushManager.getSubscription()) ?? null;
}

const toJson = (subscription: PushSubscription): BrowserSubscriptionJson => {
    const json = subscription.toJSON();
    return { endpoint: subscription.endpoint, keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' } };
};

/**
 * Asks for permission (when not asked yet) and subscribes this browser with `publicKey`. A subscription made with an
 * older key is replaced. Throws a message for the user when permission is refused.
 */
export async function subscribeThisBrowser(publicKey: string): Promise<BrowserSubscriptionJson> {
    const permission = notificationPermission() === 'default' ? await Notification.requestPermission() : notificationPermission();
    if (permission !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.');
    const reg = await registration();
    await navigator.serviceWorker.ready;
    const key = applicationServerKey(publicKey);
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
        const sameKey = existing.options.applicationServerKey && new Uint8Array(existing.options.applicationServerKey).every((byte, i) => byte === key[i]);
        if (sameKey) return toJson(existing);
        await existing.unsubscribe();
    }
    return toJson(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
}

/** Unsubscribes this browser; answers the endpoint it had (null when it had none). */
export async function unsubscribeThisBrowser(): Promise<string | null> {
    const subscription = await currentSubscription();
    if (!subscription) return null;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    return endpoint;
}
