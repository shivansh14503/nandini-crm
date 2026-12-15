import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { Redis } from 'ioredis';
import {
    bumpGenerations,
    cacheAreaOf,
    CACHE_KEYS,
    generationKey,
    guardedReadThrough,
    readGeneration,
    redisGuardStore,
    unlinkMatching,
    versionedKey,
    type CacheArea,
    type GuardStore,
} from './cache.service.js';

/** In-memory Redis double with the same NX / compare-and-set semantics; `ttls` records each write's TTL. */
function fakeStore() {
    const data = new Map<string, string>();
    const ttls = new Map<string, number>();
    const calls: string[] = [];
    const store: GuardStore = {
        async get(key) {
            calls.push('get');
            return data.get(key) ?? null;
        },
        async put(key, value, ttl, onlyIfAbsent) {
            calls.push(onlyIfAbsent ? 'put-nx' : 'put');
            if (onlyIfAbsent && data.has(key)) return false;
            data.set(key, value);
            ttls.set(key, ttl);
            return true;
        },
        async swap(key, expected, value, ttl) {
            calls.push('swap');
            if (data.get(key) !== expected) return false;
            if (value === null) data.delete(key);
            else {
                data.set(key, value);
                ttls.set(key, ttl);
            }
            return true;
        },
    };
    return { data, ttls, calls, store };
}

/** SCAN / UNLINK over the double's map, two keys per page of the keys present when the scan started. */
function fakeScanClient(data: Map<string, string>) {
    const glob = (pattern: string) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    let keys: string[] = [];
    return {
        scan: async (cursor: string, _match: 'MATCH', pattern: string) => {
            if (cursor === '0') keys = [...data.keys()];
            const start = Number(cursor);
            const page = keys.slice(start, start + 2).filter((key) => glob(pattern).test(key));
            return [start + 2 >= keys.length ? '0' : String(start + 2), page] as [string, string[]];
        },
        unlink: async (...keys: string[]) => keys.filter((key) => data.delete(key)).length,
    } as unknown as Parameters<typeof unlinkMatching>[0];
}

/** A promise with its resolve, to hold a source read open while the test acts. */
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

const KEY = 'cache:notifications:unread:palak';
const ready = () => true;

describe('guardedReadThrough', () => {
    it('caches a value read on a miss and serves it from the cache next time', async () => {
        const { data, store } = fakeStore();
        let reads = 0;
        const fetcher = async () => ++reads;
        assert.equal(await guardedReadThrough(store, ready, KEY, 60, fetcher), 1);
        assert.equal(data.get(KEY), '1');
        assert.equal(await guardedReadThrough(store, ready, KEY, 60, fetcher), 1);
        assert.equal(reads, 1);
    });

    it('does not cache a value an invalidation made stale while it was being read', async () => {
        const { data, store } = fakeStore();
        // The source says 0; a writer commits a notification and drops the key before the reader writes back.
        const value = await guardedReadThrough(store, ready, KEY, 60, async () => {
            data.delete(KEY);
            return 0;
        });
        assert.equal(value, 0);
        assert.equal(data.has(KEY), false, 'the stale 0 is not cached');
        assert.equal(await guardedReadThrough(store, ready, KEY, 60, async () => 1), 1);
        assert.equal(data.get(KEY), '1');
    });

    it('reads the source without caching while another read holds the placeholder', async () => {
        const { data, store } = fakeStore();
        data.set(KEY, 'pending:other');
        assert.equal(await guardedReadThrough(store, ready, KEY, 60, async () => 4), 4);
        assert.equal(data.get(KEY), 'pending:other');
    });

    it('refresh reads the source whatever is cached and caches that', async () => {
        const { data, calls, store } = fakeStore();
        data.set(KEY, '7');
        assert.equal(await guardedReadThrough(store, ready, KEY, 60, async () => 2, { refresh: true }), 2);
        assert.equal(data.get(KEY), '2');
        assert.equal(calls.includes('get'), false);
    });

    it('refresh loses to an invalidation too', async () => {
        const { data, store } = fakeStore();
        data.set(KEY, '7');
        await guardedReadThrough(
            store,
            ready,
            KEY,
            60,
            async () => {
                data.delete(KEY);
                return 0;
            },
            { refresh: true },
        );
        assert.equal(data.has(KEY), false);
    });

    it('removes its placeholder when the source read fails', async () => {
        const { data, store } = fakeStore();
        await assert.rejects(
            guardedReadThrough(store, ready, KEY, 60, async () => {
                throw new Error('database unavailable');
            }),
            /database unavailable/,
        );
        assert.equal(data.has(KEY), false);
    });

    it('reads the source when Redis is down or failing', async () => {
        const { calls, store } = fakeStore();
        assert.equal(await guardedReadThrough(store, () => false, KEY, 60, async () => 3), 3);
        assert.deepEqual(calls, []);

        const failing: GuardStore = { ...store, get: async () => Promise.reject(new Error('Connection is closed')) };
        assert.equal(await guardedReadThrough(failing, ready, KEY, 60, async () => 5), 5);
    });
});

