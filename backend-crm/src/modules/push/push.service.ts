import { createHash } from 'node:crypto';
import webpush, { WebPushError, type PushSubscription as BrowserSubscription } from 'web-push';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { describeUserAgent } from '../profile/userAgent.js';
import { pushKeys, type PushOffReason } from './push.keys.js';
import type { PushSubscribeBody } from './push.validator.js';

/**
 * Browser push (admin plan COM-02, Jira CRM-338): the devices a user turned it on for (My Profile › Notifications ›
 * Browser notifications) and sending to them. The notification channels (notifications/notification.channels.ts) call
 * `sendPush` after a bell row is written; a send never throws and never holds up the caller for long.
 */

/** What a push carries; the service worker (frontend public/push-sw.js) shows it and opens `url` on a click. */
export interface PushMessage {
    title: string;
    body: string;
    /** App path to open (`/calendar?activity=…`), '' = the home page. */
    url: string;
    /** Same tag = the browser replaces the earlier one instead of stacking it. */
    tag: string;
}

export interface PushDeviceDto {
    id: string;
    label: string;
    createdAt: string;
    lastSentAt: string | null;
}

export interface PushStatusDto {
    /** Push can be used (a key pair is in force). */
    available: boolean;
    reason: PushOffReason;
    /** The VAPID public key browsers subscribe with (null while unavailable). */
    publicKey: string | null;
    devices: PushDeviceDto[];
}

/** How long a push service may take per message. */
const SEND_TIMEOUT_MS = 10_000;
/** How long a push service keeps a message for a browser that is offline. */
const TTL_SECONDS = 24 * 60 * 60;
/** Failed sends in a row after which a device is dropped. */
export const MAX_FAILURES = 10;
/** Push services cap the payload at about 4 KB: keep the text well under it. */
const TITLE_MAX = 120;
const BODY_MAX = 300;

export const endpointHash = (endpoint: string): string => createHash('sha256').update(endpoint).digest('hex');

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The JSON a push carries (short enough for every push service). */
export const pushPayload = (message: PushMessage): string =>
    JSON.stringify({ title: clip(message.title, TITLE_MAX), body: clip(message.body, BODY_MAX), url: message.url, tag: message.tag.slice(0, 64) });

/** 404 / 410 from the push service: the browser unsubscribed, the row is dead. */
export const isGone = (err: unknown): boolean => err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410);

const toDevice = (row: { id: string; deviceLabel: string; createdAt: Date; lastSentAt: Date | null }): PushDeviceDto => ({
    id: row.id,
    label: row.deviceLabel,
    createdAt: row.createdAt.toISOString(),
    lastSentAt: row.lastSentAt?.toISOString() ?? null,
});

const DEVICE_SELECT = { id: true, deviceLabel: true, createdAt: true, lastSentAt: true } as const;

type Row = { id: string; endpoint: string; p256dh: string; auth: string };

/** Sends one message to one device and records the outcome. Never throws. */
async function sendTo(row: Row, payload: string): Promise<boolean> {
    const { keys } = await pushKeys();
    if (!keys) return false;
    const subscription: BrowserSubscription = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
    try {
        await webpush.sendNotification(subscription, payload, {
            vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
            TTL: TTL_SECONDS,
            timeout: SEND_TIMEOUT_MS,
        });
        await prisma.pushSubscription.updateMany({ where: { id: row.id }, data: { lastSentAt: new Date(), failures: 0 } }).catch(() => undefined);
        return true;
    } catch (err) {
        if (isGone(err)) {
            await prisma.pushSubscription.deleteMany({ where: { id: row.id } }).catch(() => undefined);
        } else {
            logger.warn({ subscription: row.id, status: err instanceof WebPushError ? err.statusCode : null, err: (err as Error).message }, 'Browser push failed');
            await prisma.pushSubscription
                .updateMany({ where: { id: row.id }, data: { failures: { increment: 1 } } })
                .then(() => prisma.pushSubscription.deleteMany({ where: { id: row.id, failures: { gte: MAX_FAILURES } } }))
                .catch(() => undefined);
        }
        return false;
    }
}

