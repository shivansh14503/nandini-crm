import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { runInTransaction } from '../shared/transactions.js';
import { applyUserGroups, securityGroupService } from './securityGroup.service.js';
import { userGroupIdsSchema } from './securityGroup.validator.js';

/** SecurityGroup / SecurityGroupMember / User / Role doubles on the real Prisma client (restored after each test). */
interface UserRow {
    id: number;
    username: string;
    fullName: string;
    role: string;
    isActive: boolean;
    reportsToId: number | null;
}
interface GroupRow {
    id: number;
    name: string;
    description: string | null;
    parentId: number | null;
    isActive: boolean;
    createdAt: Date;
    createdBy: string | null;
    updatedAt: Date;
    updatedBy: string | null;
}
interface MemberRow {
    groupId: number;
    userId: number;
    addedBy: string | null;
}

const ROLES = [
    { name: 'Super Admin', adminPanel: true, adminAreasJson: null, permissionsJson: null },
    { name: 'Admin', adminPanel: true, adminAreasJson: null, permissionsJson: null },
    { name: 'Users Admin', adminPanel: true, adminAreasJson: '["users"]', permissionsJson: null },
    { name: 'Data Admin', adminPanel: true, adminAreasJson: '["data"]', permissionsJson: null },
    { name: 'Sales Executive', adminPanel: false, adminAreasJson: null, permissionsJson: null },
];

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
const usersAdmin: AuthUser = { id: 2, username: 'ua', role: 'Users Admin' };

let users: UserRow[];
let groups: GroupRow[];
let members: MemberRow[];
let audits: AuditEntry[];
let writes: number;
const real = new Map<string, unknown>();

