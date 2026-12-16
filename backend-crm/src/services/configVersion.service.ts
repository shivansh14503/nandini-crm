import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { isRedisReady, redis } from '../config/redis.js';
import { logger } from '../config/logger.js';

/**
 * Config version (CRM-554): one token that changes whenever an admin saves configuration that open forms read (Form
 * Builder, dropdowns, drawer layouts, scorecards, company formats and details, document series, currencies). Open tabs
 * read it from GET /api/config-version every minute and when they regain focus, and refetch their configuration when it
 * changed, so a change shows on everyone's screen within about a minute without a reload.
 *
 * Kept in Redis so every API process agrees (outside `cache:*`, which start-up flushes). With Redis down each process
 * falls back to its own copy, which still changes on its own saves. Random rather than a counter, so a lost key is
 * replaced by a value no tab has seen: the worst case is one extra refetch, never a missed change.
 */
export const CONFIG_VERSION_KEY = 'crm:config-version';

const newToken = () => randomBytes(6).toString('base64url');

/** This process's copy: used while Redis is down, and changed on every bump. */
let localVersion = newToken();

type VersionStore = Pick<typeof redis, 'get' | 'set'>;

/** The current config version (creating it in Redis when it has none yet). */
export async function readConfigVersion(store: VersionStore = redis, ready: () => boolean = isRedisReady): Promise<string> {
    if (!ready()) return localVersion;
    try {
        const current = await store.get(CONFIG_VERSION_KEY);
        if (current !== null) return current;
        if ((await store.set(CONFIG_VERSION_KEY, localVersion, 'NX')) === 'OK') return localVersion;
        return (await store.get(CONFIG_VERSION_KEY)) ?? localVersion;
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Config version read failed; using this process copy');
        return localVersion;
    }
}

/** Starts a new config version: open tabs refetch their configuration on their next check. */
export async function bumpConfigVersion(store: VersionStore = redis, ready: () => boolean = isRedisReady): Promise<string> {
    localVersion = newToken();
    if (!ready()) return localVersion;
    try {
        await store.set(CONFIG_VERSION_KEY, localVersion);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Config version write failed; open tabs pick the change up after their cache expires');
    }
    return localVersion;
}

/**
 * The API areas whose saves change configuration that open forms read (their GET answers are the persisted
 * configuration queries of the frontend, `PERSISTED_QUERY_KEYS`). A save under one of them bumps the config version.
 */
export const CONFIG_ROUTE_PREFIXES: readonly string[] = [
    '/api/form-configs',
    '/api/drawer-layouts',
    '/api/drawer-pieces',
    '/api/scorecards',
    '/api/company-formats',
    '/api/company-settings',
    '/api/document-series',
    '/api/admin/currencies',
];

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** True for a data-changing request to a configuration area. */
export function isConfigChange(method: string, path: string): boolean {
    if (READ_METHODS.has(method.toUpperCase())) return false;
    return CONFIG_ROUTE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * Bumps the config version once a configuration save has succeeded (any 2xx / 3xx answer). Mounted before the
 * routers; a refused or failed save changes nothing.
 */
export function bumpConfigVersionOnChange(bump: () => Promise<unknown> = bumpConfigVersion): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
        if (isConfigChange(req.method, req.path)) {
            res.on('finish', () => {
                if (res.statusCode < 400) void bump();
            });
        }
        next();
    };
}
