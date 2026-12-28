import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { prisma } from '../config/prisma.js';
import { MAX_RECENT_VIEWS, recentViewsService } from './recentViews.service.js';

const client = prisma as unknown as Record<string, unknown>;
const real = { recentView: client.recentView, $executeRaw: client.$executeRaw };
const put = (name: string, value: unknown) => Object.defineProperty(client, name, { value, configurable: true, writable: true });
afterEach(() => Object.entries(real).forEach(([name, value]) => put(name, value)));

interface Row {
    id: number;
    userId: number;
    module: string;
    recordId: string;
    viewedAt: Date;
}

/** What was noted for the security alert "Many records opened" since the last fakeTable(). */
let opened: unknown[] = [];

/** An in-memory RecentView table. */
function fakeTable() {
    const rows: Row[] = [];
    opened = [];
    put('$executeRaw', async (_sql: unknown, _day: Date, userId: number, module: string, recordId: string) => opened.push([userId, module, recordId]));
    let next = 1;
    let clock = 0;
    const match = (r: Row, where: Record<string, unknown>) =>
        Object.entries(where).every(([k, v]) => {
            const value = r[k as keyof Row];
            if (v && typeof v === 'object' && 'in' in (v as object)) return ((v as { in: unknown[] }).in).includes(value);
            return value === v;
        });
    const byRecent = (a: Row, b: Row) => b.viewedAt.getTime() - a.viewedAt.getTime() || b.id - a.id;
    const table = {
        updateMany: async ({ where }: { where: Record<string, unknown> }) => {
            const hit = rows.filter((r) => match(r, where));
            hit.forEach((r) => (r.viewedAt = new Date(++clock)));
            return { count: hit.length };
        },
        upsert: async ({ create }: { create: Omit<Row, 'id' | 'viewedAt'> }) => rows.push({ ...create, id: next++, viewedAt: new Date(++clock) }),
        findMany: async ({ where, skip = 0, take }: { where: Record<string, unknown>; skip?: number; take?: number }) =>
            rows.filter((r) => match(r, where)).sort(byRecent).slice(skip, take === undefined ? undefined : skip + take),
        deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
            const keep = rows.filter((r) => !match(r, where));
            const count = rows.length - keep.length;
            rows.splice(0, rows.length, ...keep);
            return { count };
        },
    };
    put('recentView', table);
    return rows;
}

describe('recent views (CRM-496)', () => {
    it('lists a user’s views of one module, most recent first; a second view moves the record up', async () => {
        fakeTable();
        await recentViewsService.record(1, 'contacts', 'a');
        await recentViewsService.record(1, 'contacts', 'b');
        await recentViewsService.record(2, 'contacts', 'z');
        await recentViewsService.record(1, 'organizations', 'o');
        await recentViewsService.record(1, 'contacts', 'a');
        assert.deepEqual(await recentViewsService.list(1, 'contacts'), ['a', 'b']);
        assert.deepEqual(await recentViewsService.list(1, 'contacts', 1), ['a']);
        assert.deepEqual(await recentViewsService.list(2, 'contacts'), ['z']);
    });

    it('counts a record that was opened for the security alerts, not one picked in a form (CRM-712)', async () => {
        fakeTable();
        await recentViewsService.record(1, 'contacts', 'a');
        await recentViewsService.record(1, 'contacts', 'b', 'picked');
        assert.deepEqual(opened, [[1, 'contacts', 'a']]);
        assert.deepEqual(await recentViewsService.list(1, 'contacts'), ['b', 'a']);
    });

    it(`keeps the newest ${MAX_RECENT_VIEWS} per user per module`, async () => {
        const rows = fakeTable();
        for (let i = 0; i < MAX_RECENT_VIEWS + 3; i++) await recentViewsService.record(1, 'products', `p${i}`);
        await recentViewsService.record(2, 'products', 'other');
        assert.equal(rows.filter((r) => r.userId === 1).length, MAX_RECENT_VIEWS);
        const list = await recentViewsService.list(1, 'products');
        assert.equal(list[0], `p${MAX_RECENT_VIEWS + 2}`);
        assert.ok(!list.includes('p0') && !list.includes('p2'));
        assert.deepEqual(await recentViewsService.list(2, 'products'), ['other']);
    });

    it('forgets records for every user', async () => {
        fakeTable();
        await recentViewsService.record(1, 'referrals', 'r1');
        await recentViewsService.record(2, 'referrals', 'r1');
        await recentViewsService.record(2, 'referrals', 'r2');
        await recentViewsService.forget('referrals', ['r1']);
        assert.deepEqual(await recentViewsService.list(1, 'referrals'), []);
        assert.deepEqual(await recentViewsService.list(2, 'referrals'), ['r2']);
    });

    it('never fails the request when the table can’t be reached', async () => {
        const down = async () => {
            throw new Error('down');
        };
        put('recentView', new Proxy({}, { get: () => down }));
        put('$executeRaw', down);
        await recentViewsService.record(1, 'contacts', 'a');
        assert.deepEqual(await recentViewsService.list(1, 'contacts'), []);
        await recentViewsService.forget('contacts', ['a']);
    });
});