describe('guardedReadThrough for invalidated lookups, form configs and search', () => {
    const LOOKUP = 'cache:lookups:organizations:50';

    it('holds the placeholder for 90 s by default and for as long as the caller asks', async () => {
        const { ttls, store } = fakeStore();
        let placeholderTtl = 0;
        await guardedReadThrough(store, ready, LOOKUP, 300, async () => {
            placeholderTtl = ttls.get(LOOKUP)!;
            return [];
        });
        assert.equal(placeholderTtl, 90);
        assert.equal(ttls.get(LOOKUP), 300, 'the value gets its own TTL');

        await guardedReadThrough(store, ready, 'cache:search:x', 30, async () => {
            placeholderTtl = ttls.get('cache:search:x')!;
            return {};
        }, { placeholderTtlSeconds: 180 });
        assert.equal(placeholderTtl, 180);
        assert.equal(ttls.get('cache:search:x'), 30);
    });

    it('drops a value read while a pattern invalidation ran: SCAN + UNLINK deletes the placeholder too', async () => {
        const { data, store } = fakeStore();
        data.set('cache:lookups:organizations:200', '[]');
        data.set('cache:lookups:contacts:50', '[]');
        const value = await guardedReadThrough(store, ready, LOOKUP, 300, async () => {
            assert.ok(data.get(LOOKUP)?.startsWith('pending:'));
            // An organization write commits and runs invalidateEntityCaches('organizations').
            await unlinkMatching(fakeScanClient(data), 'cache:lookups:organizations*');
            return [{ id: 'o1', organizationName: 'Before the rename' }];
        });
        assert.deepEqual(value, [{ id: 'o1', organizationName: 'Before the rename' }], 'the caller still gets what it read');
        assert.equal(data.has(LOOKUP), false, 'the pre-write list is not cached');
        assert.equal(data.has('cache:lookups:organizations:200'), false);
        assert.equal(data.get('cache:lookups:contacts:50'), '[]', 'other lookups stay');
    });

    it('never hands a placeholder to concurrent misses: the second reader reads the source, the first caches', async () => {
        const { data, store } = fakeStore();
        const first = deferred<string[]>();
        const a = guardedReadThrough(store, ready, LOOKUP, 300, () => first.promise);
        await tick();
        const b = await guardedReadThrough(store, ready, LOOKUP, 300, async () => ['from b']);
        assert.deepEqual(b, ['from b']);
        assert.ok(data.get(LOOKUP)?.startsWith('pending:'), 'b neither cached nor removed a’s placeholder');
        first.resolve(['from a']);
        assert.deepEqual(await a, ['from a']);
        await tick();
        assert.equal(data.get(LOOKUP), '["from a"]');
    });

    it('does not cache a read that outlived its placeholder', async () => {
        const { data, store } = fakeStore();
        await guardedReadThrough(store, ready, LOOKUP, 300, async () => {
            data.delete(LOOKUP); // the placeholder expired
            data.set(LOOKUP, 'pending:a-later-reader');
            return ['slow'];
        });
        assert.equal(data.get(LOOKUP), 'pending:a-later-reader');

        await guardedReadThrough(store, ready, LOOKUP, 300, async () => {
            data.delete(LOOKUP); // expired, and nobody else is reading
            return ['slow'];
        });
        assert.equal(data.has(LOOKUP), false);
    });

    it('caches null and empty results and serves them as hits; undefined is not cached', async () => {
        const { data, store } = fakeStore();
        let reads = 0;
        assert.equal(await guardedReadThrough(store, ready, 'k:null', 60, async () => (reads++, null)), null);
        assert.equal(await guardedReadThrough(store, ready, 'k:null', 60, async () => (reads++, null)), null);
        assert.deepEqual(await guardedReadThrough(store, ready, 'k:empty', 60, async () => (reads++, [])), []);
        assert.deepEqual(await guardedReadThrough(store, ready, 'k:empty', 60, async () => (reads++, [])), []);
        assert.equal(reads, 2);
        assert.equal(data.get('k:null'), 'null');

        assert.equal(await guardedReadThrough(store, ready, 'k:undef', 60, async () => undefined), undefined);
        await tick();
        assert.equal(data.has('k:undef'), false, 'the placeholder is removed, not left to expire');
    });

    it('round-trips a large payload unchanged', async () => {
        const { store } = fakeStore();
        const big = { categories: Array.from({ length: 5000 }, (_, i) => ({ key: `c${i}`, label: `Category ${i} “quoted” – ünïcode`, options: [i, null, ''] })) };
        assert.deepEqual(await guardedReadThrough(store, ready, 'k:big', 60, async () => big), big);
        assert.deepEqual(await guardedReadThrough(store, ready, 'k:big', 60, async () => ({})), big);
    });

    it('fails open when the placeholder write or the swap fails', async () => {
        const { store } = fakeStore();
        const putFails: GuardStore = { ...store, put: () => Promise.reject(new Error('Connection is closed')) };
        assert.deepEqual(await guardedReadThrough(putFails, ready, LOOKUP, 300, async () => ['a']), ['a']);
        const swapFails: GuardStore = { ...store, swap: () => Promise.reject(new Error('Connection is closed')) };
        assert.deepEqual(await guardedReadThrough(swapFails, ready, LOOKUP, 300, async () => ['b']), ['b']);
        await tick();
    });
});

