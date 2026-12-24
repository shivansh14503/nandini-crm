import { prisma } from '../../config/prisma.js';

/**
 * The emails people sent (Pulse, CRM-689): those written in the CRM, and those of their own mailbox that email logging
 * filed under a record. One sent from the CRM through the person's own mailbox is in both, and counts once.
 */

export interface SentEmail {
    id: string;
    username: string;
    at: Date;
    subject: string;
    /** Written in the CRM. Else it is known from the person's mailbox, whose subjects not everybody may read. */
    fromCrm: boolean;
    record: { module: string; id: string } | null;
}

/** A mail server passes a message on a little after it was written. */
const SAME_WITHIN_MS = 10 * 60_000;
/** Subjects are kept at different lengths in the two tables. */
const subjectKey = ({ username, subject }: SentEmail) => `${username.toLowerCase()}:${subject.trim().slice(0, 200).toLowerCase()}`;

/** The logged emails that aren't the mailbox's copy of one written in the CRM, with those. Oldest first. Pure. */
export function withoutCopies(written: readonly SentEmail[], logged: readonly SentEmail[]): SentEmail[] {
    const bySubject = Map.groupBy(written, subjectKey);
    // Each email of the CRM has one copy: two with the same subject have two.
    const used = new Set<SentEmail>();
    const others = logged.filter((email) => {
        const own = bySubject.get(subjectKey(email))?.find((one) => !used.has(one) && Math.abs(one.at.getTime() - email.at.getTime()) <= SAME_WITHIN_MS);
        if (own) used.add(own);
        return !own;
    });
    return [...written, ...others].sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The emails `usernames` sent between two moments, the oldest first. */
export async function emailsBetween(usernames: readonly string[], from: Date, to: Date): Promise<SentEmail[]> {
    if (usernames.length === 0) return [];
    const names = [...usernames];
    const [written, copies] = await Promise.all([
        prisma.recordEmail.findMany({ where: { sentBy: { in: names }, createdAt: { gte: from, lt: to } }, select: { id: true, sentBy: true, createdAt: true, subject: true, module: true, recordId: true } }),
        prisma.loggedEmailCopy.findMany({
            where: { username: { in: names }, direction: 'out', email: { sentAt: { gte: from, lt: to } } },
            select: { username: true, email: { select: { id: true, sentAt: true, subject: true, links: { select: { module: true, recordId: true }, orderBy: { createdAt: 'asc' }, take: 1 } } } },
        }),
    ]);
    return withoutCopies(
        written.map((row) => ({ id: row.id, username: row.sentBy, at: row.createdAt, subject: row.subject, fromCrm: true, record: { module: row.module, id: row.recordId } })),
        copies.map(({ username, email }) => ({ id: email.id, username, at: email.sentAt, subject: email.subject, fromCrm: false, record: email.links[0] ? { module: email.links[0].module, id: email.links[0].recordId } : null })),
    );
}
