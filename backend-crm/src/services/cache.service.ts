import { randomBytes, randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { isRedisReady, redis } from '../config/redis.js';
import { logger } from '../config/logger.js';

/** Modules whose writes call `invalidateEntityCaches`. */
export const CACHED_ENTITIES = [
    'organizations',
    'contacts',
    'leads',
    'opportunities',
    'quotations',
    'products',
    'tickets',
    'contracts',
    'development-projects',
    'activities',
    'referrals',
    'users',
] as const;
export type CachedEntity = (typeof CACHED_ENTITIES)[number];

export const isCachedEntity = (name: string): name is CachedEntity => (CACHED_ENTITIES as readonly string[]).includes(name);

/**
 * Key namespaces used across the app. Keys in a versioned area (`cacheAreaOf`: search, dashboards, an entity's
 * lookups, form configs) are dropped with `invalidateAreas`; others with `invalidate` or `invalidatePattern`.
 */
export const CACHE_KEYS = {
    lookups: (name: string) => `cache:lookups:${name}`,
    addressMaster: 'cache:address-master',
    dashboard: (name: string) => `cache:dashboard:${name}`,
    /** The Assigned To values that name several people (TTL only: the forms and imports take one person). */
    sharedOwners: 'cache:shared-owners',
    search: (query: string) => `cache:search:${query}`,
    /** A list page's match count (code review N3): one module's filtered, scoped COUNT, by a hash of its SQL. */
    listCount: (module: CachedEntity, hash: string) => `cache:counts:${module}:${hash}`,
    /** A user's unread notification count (navbar bell), read with `getOrSetGuarded`; dropped by every write to their notifications. */
    notificationsUnread: (username: string) => `cache:notifications:unread:${username.trim().toLowerCase()}`,
    /** Busy times (P2-6): one person's company-calendar busy blocks in `[fromMs, toMs)` (60 s, TTL only: the CRM never writes them). */
    calendarBusy: (username: string, fromMs: number, toMs: number) => `cache:calendar:busy:${username.trim().toLowerCase()}:${fromMs}:${toMs}`,
    /**
     * Busy times (P2-6): the CRM activities of a set of people (`peopleHash`) in `[fromMs, toMs)`. Under the activities
     * lookup namespace on purpose, so every activity write's `invalidateEntityCaches('activities')` drops it (guarded read).
     */
    activityBusy: (peopleHash: string, fromMs: number, toMs: number) => `cache:lookups:activities:busy:${peopleHash}:${fromMs}:${toMs}`,
} as const;

const SCAN_BATCH_SIZE = 200;

/** Lookup namespaces (`cache:lookups:<name>…`) that are versioned areas: every cached entity, plus form configs. */
const VERSIONED_LOOKUPS: ReadonlySet<string> = new Set<string>([...CACHED_ENTITIES, 'form-configs']);

/**
 * A set of cache keys dropped together by changing one generation token instead of deleting the keys (code review
 * N2): global search results, dashboard widgets, one entity's lookups (`lookups:<entity>`, its busy times included),
 * one module's list counts (`counts:<entity>`, code review N3) or the form configs.
 */
export type CacheArea = 'search' | 'dashboard' | `lookups:${CachedEntity}` | `counts:${CachedEntity}` | 'lookups:form-configs';

/** The versioned area a logical key (`CACHE_KEYS…`) belongs to, or null for a key dropped by name or pattern. */
export function cacheAreaOf(key: string): CacheArea | null {
    if (key.startsWith('cache:search:')) return 'search';
    if (key.startsWith('cache:dashboard:')) return 'dashboard';
    if (key.startsWith('cache:counts:')) {
        const name = key.slice('cache:counts:'.length).split(':')[0];
        return isCachedEntity(name) ? `counts:${name}` : null;
    }
    if (!key.startsWith('cache:lookups:')) return null;
    const name = key.slice('cache:lookups:'.length).split(':')[0];
    return VERSIONED_LOOKUPS.has(name) ? (`lookups:${name}` as CacheArea) : null;
}

/** Where an area's current generation token lives. Never expires; `cache:*` is dropped at start-up with the values. */
export const generationKey = (area: CacheArea) => `cache:gen:${area}`;

/**
 * A fresh generation token. Random rather than a counter, so a token lost from Redis (start-up flush, eviction) is
 * replaced by one no earlier value was stored under: values of an old generation can never come back.
 */
export const newGeneration = () => randomBytes(6).toString('base64url');

/** The Redis key a logical key is stored under in a generation: `cache:search:all:1:…` → `cache:search@<gen>:all:1:…`. */
export function versionedKey(key: string, area: CacheArea, generation: string): string {
    const prefix = `cache:${area}`;
    return `${prefix}@${generation}${key.slice(prefix.length)}`;
}

/** An area's current generation token, writing a fresh one when it has none yet (`SET NX`, so concurrent readers agree). */
export async function readGeneration(client: Pick<Redis, 'get' | 'set'>, area: CacheArea): Promise<string> {
    const key = generationKey(area);
    const current = await client.get(key);
    if (current !== null) return current;
    const fresh = newGeneration();
    if ((await client.set(key, fresh, 'NX')) === 'OK') return fresh;
    return (await client.get(key)) ?? fresh;
}

/**
 * Starts a new generation of each area (one `MSET`): its values from now on are stored under new keys, so the
 * earlier ones are never read again and expire on their own TTL. O(1) whatever Redis holds, unlike `SCAN`.
 */
export async function bumpGenerations(client: Pick<Redis, 'mset'>, areas: readonly CacheArea[]): Promise<void> {
    if (areas.length === 0) return;
    await client.mset(...areas.flatMap((area) => [generationKey(area), newGeneration()]));
}

/** Prefix of the placeholder a guarded read-through writes while it reads the source (never valid JSON). */
const GUARD_PREFIX = 'pending:';
/**
 * Default placeholder lifetime: longer than one database read can take (a cold connect is up to 30 s, the driver's
 * request timeout 15 s, and a busy SQL Server can take up to a minute to answer). A read that
 * outlives its placeholder is simply not cached (the compare-and-set finds no placeholder or another reader's); a
 * placeholder left behind by a crash keeps that one key uncached, never stale, until it expires.
 */
const GUARD_TTL_SECONDS = 90;
/** KEYS[1] = key; ARGV = expected placeholder, new value ('' deletes), TTL. Atomic compare-and-set. */
const SWAP_IF_GUARD = `if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
if ARGV[2] == '' then redis.call('DEL', KEYS[1]) else redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3])) end
return 1`;

/** The Redis calls of a guarded read-through (the shared client below, or a test double). */
export interface GuardStore {
    get(key: string): Promise<string | null>;
    /** SET key value EX ttl, with NX when `onlyIfAbsent`; true when written. */
    put(key: string, value: string, ttlSeconds: number, onlyIfAbsent: boolean): Promise<boolean>;
    /** Sets `key` to `value` (null deletes it) only while it still holds `expected`, atomically; true when done. */
    swap(key: string, expected: string, value: string | null, ttlSeconds: number): Promise<boolean>;
}

/** A `GuardStore` on an ioredis client (the shared one below; tests pass their own). */
export function redisGuardStore(client: Redis): GuardStore {
    return {
        get: (key) => client.get(key),
        put: async (key, value, ttlSeconds, onlyIfAbsent) =>
            (onlyIfAbsent ? await client.set(key, value, 'EX', ttlSeconds, 'NX') : await client.set(key, value, 'EX', ttlSeconds)) === 'OK',
        swap: async (key, expected, value, ttlSeconds) => (await client.eval(SWAP_IF_GUARD, 1, key, expected, value ?? '', String(ttlSeconds))) === 1,
    };
}

const sharedGuardStore = redisGuardStore(redis);

/**
 * Runs a cache read on the key `key` is stored under now: itself, or its versioned key in its area's current
 * generation. Redis down: `read(key)` (the read falls through to the source). The generation unreadable: the source,
 * uncached (`fetcher`), so a value is never cached under a key an invalidation may already have left behind.
 */
async function onCurrentKey<T>(key: string, fetcher: () => Promise<T>, read: (storedKey: string) => Promise<T>): Promise<T> {
    const area = cacheAreaOf(key);
    if (!area || !isRedisReady()) return read(key);
    let generation: string;
    try {
        generation = await readGeneration(redis, area);
    } catch (err) {
        logger.warn({ err: (err as Error).message, key }, 'Cache generation read failed; using database');
        return fetcher();
    }
    return read(versionedKey(key, area, generation));
}

/**
 * Deletes every key matching a glob pattern with `SCAN` + `UNLINK` (never `KEYS`, so Redis is never blocked). SCAN
 * matches key names whatever they hold, so a guarded read's placeholder is deleted with the values; one written
 * after the scan started belongs to a read that began after the write committed, so missing it is harmless.
 */
export async function unlinkMatching(client: Pick<Redis, 'scan' | 'unlink'>, pattern: string): Promise<void> {
    let cursor = '0';
    do {
        const [nextCursor, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', SCAN_BATCH_SIZE);
        cursor = nextCursor;
        if (keys.length > 0) await client.unlink(...keys);
    } while (cursor !== '0');
}

export interface GuardedReadOptions {
    /** Skip the cached value: read the source and cache what it says now (still guarded). */
    refresh?: boolean;
    /** Placeholder lifetime (default 90 s, see `GUARD_TTL_SECONDS`); longer for a source read that can take longer. */
    placeholderTtlSeconds?: number;
}

/**
 * Read-through that never caches a value an invalidation has made stale. On a miss it first writes a placeholder
 * token (`SET … NX`), then reads the source, then replaces the placeholder with the value only if the placeholder is
 * still there (Lua compare-and-set). An invalidation (`UNLINK`, `SCAN` + `UNLINK`) between the read and the write
 * removes the placeholder, so the stale value is dropped and the next read goes to the source. A reader that finds
 * another's placeholder reads the source without caching. Redis down or failing: the source, uncached.
 */
export async function guardedReadThrough<T>(
    store: GuardStore,
    ready: () => boolean,
    key: string,
    ttlSeconds: number,
    fetcher: () => Promise<T>,
    options: GuardedReadOptions = {},
): Promise<T> {
    let guard: string | null = null;
    if (ready()) {
        try {
            const cached = options.refresh ? null : await store.get(key);
            if (cached !== null && !cached.startsWith(GUARD_PREFIX)) return JSON.parse(cached) as T;
            if (cached === null) {
                const token = `${GUARD_PREFIX}${randomUUID()}`;
                if (await store.put(key, token, options.placeholderTtlSeconds ?? GUARD_TTL_SECONDS, !options.refresh)) guard = token;
            }
        } catch (err) {
            logger.warn({ err: (err as Error).message, key }, 'Cache read failed; using database');
        }
    }

    let value: T;
    try {
        value = await fetcher();
    } catch (err) {
        if (guard) store.swap(key, guard, null, 0).catch(() => undefined);
        throw err;
    }

    if (guard && ready()) {
        // Fire-and-forget, like getOrSet: a failed cache write must not fail or slow the request.
        store.swap(key, guard, value === undefined ? null : JSON.stringify(value), ttlSeconds).catch((err: Error) => {
            logger.warn({ err: err.message, key }, 'Cache write failed');
        });
    }
    return value;
}

/**
 * Redis-backed cache that never takes the API down: when Redis is unreachable every call logs at debug level
 * and falls through to the source of truth (the fetcher / database).
 *
 * Keys in a versioned area (`cacheAreaOf`) are stored under their area's current generation (`versionedKey`), so a
 * write drops a whole area with one `MSET` (`invalidateAreas`) instead of a `SCAN` of every key in Redis.
 *
 * Pick the read by the key, and read a key only one way: `getOrSetGuarded` for anything a CRM write invalidates
 * (lookups, form configs, search, unread counts), `getOrSet` for keys only their TTL expires (data the CRM never
 * writes, such as DNS answers). A plain read of a guarded key would overwrite its placeholder.
 */
export const cacheService = {
    /**
     * Returns the cached JSON value for `key`, or runs `fetcher`, caches its result for `ttlSeconds` and returns it.
     * Not safe for a key that writes invalidate: a value read just before a write can be cached just after its
     * invalidation and served until the TTL. Use `getOrSetGuarded` there.
     */
    getOrSet<T>(key: string, ttlSeconds: number, fetcher: () => Promise<T>): Promise<T> {
        return onCurrentKey(key, fetcher, (storedKey) => readThrough(storedKey, ttlSeconds, fetcher));
    },

    /**
     * `getOrSet` for a value whose writers invalidate it: a source read that overlaps an invalidation is not cached
     * (see `guardedReadThrough`). Only for keys read this way (they briefly hold a placeholder). Costs one more round
     * trip than `getOrSet` on a miss (the placeholder); a hit is the same single `GET` (plus the generation's for a
     * key in a versioned area).
     */
    getOrSetGuarded<T>(key: string, ttlSeconds: number, fetcher: () => Promise<T>, options: GuardedReadOptions = {}): Promise<T> {
        return onCurrentKey(key, fetcher, (storedKey) => guardedReadThrough(sharedGuardStore, isRedisReady, storedKey, ttlSeconds, fetcher, options));
    },

    /** Deletes keys by name. Not for keys in a versioned area (`cacheAreaOf`): drop those with `invalidateAreas`. */
    async invalidate(...keys: string[]): Promise<void> {
        if (!isRedisReady() || keys.length === 0) return;
        try {
            await redis.unlink(...keys);
        } catch (err) {
            logger.warn({ err: (err as Error).message, keys }, 'Cache invalidation failed');
        }
    },

    /**
     * Deletes every key matching a glob pattern (e.g. `cache:address-master:cities:*`), placeholders included
     * (`unlinkMatching`). Scans all of Redis: for rare admin writes and start-up, never for record saves (versioned
     * areas, `invalidateAreas`).
     */
    async invalidatePattern(pattern: string): Promise<void> {
        if (!isRedisReady()) return;
        try {
            await unlinkMatching(redis, pattern);
        } catch (err) {
            logger.warn({ err: (err as Error).message, pattern }, 'Cache pattern invalidation failed');
        }
    },

    /**
     * Drops every key of the given areas at once (`bumpGenerations`). A read that started before the write and
     * finishes after it caches its value under the old generation, which nothing reads any more.
     */
    async invalidateAreas(...areas: CacheArea[]): Promise<void> {
        if (!isRedisReady() || areas.length === 0) return;
        try {
            await bumpGenerations(redis, areas);
        } catch (err) {
            logger.warn({ err: (err as Error).message, areas }, 'Cache invalidation failed');
        }
    },

    /**
     * Drops every cache an entity write can make stale: that entity's lookups and list counts, global search results
     * and dashboard aggregates (one `MSET`). Call after the write's transaction commits.
     */
    invalidateEntityCaches(entity: CachedEntity): Promise<void> {
        return cacheService.invalidateAreas(`lookups:${entity}`, `counts:${entity}`, 'search', 'dashboard');
    },
};

/** The plain read-through of `getOrSet` on the key the value is stored under. */
async function readThrough<T>(key: string, ttlSeconds: number, fetcher: () => Promise<T>): Promise<T> {
    if (isRedisReady()) {
        try {
            const cached = await redis.get(key);
            if (cached !== null) return JSON.parse(cached) as T;
        } catch (err) {
            logger.warn({ err: (err as Error).message, key }, 'Cache read failed; using database');
        }
    }

    const value = await fetcher();

    if (isRedisReady() && value !== undefined) {
        // Fire-and-forget: a failed cache write must not fail or slow the request.
        redis.set(key, JSON.stringify(value), 'EX', ttlSeconds).catch((err: Error) => {
            logger.warn({ err: err.message, key }, 'Cache write failed');
        });
    }
    return value;
}
