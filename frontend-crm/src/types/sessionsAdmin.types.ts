/** One session of anyone (GET /api/admin/sessions, Admin › Sessions › Who's signed in; backend sessionsAdmin.dto.ts). */
export interface AdminSessionDto {
    /** The session's JWT id. */
    id: string;
    userId: number;
    username: string | null;
    /** Full name, else username; null when the user row is gone. */
    name: string | null;
    role: string | null;
    /** The person's profile photo URL, null when they have none. */
    photoUrl?: string | null;
    /** The admin's own session (can't be signed out here). */
    current: boolean;
    ip: string | null;
    userAgent: string | null;
    /** "Chrome on Windows". */
    device: string;
    createdAt: string | null;
    /** Last request seen, to the minute; null for sessions opened before it was kept. */
    lastSeenAt: string | null;
    expiresAt: string | null;
    /** When it ends however active (the longest session). */
    endsAt: string | null;
    /** Idle timeout in minutes; 0 = none. */
    idleMinutes: number;
    /** Username of the admin signed in as this person with "Sign in as" (SEC-11c); null for the person's own session. */
    impersonatedBy: string | null;
}

export interface AdminSessionsResponse {
    /** False when sessions can't be read (Redis down). */
    available: boolean;
    /** More sessions exist than were listed. */
    more: boolean;
    sessions: AdminSessionDto[];
}