function stub(name: string, fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

type IdFilter = number | { in: number[] } | undefined;
const idMatches = (value: number, cond: IdFilter) => cond === undefined || (typeof cond === 'number' ? value === cond : cond.in.includes(value));
const memberUser = (userId: number) => {
    const u = users.find((x) => x.id === userId)!;
    return { id: u.id, username: u.username, fullName: u.fullName, role: u.role, isActive: u.isActive };
};
const groupOf = (id: number) => groups.find((g) => g.id === id)!;

function install() {
    const user = {
        findUnique: async ({ where, select }: { where: { id: number }; select: Record<string, unknown> }) => {
            const u = users.find((x) => x.id === where.id);
            if (!u) return null;
            const out: Record<string, unknown> = { id: u.id, username: u.username, role: u.role, isActive: u.isActive, fullName: u.fullName };
            if ('securityGroups' in select) {
                out.securityGroups = members
                    .filter((m) => m.userId === u.id)
                    .map((m) => ({ group: { id: m.groupId, name: groupOf(m.groupId).name, isActive: groupOf(m.groupId).isActive } }));
            }
            return out;
        },
        findMany: async ({ where }: { where?: { id?: { in: number[] } } } = {}) =>
            users.filter((u) => idMatches(u.id, where?.id)).map((u) => ({ ...memberUser(u.id), reportsToId: u.reportsToId })),
    };
    const securityGroup = {
        findMany: async ({ where }: { where?: { id?: { in: number[] } } } = {}) => groups.filter((g) => idMatches(g.id, where?.id)).map((g) => ({ ...g })),
        findUnique: async ({ where, include }: { where: { id: number }; include?: unknown }) => {
            const g = groups.find((x) => x.id === where.id);
            if (!g) return null;
            const groupMembers = members.filter((m) => m.groupId === g.id).map((m) => ({ user: memberUser(m.userId) }));
            if (!include) return { id: g.id, members: groupMembers };
            return {
                ...g,
                parent: g.parentId ? { name: groupOf(g.parentId).name } : null,
                members: groupMembers,
                _count: { children: groups.filter((c) => c.parentId === g.id).length },
            };
        },
        create: async ({ data }: { data: Omit<GroupRow, 'id' | 'isActive' | 'createdAt' | 'updatedAt'> & { members: { create: { userId: number; addedBy: string }[] } } }) => {
            writes++;
            const id = Math.max(0, ...groups.map((g) => g.id)) + 1;
            const { members: nested, ...rest } = data;
            const row: GroupRow = { ...rest, id, isActive: true, createdAt: new Date(), updatedAt: new Date() };
            groups.push(row);
            for (const m of nested.create) members.push({ groupId: id, ...m });
            return { ...row };
        },
        update: async ({ where, data }: { where: { id: number }; data: Partial<GroupRow> }) => {
            writes++;
            Object.assign(groupOf(where.id), data);
            return { ...groupOf(where.id) };
        },
        updateMany: async ({ where, data }: { where: { id: { in: number[] } }; data: Partial<GroupRow> }) => {
            writes++;
            const rows = groups.filter((g) => where.id.in.includes(g.id));
            for (const g of rows) Object.assign(g, data);
            return { count: rows.length };
        },
        delete: async ({ where }: { where: { id: number } }) => {
            writes++;
            groups = groups.filter((g) => g.id !== where.id);
        },
    };
    const securityGroupMember = {
        findMany: async () => members.map((m) => ({ groupId: m.groupId, user: { username: memberUser(m.userId).username } })),
        deleteMany: async ({ where }: { where: { groupId?: IdFilter; userId?: IdFilter } }) => {
            writes++;
            const before = members.length;
            members = members.filter((m) => !(idMatches(m.groupId, where.groupId) && idMatches(m.userId, where.userId)));
            return { count: before - members.length };
        },
        createMany: async ({ data }: { data: MemberRow[] }) => {
            writes++;
            members.push(...data.map((m) => ({ ...m })));
            return { count: data.length };
        },
    };
    const role = { findMany: async () => ROLES.map((r) => ({ ...r })) };
    const ticket = { count: async () => 0, updateMany: async () => ({ count: 0 }) };
    stub('user', user);
    stub('securityGroup', securityGroup);
    stub('securityGroupMember', securityGroupMember);
    stub('role', role);
    stub('$transaction', async (fn: (tx: unknown) => Promise<unknown>) => {
        const snapshot = { groups: groups.map((g) => ({ ...g })), members: members.map((m) => ({ ...m })), audits: [...audits] };
        try {
            return await fn({ user, securityGroup, securityGroupMember, role, ticket, $queryRaw: async () => [{ result: 0 }] });
        } catch (err) {
            groups = snapshot.groups;
            members = snapshot.members;
            audits = snapshot.audits;
            throw err;
        }
    });
    mock.method(auditService, 'record', async (_tx: unknown, entry: AuditEntry) => void audits.push(entry));
}

const group = (id: number, name: string, isActive = true): GroupRow => ({
    id,
    name,
    description: null,
    parentId: null,
    isActive,
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    createdBy: 'admin',
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedBy: 'admin',
});

const groupIdsOf = (userId: number) => members.filter((m) => m.userId === userId).map((m) => m.groupId).sort((a, b) => a - b);

async function rejectsWith(promise: Promise<unknown>, status: number, code: string, path?: string) {
    await assert.rejects(promise, (err: unknown) => {
        assert.ok(err instanceof HttpError, String(err));
        assert.equal(err.statusCode, status);
        assert.equal(err.code, code);
        if (path) assert.deepEqual(err.errors?.[0]?.path, [path]);
        return true;
    });
}

beforeEach(() => {
    users = [
        { id: 1, username: 'admin', fullName: 'Rahul Mehta', role: 'Admin', isActive: true, reportsToId: null },
        { id: 2, username: 'ua', fullName: 'Uma Admin', role: 'Users Admin', isActive: true, reportsToId: null },
        { id: 7, username: 'asha.k', fullName: 'Asha Kapoor', role: 'Sales Executive', isActive: true, reportsToId: null },
        { id: 8, username: 'ravi', fullName: 'Ravi Kumar', role: 'Sales Executive', isActive: false, reportsToId: null },
        { id: 9, username: 'boss', fullName: 'Super Boss', role: 'Super Admin', isActive: true, reportsToId: null },
        { id: 10, username: 'dana', fullName: 'Dana Data', role: 'Data Admin', isActive: true, reportsToId: null },
    ];
    groups = [group(1, 'North Zone'), group(2, 'Pune Branch'), group(3, 'Old Branch', false), group(4, 'delhi branch')];
    members = [
        { groupId: 1, userId: 7, addedBy: 'admin' },
        { groupId: 3, userId: 7, addedBy: 'admin' },
        { groupId: 1, userId: 8, addedBy: 'admin' },
        { groupId: 1, userId: 9, addedBy: 'admin' },
    ];
    audits = [];
    writes = 0;
    install();
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
});

describe('userGroupIdsSchema', () => {
    it('takes the whole list, each id once, and refuses bad ids', () => {
        assert.deepEqual(userGroupIdsSchema.parse([2, 2, 1]), [2, 1]);
        assert.deepEqual(userGroupIdsSchema.parse([]), []);
        assert.equal(userGroupIdsSchema.safeParse([0]).success, false);
        assert.equal(userGroupIdsSchema.safeParse([1.5]).success, false);
        assert.equal(userGroupIdsSchema.safeParse(Array.from({ length: 501 }, (_, i) => i + 1)).success, false);
        assert.equal(userGroupIdsSchema.safeParse(undefined).success, false);
    });
});

/** The user drawer's save runs it inside the user write's transaction. */
const setUserGroups = (actor: AuthUser, userId: number, groupIds: number[]) => runInTransaction((tx) => applyUserGroups(tx, actor, userId, groupIds));

describe('applyUserGroups', () => {
    it('adds and removes only the difference, keeps an archived group the user is already in, and audits each group and the user', async () => {
        await setUserGroups(admin, 7, [3, 4, 2]);
        assert.deepEqual(groupIdsOf(7), [2, 3, 4]);
        assert.equal(members.find((m) => m.userId === 7 && m.groupId === 2)?.addedBy, 'admin');
        assert.equal(groupOf(2).updatedBy, 'admin');
        assert.equal(groupOf(1).updatedBy, 'admin');
        assert.equal(groupOf(3).updatedAt.toISOString(), '2026-11-01T00:00:00.000Z', 'an untouched group is not bumped');
        assert.deepEqual(
            audits.map((a) => [a.entityType, a.entityId, a.action, a.changes]),
            [
                ['SecurityGroup', '4', 'UPDATE', { membersAdded: ['asha.k'] }],
                ['SecurityGroup', '2', 'UPDATE', { membersAdded: ['asha.k'] }],
                ['SecurityGroup', '1', 'UPDATE', { membersRemoved: ['asha.k'] }],
                ['User', '7', 'UPDATE', { securityGroups: { from: ['North Zone', 'Old Branch'], to: ['delhi branch', 'Old Branch', 'Pune Branch'] } }],
            ],
        );
        assert.ok(audits.every((a) => a.changedBy === 'admin'));
        // Other members of a touched group stay.
        assert.deepEqual(members.filter((m) => m.groupId === 1).map((m) => m.userId), [8, 9]);
    });

    it('writes and audits nothing when the list is unchanged', async () => {
        await setUserGroups(admin, 7, [3, 1]);
        assert.equal(writes, 0);
        assert.deepEqual(audits, []);
    });

    it('removes every group with an empty list', async () => {
        await setUserGroups(admin, 7, []);
        assert.deepEqual(groupIdsOf(7), []);
        assert.deepEqual(audits.at(-1)?.changes, { securityGroups: { from: ['North Zone', 'Old Branch'], to: [] } });
    });

    it('refuses an unknown group, and a new archived group', async () => {
        await rejectsWith(setUserGroups(admin, 7, [1, 99]), 400, 'VALIDATION_ERROR', 'groupIds');
        await assert.rejects(setUserGroups(admin, 10, [3]), /Old Branch is archived/);
        assert.deepEqual(groupIdsOf(10), []);
        assert.deepEqual(audits, []);
    });

    it("lets an inactive user leave groups but not join one", async () => {
        await assert.rejects(setUserGroups(admin, 8, [1, 2]), (err: unknown) => {
            assert.ok(err instanceof HttpError);
            assert.equal(err.code, 'VALIDATION_ERROR');
            assert.deepEqual(err.errors?.[0]?.path, ['groupIds']);
            assert.match(err.message, /Inactive users can't join groups/);
            return true;
        });
        assert.deepEqual(groupIdsOf(8), [1]);
        await setUserGroups(admin, 8, []);
        assert.deepEqual(groupIdsOf(8), []);
    });

    it('404s for an unknown user', async () => {
        await rejectsWith(setUserGroups(admin, 404, [1]), 404, 'NOT_FOUND');
    });

    it('follows the Admin › Users manage rule', async () => {
        await rejectsWith(setUserGroups(admin, 9, []), 403, 'SUPER_ADMIN_ONLY', 'groupIds');
        await rejectsWith(setUserGroups(usersAdmin, 10, [2]), 403, 'ADMIN_AREA_NOT_HELD', 'groupIds');
        assert.deepEqual(groupIdsOf(9), [1]);
        assert.deepEqual(groupIdsOf(10), []);
        await setUserGroups({ id: 9, username: 'boss', role: 'Super Admin' }, 9, [1, 2]);
        assert.deepEqual(groupIdsOf(9), [1, 2]);
        await setUserGroups(usersAdmin, 7, [1, 2, 3]);
        assert.deepEqual(groupIdsOf(7), [1, 2, 3]);
    });
});

describe('securityGroupService and what is cached', () => {
    it('applies every change to the dashboards at once: the access is read again, then what was kept under the old one goes', async () => {
        const events: string[] = [];
        stub('role', { findMany: async () => (events.push('access read'), ROLES.map((r) => ({ ...r }))) });
        mock.method(cacheService, 'invalidateAreas', async (...areas: string[]) => void events.push(...areas));
        const created = await securityGroupService.create(admin, { name: 'West', memberIds: [7] });
        const writesOf: Record<string, () => Promise<unknown>> = {
            archive: () => securityGroupService.update(admin, created.id, { isActive: false }),
            'take a member out': () => securityGroupService.setMembers(admin, created.id, { memberIds: [] }),
            delete: () => securityGroupService.remove(admin, created.id),
        };
        assert.deepEqual(events, ['access read', 'dashboard'], 'create');
        for (const [name, write] of Object.entries(writesOf)) {
            events.length = 0;
            await write();
            assert.deepEqual(events, ['access read', 'dashboard'], name);
        }
    });
});

describe('securityGroupService.setMembers manage rule', () => {
    it('checks only the members added or removed', async () => {
        // Group 1 holds a Super Admin (boss); an Admin may still add someone else and keep boss as is.
        const dto = await securityGroupService.setMembers(admin, 1, { memberIds: [7, 8, 9, 10] });
        assert.deepEqual(dto.members.map((m) => m.id).sort((a, b) => a - b), [7, 8, 9, 10]);
        assert.deepEqual(audits.at(-1)?.changes, { membersAdded: ['dana'] });
    });

    it('refuses to add or remove someone the admin may not manage', async () => {
        await rejectsWith(securityGroupService.setMembers(admin, 1, { memberIds: [7, 8] }), 403, 'SUPER_ADMIN_ONLY', 'memberIds');
        await rejectsWith(securityGroupService.setMembers(admin, 2, { memberIds: [9] }), 403, 'SUPER_ADMIN_ONLY', 'memberIds');
        await rejectsWith(securityGroupService.setMembers(usersAdmin, 2, { memberIds: [7, 10] }), 403, 'ADMIN_AREA_NOT_HELD', 'memberIds');
        assert.deepEqual(members.filter((m) => m.groupId === 1).map((m) => m.userId), [7, 8, 9]);
        assert.deepEqual(members.filter((m) => m.groupId === 2), []);
        assert.deepEqual(audits, []);
    });

    it('applies the same rule to the members of a new group', async () => {
        await rejectsWith(securityGroupService.create(usersAdmin, { name: 'West', memberIds: [7, 9] }), 403, 'SUPER_ADMIN_ONLY', 'memberIds');
        assert.equal(groups.some((g) => g.name === 'West'), false);
        const created = await securityGroupService.create(usersAdmin, { name: 'West', memberIds: [7] });
        assert.deepEqual(created.members.map((m) => m.username), ['asha.k']);
    });
});
