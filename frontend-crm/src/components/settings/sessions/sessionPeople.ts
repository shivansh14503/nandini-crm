import type { AdminSessionDto } from '@/types/sessionsAdmin.types';

/** Everyone with a live session, as Admin › Sessions and the dashboard's "Signed in now" widget list them. */

export interface SignedInPerson {
    userId: number;
    name: string;
    username: string | null;
    role: string | null;
    photoUrl: string | null;
    sessions: AdminSessionDto[];
    lastActive: string | null;
}

/** Sessions grouped by person, most recently active person first (the API sorts sessions that way). Pure. */
export function groupByPerson(sessions: readonly AdminSessionDto[]): SignedInPerson[] {
    const people = new Map<number, SignedInPerson>();
    for (const s of sessions) {
        const person = people.get(s.userId) ?? {
            userId: s.userId,
            name: s.name ?? `User #${s.userId} (removed)`,
            username: s.username,
            role: s.role,
            photoUrl: s.photoUrl ?? null,
            sessions: [],
            lastActive: null,
        };
        person.sessions.push(s);
        const active = s.lastSeenAt ?? s.createdAt;
        if (active && (!person.lastActive || active > person.lastActive)) person.lastActive = active;
        people.set(s.userId, person);
    }
    return [...people.values()];
}