/** GET / SET NX / MSET over a map, counting commands (generation tokens). */
function fakeGenerationClient(data = new Map<string, string>()) {
    const commands: string[] = [];
    const client = {
        get: async (key: string) => {
            commands.push('get');
            return data.get(key) ?? null;
        },
        set: async (key: string, value: string, nx?: 'NX') => {
            commands.push('set');
            if (nx && data.has(key)) return null;
            data.set(key, value);
            return 'OK';
        },
        mset: async (...pairs: string[]) => {
            commands.push('mset');
            for (let i = 0; i < pairs.length; i += 2) data.set(pairs[i], pairs[i + 1]);
            return 'OK';
        },
    } as unknown as Parameters<typeof readGeneration>[0] & Parameters<typeof bumpGenerations>[0];
    return { data, commands, client };
}

/** One versioned guarded read, as `cacheService.getOrSetGuarded` does it. */
async function versionedRead<T>(gens: ReturnType<typeof fakeGenerationClient>['client'], store: GuardStore, key: string, fetcher: () => Promise<T>) {
    const area = cacheAreaOf(key)!;
    return guardedReadThrough(store, () => true, versionedKey(key, area, await readGeneration(gens, area)), 60, fetcher);
}

describe('versioned cache areas (code review N2)', () => {
    it('puts search, dashboards, entity lookups and list counts and form configs in areas, and leaves the rest to keys and patterns', () => {
        const cases: [string, CacheArea | null][] = [
            [CACHE_KEYS.search('all:1:20:t:-:d3:abc'), 'search'],
            [CACHE_KEYS.dashboard('widget:asha:Sales:1f'), 'dashboard'],
            [CACHE_KEYS.lookups('organizations:50'), 'lookups:organizations'],
            [CACHE_KEYS.lookups('users:active'), 'lookups:users'],
            [CACHE_KEYS.lookups('form-configs:all'), 'lookups:form-configs'],
            [CACHE_KEYS.activityBusy('h1', 1, 2), 'lookups:activities'],
            [CACHE_KEYS.lookups('development-projects:10'), 'lookups:development-projects'],
            [CACHE_KEYS.listCount('leads', 'abc'), 'counts:leads'],
            ['cache:counts:documents:abc', null],
            [CACHE_KEYS.lookups('company-settings'), null],
            [CACHE_KEYS.lookups('settings:mail'), null],
            [CACHE_KEYS.lookups('nature-of-calls'), null],
            [CACHE_KEYS.lookups('usersx:1'), null],
            [`${CACHE_KEYS.addressMaster}:cities:IN-DL:20`, null],
            [CACHE_KEYS.notificationsUnread('Asha'), null],
        ];
        assert.deepEqual(cases.map(([key]) => [key, cacheAreaOf(key)]), cases);
    });

    it('stores a key under its area\'s generation', () => {
        assert.equal(versionedKey('cache:search:all:1:x', 'search', 'g1'), 'cache:search@g1:all:1:x');
        assert.equal(versionedKey('cache:lookups:users:active', 'lookups:users', 'g2'), 'cache:lookups:users@g2:active');
        assert.equal(versionedKey('cache:lookups:activities:busy:h:1:2', 'lookups:activities', 'g3'), 'cache:lookups:activities@g3:busy:h:1:2');
    });

    it('drops three areas with one command, whatever Redis holds', async () => {
        const { data, commands, client } = fakeGenerationClient();
        for (let i = 0; i < 10_000; i++) data.set(`cache:search@old:${i}`, '{}');
        await bumpGenerations(client, ['lookups:leads', 'search', 'dashboard']);
        assert.deepEqual(commands, ['mset']);
        assert.ok(data.has(generationKey('lookups:leads')) && data.has(generationKey('search')) && data.has(generationKey('dashboard')));
        await bumpGenerations(client, []);
        assert.deepEqual(commands, ['mset']);
    });

    it('creates a generation once and agrees on it; a lost token is replaced by a new one, never an old one', async () => {
        const { data, client } = fakeGenerationClient();
        const first = await readGeneration(client, 'search');
        assert.equal(await readGeneration(client, 'search'), first);
        await bumpGenerations(client, ['search']);
        const second = await readGeneration(client, 'search');
        assert.notEqual(second, first);
        data.delete(generationKey('search'));
        const third = await readGeneration(client, 'search');
        assert.ok(third !== first && third !== second);
    });

    it('serves the cached value until the area is bumped, then reads the source', async () => {
        const gens = fakeGenerationClient();
        const { store } = fakeStore();
        const key = CACHE_KEYS.lookups('organizations:50');
        let reads = 0;
        const fetcher = async () => [++reads];
        assert.deepEqual(await versionedRead(gens.client, store, key, fetcher), [1]);
        await tick();
        assert.deepEqual(await versionedRead(gens.client, store, key, fetcher), [1]);
        await bumpGenerations(gens.client, ['lookups:contacts']);
        assert.deepEqual(await versionedRead(gens.client, store, key, fetcher), [1], 'another entity\'s write leaves it');
        await bumpGenerations(gens.client, ['lookups:organizations', 'search', 'dashboard']);
        assert.deepEqual(await versionedRead(gens.client, store, key, fetcher), [2]);
    });

    it('never serves a value read while a write bumped the area', async () => {
        const gens = fakeGenerationClient();
        const { store } = fakeStore();
        const key = CACHE_KEYS.search('all:1:x');
        await versionedRead(gens.client, store, key, async () => {
            await bumpGenerations(gens.client, ['search']);
            return { stale: true };
        });
        await tick();
        assert.deepEqual(await versionedRead(gens.client, store, key, async () => ({ stale: false })), { stale: false });
    });
});

