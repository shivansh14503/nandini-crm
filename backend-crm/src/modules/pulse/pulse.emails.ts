import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';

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
    const [written, logged] = await Promise.all([
        prisma.recordEmail.findMany({ where: { sentBy: { in: [...usernames] }, createdAt: { gte: from, lt: to } }, select: { id: true, sentBy: true, createdAt: true, subject: true, module: true, recordId: true } }),
        // Joined: read as relations, every email would be a parameter, and SQL Server takes 2,100.
        prisma.$queryRaw<{ id: string; username: string; at: Date; subject: string; module: string | null; recordId: string | null }[]>(Prisma.sql`
            SELECT [e].[id], [c].[username], [e].[sentAt] AS [at], [e].[subject], [link].[module], [link].[recordId]
            FROM [dbo].[LoggedEmailCopy] AS [c]
            JOIN [dbo].[LoggedEmail] AS [e] ON [e].[id] = [c].[emailId]
            OUTER APPLY (SELECT TOP 1 [l].[module], [l].[recordId] FROM [dbo].[LoggedEmailLink] AS [l] WHERE [l].[emailId] = [e].[id] ORDER BY [l].[createdAt], [l].[id]) AS [link]
            WHERE [c].[direction] = 'out' AND [e].[sentAt] >= ${from} AND [e].[sentAt] < ${to} AND ${inJsonList(Prisma.sql`[c].[username]`, usernames)}`),
    ]);
    return withoutCopies(
        written.map((row) => ({ id: row.id, username: row.sentBy, at: row.createdAt, subject: row.subject, fromCrm: true, record: { module: row.module, id: row.recordId } })),
        logged.map(({ module, recordId, ...email }) => ({ ...email, fromCrm: false, record: module && recordId ? { module, id: recordId } : null })),
    );
}
