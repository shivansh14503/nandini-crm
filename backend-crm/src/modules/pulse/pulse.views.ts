import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { isRedisReady, redis } from '../../config/redis.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import { currentAuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { usernamesAbove } from '../roles/hierarchy.js';

/**
 * Who looked at whose activity (Pulse, CRM-711): every view of a tab about several people, of somebody else's day and of
 * where people are is an entry of the audit log (VIEW on `PulseView`), one per visit; so is each ping for somebody's
 * location, every time (CRM-728). The Pulse exports, which the audit log has
 * anyway, are listed with them. Read by the holders of the admin area Pulse, without what people above them looked at or
 * who looked at theirs (CRM-724). Someone's own day isn't logged.
 */

export const PULSE_VIEW_ENTITY = 'PulseView';
/** The `entityId` of a screen about several people; a day has the username of its person. */
const SEVERAL = '*';

/** The screens about several people. */
const SEVERAL_SCREENS = ['overview', 'now', 'team', 'usage', 'exports', 'signed-in-as', 'neglected', 'location'] as const;
/** The screens about one person: their day, their places on a day, and a ping for where they are. */
const PERSON_SCREENS = ['day', 'places', 'ping'] as const;
type PersonScreen = (typeof PERSON_SCREENS)[number];

interface Viewed {
    username: string;
    name: string;
}

/** What was opened. `day` = one person's day, or several of them; `places` = where they were on one. */
export type PulseScreenView =
    | { screen: 'now' | 'neglected' | 'location'; team: string | null; people: number }
    | { screen: 'overview' | 'team' | 'usage' | 'exports' | 'signed-in-as'; team: string | null; people: number; from: string; to: string }
    | { screen: 'day' | 'places'; person: Viewed; from: string; to: string };

/** Asking for the same again within this long is still the same visit: an open Right now asks each 30 seconds. */
export const VISIT_SECONDS = 30 * 60;

/** Until when each visit goes on, while Redis can't say. */
const visits = new Map<string, number>();
const MAX_VISITS = 10_000;

/** Pure but for the memory it is given: whether this begins a visit; it goes on for VISIT_SECONDS from now either way. */
export function beginsVisitIn(memory: Map<string, number>, key: string, now: number): boolean {
    const begins = (memory.get(key) ?? 0) <= now;
    if (memory.size >= MAX_VISITS) for (const [other, until] of memory) if (until <= now) memory.delete(other);
    memory.set(key, now + VISIT_SECONDS * 1000);
    return begins;
}

async function beginsVisit(key: string): Promise<boolean> {
    if (isRedisReady()) {
        try {
            const [first] = (await redis.multi().set(key, 1, 'EX', VISIT_SECONDS, 'NX').expire(key, VISIT_SECONDS).exec()) ?? [];
            if (first && !first[0]) return first[1] === 'OK';
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Pulse views are told apart in this process only');
        }
    }
    return beginsVisitIn(visits, key, Date.now());
}

/** Writes the view down unless it goes on from one that is written down already. Asked before anything is sent. */
export async function noteView(viewer: AuthUser, view: PulseScreenView): Promise<void> {
    const ofPerson = 'person' in view;
    if (!ofPerson && view.people === 0) return;
    // Not how many people there are: that changes during a visit.
    const what = [ofPerson ? view.person.username : view.team, ...('from' in view ? [view.from, view.to] : [])];
    if (!(await beginsVisit(`pulse:view:${JSON.stringify([viewer.id, currentAuditOrigin()?.impersonatedBy ?? null, view.screen, ...what])}`))) return;
    await auditService.enqueue({
        entityType: PULSE_VIEW_ENTITY,
        entityId: ofPerson ? view.person.username : SEVERAL,
        action: 'VIEW',
        changedBy: viewer.username,
        changes: ofPerson ? { screen: view.screen, name: view.person.name, from: view.from, to: view.to } : view,
    });
}

/** Writes down that `viewer` asked where somebody is now: each time, however soon after the last. */
export async function notePing(viewer: AuthUser, person: Viewed): Promise<void> {
    await auditService.enqueue({ entityType: PULSE_VIEW_ENTITY, entityId: person.username, action: 'VIEW', changedBy: viewer.username, changes: { screen: 'ping', name: person.name } });
}

// ── The list ─────────────────────────────────────────────────────────────────

export const viewsQuerySchema = z.object({
    /** Username of who looked. */
    viewer: z.string().trim().min(1).max(50).optional(),
    /** Username of whose day was opened. */
    person: z.string().trim().min(1).max(50).optional(),
    cursor: z.string().regex(/^\d{1,19}$/, { message: 'Invalid cursor.' }).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
});

export interface PulseViewPerson {
    username: string;
    name: string;
    photoUrl: string | null;
}

