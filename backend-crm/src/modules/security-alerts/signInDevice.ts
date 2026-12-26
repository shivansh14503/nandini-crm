import { createHash } from 'node:crypto';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { normalizeIp } from '../../services/auditContext.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { formatExpiry } from '../auth/inviteEmail.render.js';
import { personVars, sendTemplatedMail } from '../email/email.templateStore.js';
import { crmUrl } from '../notifications/morningSummary.links.js';
import { notify } from '../notifications/notification.producer.js';
import { PROFILE_ENTITY_MODULE, PROFILE_SECURITY_PAGE } from '../profile/profile.links.js';
import { describeUserAgent } from '../profile/userAgent.js';
import { newDeviceTitle } from './rules.js';
import { securityAlertService } from './securityAlert.service.js';

/**
 * Sign-ins from a device a person hasn't used before (CRM-712). A device is a browser: each carries a cookie of its own
 * (auth/cookie.util.ts), of which `UserDevice` keeps the hash per person who signed in with it. On a new one
 *   - the person is told, in the bell and by email (essential: past the daily limit), as only they know whether it was them;
 *   - the Monitoring admins get a `new_device` security alert, unless the person signed in from the same address in the
 *     last 90 days: a new PC in the office is no news to them.
 * The first device ever is noted without a word. So is, for somebody who signed in before the CRM kept devices, one that
 * looks like one they used (same browser, system and address in the audit log).
 */

const DAY_MS = 86_400_000;
/** How far back earlier sign-ins count. */
const LOOK_BACK_DAYS = 90;
/** A device unused for so long is forgotten, and new again. */
export const DEVICE_KEPT_DAYS = 180;
/** Earlier sign-ins read: far more than a person has addresses. */
const SIGN_INS_READ = 1_000;
export const NEW_SIGN_IN_KIND = 'new_sign_in';

export interface SeenBefore {
    label: string;
    ip: string | null;
}

/** Addresses that say nothing about where somebody is: the API behind a proxy it isn't told to trust. */
const isLoopback = (ip: string) => ip === '::1' || ip.startsWith('127.');

/** What to make of a browser whose cookie isn't among the person's `devices`. Pure. */
export function judgeDevice(device: SeenBefore, devices: readonly SeenBefore[], signIns: readonly SeenBefore[]): { isNew: boolean; newPlace: boolean } {
    const newPlace = !device.ip || isLoopback(device.ip) || ![...devices, ...signIns].some((seen) => seen.ip === device.ip);
    if (devices.length > 0) return { isNew: true, newPlace };
    const usedBefore = signIns.some((seen) => seen.ip === device.ip && seen.label === device.label);
    return { isNew: signIns.length > 0 && !usedBefore, newPlace };
}

export interface DeviceSignIn {
    user: { id: number; username: string; email: string | null; firstName: string | null; fullName: string };
    /** The browser's cookie (auth/cookie.util.ts). */
    device: string;
    ip?: string;
    userAgent?: string;
    /** When the sign-in began: its own audit entry is no earlier sign-in. */
    at: Date;
}

/** After a successful sign-in, outside any transaction. Never throws and never holds the sign-in up. */
export async function noteSignInDevice(signIn: DeviceSignIn): Promise<void> {
    try {
        const { user, at } = signIn;
        const tokenHash = createHash('sha256').update(signIn.device).digest('hex');
        const seen: SeenBefore = { label: describeUserAgent(signIn.userAgent), ip: normalizeIp(signIn.ip) ?? null };
        const last = { label: seen.label, ipAddress: seen.ip, lastSeenAt: at };
        const known = await prisma.userDevice.updateMany({ where: { userId: user.id, tokenHash }, data: last });
        if (known.count > 0) return;

        const [devices, signIns] = await Promise.all([
            prisma.userDevice.findMany({ where: { userId: user.id }, select: { label: true, ipAddress: true } }),
            prisma.auditLog.findMany({
                where: { changedBy: user.username, action: 'LOGIN', impersonatorId: null, createdAt: { gt: new Date(at.getTime() - LOOK_BACK_DAYS * DAY_MS), lt: at } },
                select: { ipAddress: true, userAgent: true },
                orderBy: { createdAt: 'desc' },
                take: SIGN_INS_READ,
            }),
        ]);
        const row = await prisma.userDevice.create({ data: { userId: user.id, tokenHash, firstSeenAt: at, ...last } });
        const { isNew, newPlace } = judgeDevice(
            seen,
            devices.map((d) => ({ label: d.label, ip: d.ipAddress })),
            signIns.map((s) => ({ label: describeUserAgent(s.userAgent), ip: s.ipAddress })),
        );
        if (!isNew) return;
        await tellThem(signIn, row.id, seen);
        if (!newPlace) return;
        await securityAlertService.raise({
            rule: 'new_device',
            subjectKey: user.username,
            eventId: String(row.id),
            title: newDeviceTitle(user.username, seen.label, seen.ip),
            details: { username: user.username, device: seen.label, ip: seen.ip },
            eventCount: 1,
            windowStart: at,
            windowEnd: at,
            actor: user.username,
        });
    } catch (err) {
        // Two sign-ins of a new browser at once: the other one tells.
        if (isUniqueViolation(err)) return;
        logger.warn({ err: (err as Error).message, userId: signIn.user.id }, 'Could not check the device of a sign-in');
    }
}

async function tellThem({ user, at }: DeviceSignIn, deviceId: number, { label, ip }: SeenBefore): Promise<void> {
    const time = formatExpiry(at, ENV.BUSINESS_TIMEZONE);
    const from = ip ? ` from ${ip}` : '';
    const dedupeKey = `${NEW_SIGN_IN_KIND}:${deviceId}`;
    await notify([
        {
            username: user.username,
            kind: NEW_SIGN_IN_KIND,
            title: `New sign-in: ${label}`,
            body: `${time}${from}. Not you? Change your password and sign out your other sessions.`,
            entityModule: PROFILE_ENTITY_MODULE,
            actor: 'system',
            dedupeKey,
        },
    ]);
    if (!user.email) return;
    await sendTemplatedMail(NEW_SIGN_IN_KIND, {
        to: user.email,
        toUsername: user.username,
        vars: { ...personVars(user), device: label, time, ip: ip ?? 'unknown', securityUrl: crmUrl(ENV.MAIL.APP_PUBLIC_URL, PROFILE_SECURITY_PAGE) },
        dedupeKey,
        essential: true,
        deliver: 'queue',
    });
}

/** The nightly step (reminders.worker.ts). */
export async function forgetOldDevices(now = new Date()): Promise<number> {
    const { count } = await prisma.userDevice.deleteMany({ where: { lastSeenAt: { lt: new Date(now.getTime() - DEVICE_KEPT_DAYS * DAY_MS) } } });
    return count;
}