/**
 * Against a real Redis (the Lua compare-and-set, SET NX / EX, SCAN + UNLINK). Skipped unless REDIS_TEST_URL is set,
 * e.g. `redis-server --port 6390 --save '' &` then `REDIS_TEST_URL=redis://127.0.0.1:6390 npm test`.
 */
describe('guardedReadThrough against Redis', { skip: process.env.REDIS_TEST_URL ? false : 'REDIS_TEST_URL is not set' }, () => {
    let client: Redis;
    let store: GuardStore;
    const prefix = `test:guard:${randomUUID()}:`;
    const live = () => client.status === 'ready';

    before(async () => {
        client = new Redis(process.env.REDIS_TEST_URL!, { lazyConnect: true, maxRetriesPerRequest: 1 });
        await client.connect();
        store = redisGuardStore(client);
    });
    after(async () => {
        await unlinkMatching(client, `${prefix}*`);
        client.disconnect();
    });

    it('caches through a placeholder and keeps the value TTL', async () => {
        const key = `${prefix}lookups:organizations:50`;
        const value = await guardedReadThrough(store, live, key, 300, async () => {
            assert.match((await client.get(key)) ?? '', /^pending:/);
            const ttl = await client.ttl(key);
            assert.ok(ttl > 170 && ttl <= 180, `placeholder TTL ${ttl}`);
            return [{ id: 'o1' }];
        }, { placeholderTtlSeconds: 180 });
        assert.deepEqual(value, [{ id: 'o1' }]);
        await client.ping(); // the swap was sent first on this connection
        assert.equal(await client.get(key), '[{"id":"o1"}]');
        const ttl = await client.ttl(key);
        assert.ok(ttl > 290 && ttl <= 300, `value TTL ${ttl}`);
    });

    it('does not cache a read overlapped by SCAN + UNLINK, and caches the next one', async () => {
        const key = `${prefix}search:all:1:8`;
        await guardedReadThrough(store, live, key, 30, async () => {
            await unlinkMatching(client, `${prefix}search:*`);
            return { stale: true };
        });
        await client.ping();
        assert.equal(await client.get(key), null);
        assert.deepEqual(await guardedReadThrough(store, live, key, 30, async () => ({ stale: false })), { stale: false });
        await client.ping();
        assert.equal(await client.get(key), '{"stale":false}');
    });

    it('does not cache a read that outlived its placeholder', async () => {
        const key = `${prefix}lookups:form-configs:active`;
        await guardedReadThrough(store, live, key, 3600, async () => {
            await client.pexpire(key, 1);
            await new Promise((resolve) => setTimeout(resolve, 20));
            return { modules: {} };
        });
        await client.ping();
        assert.equal(await client.get(key), null);
    });

    it('gives a concurrent miss the source value, never the placeholder', async () => {
        const key = `${prefix}lookups:products:50`;
        const first = deferred<string[]>();
        const a = guardedReadThrough(store, live, key, 3600, () => first.promise);
        while (!(await client.get(key))) await tick();
        assert.deepEqual(await guardedReadThrough(store, live, key, 3600, async () => ['b']), ['b']);
        first.resolve(['a']);
        assert.deepEqual(await a, ['a']);
        await client.ping();
        assert.equal(await client.get(key), '["a"]');
    });

    it('stores null and a 2 MB payload through the Lua swap', async () => {
        const nullKey = `${prefix}null`;
        assert.equal(await guardedReadThrough(store, live, nullKey, 60, async () => null), null);
        await client.ping();
        assert.equal(await client.get(nullKey), 'null');
        assert.equal(await guardedReadThrough(store, live, nullKey, 60, async () => 'not read'), null);

        const bigKey = `${prefix}big`;
        const big = { rows: Array.from({ length: 20_000 }, (_, i) => ({ id: `r${i}`, name: `Row ${i} – “ü”`, note: 'x'.repeat(80) })) };
        await guardedReadThrough(store, live, bigKey, 60, async () => big);
        await client.ping();
        assert.ok(((await client.strlen(bigKey)) as number) > 2_000_000);
        assert.deepEqual(await guardedReadThrough(store, live, bigKey, 60, async () => ({})), big);
    });

    it('drops a versioned area with MSET and keeps the old generation\'s values out of reach', async () => {
        const area: CacheArea = 'search';
        const genKey = generationKey(area);
        await client.del(genKey);
        try {
            const key = CACHE_KEYS.search(`${prefix}q`);
            const first = await readGeneration(client, area);
            assert.equal(await client.ttl(genKey), -1, 'the generation never expires');
            await guardedReadThrough(store, live, versionedKey(key, area, first), 30, async () => ({ n: 1 }));
            await client.ping();
            assert.equal(await client.get(versionedKey(key, area, first)), '{"n":1}');
            await bumpGenerations(client, [area]);
            const second = await readGeneration(client, area);
            assert.notEqual(second, first);
            assert.equal(await client.get(versionedKey(key, area, second)), null);
            await client.unlink(versionedKey(key, area, first));
        } finally {
            await client.del(genKey);
        }
    });
});