export interface PulseViewDto {
    id: string;
    at: string;
    viewer: PulseViewPerson;
    /** The admin who was signed in as the viewer. */
    impersonatedBy: PulseViewPerson | null;
    /** `export`: the Team numbers as an Excel file. */
    screen: PulseScreenView['screen'] | 'ping' | 'export';
    /** Whose day or place it was; null on a screen about several people. */
    person: PulseViewPerson | null;
    /** The manager it was narrowed to. */
    team: PulseViewPerson | null;
    /** How many people it showed; null for a file. */
    people: number | null;
    /** Rows of the file. */
    rows: number | null;
    /** The day, or the first and last one. */
    from: string | null;
    to: string | null;
    ipAddress: string | null;
}

interface ViewRow {
    id: bigint;
    createdAt: Date;
    changedBy: string;
    impersonatedBy: string | null;
    entityType: string;
    entityId: string;
    changesJson: string | null;
    ipAddress: string | null;
}

const parsed = (json: string | null): Record<string, unknown> => {
    try {
        const value: unknown = JSON.parse(json ?? '{}');
        return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
    } catch {
        return {};
    }
};
const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
const count = (value: unknown) => (typeof value === 'number' ? value : null);

/** An audit entry as a line of the list; `nameOf` finds a person by username. Pure. */
export function viewDto(row: ViewRow, nameOf: (username: string, name?: string | null) => PulseViewPerson): PulseViewDto {
    const c = parsed(row.changesJson);
    const isFile = row.entityType !== PULSE_VIEW_ENTITY;
    const screen = isFile ? 'export' : SEVERAL_SCREENS.find((one) => one === c.screen) ?? PERSON_SCREENS.find((one) => one === c.screen) ?? 'day';
    const team = text(c.team);
    // One person's day was written down as `day` once.
    const day = text(c.day);
    return {
        id: String(row.id),
        at: row.createdAt.toISOString(),
        viewer: nameOf(row.changedBy),
        impersonatedBy: row.impersonatedBy ? nameOf(row.impersonatedBy) : null,
        screen,
        person: PERSON_SCREENS.includes(screen as PersonScreen) ? nameOf(row.entityId, text(c.name)) : null,
        team: team ? nameOf(team) : null,
        people: count(c.people),
        rows: isFile ? count(c.rows) : null,
        from: text(c.from) ?? day,
        to: text(c.to) ?? day,
        ipAddress: row.ipAddress,
    };
}

const lower = (name: string) => name.trim().toLowerCase();

/** What somebody above the reader looked at, and who looked at theirs, isn't for the reader. */
const withoutAbove = (above: string[]): Prisma.AuditLogWhereInput[] =>
    // `notIn` leaves out what is null: who wasn't signed in as somebody else.
    above.length ? [{ changedBy: { notIn: above } }, { entityId: { notIn: above } }, { OR: [{ impersonatedBy: null }, { impersonatedBy: { notIn: above } }] }] : [];

/** GET /api/pulse/views: the newest first. */
export async function pulseViews(query: unknown, reader: Pick<AuthUser, 'username' | 'role'>): Promise<{ items: PulseViewDto[]; nextCursor: string | null }> {
    const { viewer, person, cursor, limit } = viewsQuerySchema.parse(query ?? {});
    const views: Prisma.AuditLogWhereInput = { entityType: PULSE_VIEW_ENTITY, ...(person ? { entityId: person } : {}) };
    const files: Prisma.AuditLogWhereInput = { entityType: 'ListExport', entityId: 'pulse' };
    const found = await prisma.auditLog.findMany({
        where: { ...(person ? views : { OR: [views, files] }), ...(viewer ? { changedBy: viewer } : {}), ...(cursor ? { id: { lt: BigInt(cursor) } } : {}), AND: withoutAbove(usernamesAbove(reader)) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        select: { id: true, createdAt: true, changedBy: true, impersonatedBy: true, entityType: true, entityId: true, changesJson: true, ipAddress: true },
    });
    const rows = found.slice(0, limit);
    const named = new Set(rows.flatMap((row) => [row.changedBy, row.impersonatedBy, row.entityId, text(parsed(row.changesJson).team)]).filter((name): name is string => name !== null && name !== SEVERAL));
    const users = await prisma.user.findMany({ where: { username: { in: [...named] } }, select: { username: true, fullName: true, photo: { select: { id: true } } } });
    const people = new Map(users.map((user) => [lower(user.username), { username: user.username, name: user.fullName.trim() || user.username, photoUrl: photoUrlOf(user.photo?.id) }]));
    return {
        items: rows.map((row) => viewDto(row, (username, name) => people.get(lower(username)) ?? { username, name: name ?? username, photoUrl: null })),
        nextCursor: found.length > limit ? String(rows[rows.length - 1].id) : null,
    };
}