const SEND_SELECT = { id: true, endpoint: true, p256dh: true, auth: true } as const;

export const pushService = {
    /** GET /api/me/push: whether push works, the public key, and the caller's devices. */
    async status(user: AuthUser): Promise<PushStatusDto> {
        const [{ keys, reason }, devices] = await Promise.all([
            pushKeys(),
            prisma.pushSubscription.findMany({ where: { userId: user.id }, select: DEVICE_SELECT, orderBy: { createdAt: 'desc' } }),
        ]);
        return { available: Boolean(keys), reason, publicKey: keys?.publicKey ?? null, devices: devices.map(toDevice) };
    },

    /** POST /api/me/push/subscriptions: this browser's subscription (moved to the caller when another user held it). */
    async subscribe(user: AuthUser, body: PushSubscribeBody, userAgent: string | undefined): Promise<PushDeviceDto> {
        const { keys } = await pushKeys();
        if (!keys) throw HttpError.badRequest('Browser notifications are not set up on the server yet.');
        const hash = endpointHash(body.endpoint);
        const data = { userId: user.id, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, deviceLabel: describeUserAgent(userAgent).slice(0, 100), failures: 0 };
        const row = await prisma.pushSubscription.upsert({ where: { endpointHash: hash }, create: { endpointHash: hash, ...data }, update: data, select: DEVICE_SELECT });
        return toDevice(row);
    },

    /** DELETE /api/me/push/subscriptions { endpoint }: this browser turned it off (no error when it wasn't on). */
    async unsubscribe(user: AuthUser, endpoint: string): Promise<void> {
        await prisma.pushSubscription.deleteMany({ where: { userId: user.id, endpointHash: endpointHash(endpoint) } });
    },

    /** DELETE /api/me/push/devices/:id: removes one of the caller's devices (another browser, e.g. a lost phone). */
    async removeDevice(user: AuthUser, id: string): Promise<void> {
        const { count } = await prisma.pushSubscription.deleteMany({ where: { id, userId: user.id } });
        if (count === 0) throw HttpError.notFound('That device is not in your list.');
    },

    /** POST /api/me/push/test: a test push to every device of the caller. */
    async test(user: AuthUser): Promise<{ sent: number; failed: number }> {
        const { keys } = await pushKeys();
        if (!keys) throw HttpError.badRequest('Browser notifications are not set up on the server yet.');
        const rows = await prisma.pushSubscription.findMany({ where: { userId: user.id }, select: SEND_SELECT });
        if (rows.length === 0) throw HttpError.badRequest('Turn browser notifications on for this device first.');
        const payload = pushPayload({ title: 'Test notification', body: 'Browser notifications work on this device.', url: '/profile?tab=notifications', tag: 'push-test' });
        const results = await Promise.all(rows.map((row) => sendTo(row, payload)));
        const sent = results.filter(Boolean).length;
        return { sent, failed: results.length - sent };
    },
};

/**
 * Sends each message to every device of its user (usernames compare without case). Never throws; returns once the
 * push services answered (each within SEND_TIMEOUT_MS).
 */
export async function sendPush(messages: readonly { username: string; message: PushMessage }[]): Promise<void> {
    if (messages.length === 0) return;
    try {
        const { keys } = await pushKeys();
        if (!keys) return;
        const usernames = [...new Set(messages.map((m) => m.username.trim().toLowerCase()))];
        const rows = await prisma.pushSubscription.findMany({ where: { user: { username: { in: usernames } } }, select: { ...SEND_SELECT, user: { select: { username: true } } } });
        if (rows.length === 0) return;
        const byUser = new Map<string, Row[]>();
        for (const row of rows) {
            const key = row.user.username.trim().toLowerCase();
            const list = byUser.get(key);
            if (list) list.push(row);
            else byUser.set(key, [row]);
        }
        await Promise.all(
            messages.flatMap(({ username, message }) => {
                const payload = pushPayload(message);
                return (byUser.get(username.trim().toLowerCase()) ?? []).map((row) => sendTo(row, payload));
            }),
        );
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Browser push could not be sent');
    }
}
