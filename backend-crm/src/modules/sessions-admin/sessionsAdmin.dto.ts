import { photoUrlOf } from '../profile/profile.dto.js';
import { describeUserAgent } from '../profile/userAgent.js';
import type { UserSessionRecord } from '../auth/session.service.js';

/** One session of anyone, as Admin › Sessions › Who's signed in lists it. */
export interface AdminSessionDto {
    /** The session's JWT id. */
    id: string;
    userId: number;
    username: string | null;
    /** The person's name (full name, else username), null when the user row is gone. */
    name: string | null;
    role: string | null;
    /** The person's profile photo (`/api/user-photos/<id>`), null when they have none or the user row is gone. */
    photoUrl: string | null;
    /** The admin's own session making this request. */
    current: boolean;
    ip: string | null;
    userAgent: string | null;
    /** "Chrome on Windows". */
    device: string;
    createdAt: string | null;
    lastSeenAt: string | null;
    expiresAt: string | null;
    /** When the session ends however active (the longest session); null for sessions from before it was kept. */
    endsAt: string | null;
    idleMinutes: number;
    /** Username of the admin signed in as this person (Sign in as, SEC-11c); null for the person's own session. */
    impersonatedBy: string | null;
}

export interface AdminSessionsResponse {
    /** False when Redis can't be read: nothing is listed and nothing can be signed out. */
    available: boolean;
    /** More sessions exist than were listed. */
    more: boolean;
    sessions: AdminSessionDto[];
}

export interface SessionOwner {
    id: number;
    username: string;
    fullName: string | null;
    role: string;
    photo?: { id: string } | null;
}

/** Most recently active first (else newest sign-in), then by person. Pure. */
export function toAdminSessionDtos(records: readonly UserSessionRecord[], owners: ReadonlyMap<number, SessionOwner>, current: { userId: number; jti: string }): AdminSessionDto[] {
    const activity = (s: AdminSessionDto) => s.lastSeenAt ?? s.createdAt ?? '';
    return records
        .map((r): AdminSessionDto => {
            const owner = owners.get(r.userId);
            return {
                id: r.jti,
                userId: r.userId,
                username: owner?.username ?? null,
                name: owner ? owner.fullName?.trim() || owner.username : null,
                role: owner?.role ?? null,
                photoUrl: photoUrlOf(owner?.photo?.id),
                current: r.userId === current.userId && r.jti === current.jti,
                ip: r.ip,
                userAgent: r.userAgent,
                device: describeUserAgent(r.userAgent),
                createdAt: r.createdAt,
                lastSeenAt: r.lastSeenAt,
                expiresAt: r.expiresAt,
                endsAt: r.endsAt,
                idleMinutes: r.idleMinutes,
                impersonatedBy: r.impersonatorUsername ?? null,
            };
        })
        .sort((a, b) => activity(b).localeCompare(activity(a)) || (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id));
}
