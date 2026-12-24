import { createHash } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import type { PulseSettings } from './pulse.setting.js';

/**
 * The notice to staff (Pulse, CRM-687): while the setting asks for it, nothing is recorded about a person before they
 * accepted the text as it stands now. An acceptance is kept by the hash of its text, so changing the notice asks everyone
 * again, and changing it back asks nobody twice.
 */

/** Line ends and the space around the text don't make it another notice. */
export const noticeHash = (text: string): string => createHash('sha256').update(text.replace(/\r\n/g, '\n').trim()).digest('hex');

/** Who accepted which text, as far as this process knows; an acceptance is never taken back, so it only grows. */
const accepted = new Map<number, string>();

export async function hasAccepted(userId: number, text: string): Promise<boolean> {
    const hash = noticeHash(text);
    if (accepted.get(userId) === hash) return true;
    const row = await prisma.pulseNoticeAcceptance.findUnique({ where: { userId_noticeHash: { userId, noticeHash: hash } }, select: { userId: true } });
    if (row) accepted.set(userId, hash);
    return row !== null;
}

/** Whether anything may be recorded about the user now, as far as the notice goes. */
export const mayRecord = async (userId: number, notice: PulseSettings['notice']): Promise<boolean> => !notice.ask || hasAccepted(userId, notice.text);

export async function acceptNotice(userId: number, text: string): Promise<void> {
    const hash = noticeHash(text);
    try {
        await prisma.pulseNoticeAcceptance.create({ data: { userId, noticeHash: hash } });
    } catch (err) {
        if (!isUniqueViolation(err)) throw err;
    }
    accepted.set(userId, hash);
}

/** The users who accepted the text as it stands now, and when. */
export async function acceptances(text: string): Promise<Map<number, Date>> {
    const rows = await prisma.pulseNoticeAcceptance.findMany({ where: { noticeHash: noticeHash(text) }, select: { userId: true, acceptedAt: true } });
    return new Map(rows.map((row) => [row.userId, row.acceptedAt]));
}
