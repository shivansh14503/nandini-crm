import { Router, type NextFunction, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { HttpError } from '../../utils/httpError.js';
import { requireUser } from '../../utils/requestContext.js';
import { connectorService, qevSaveSchema, qevTestSchema } from './connector.service.js';
import { indiamartSaveSchema, indiamartService, indiamartTestSchema, itemsQuerySchema, runParamSchema, runsQuerySchema } from './indiamart.service.js';
import type { IntegrationProviderKey } from './integration.constants.js';
import { integrationService } from './integration.service.js';
import { saveCalendarSettings } from './integration.settings.js';
import {
    peopleQuerySchema,
    personCalendarBodySchema,
    personEmailBodySchema,
    providerParamSchema,
    settingsBodySchema,
    syncTypesBodySchema,
    usernameParamSchema,
} from './integration.validator.js';

/**
 * /api/admin/integrations (Admin › Integrations; Channels and integrations admin area only). Secrets are write-only: no response carries
 * one. Errors: 409 INTEGRATION_NOT_CONFIGURED, 409 INTEGRATION_NOT_TESTED, 409 INTEGRATION_NOT_AVAILABLE (Zoom before
 * Phase 3), 409 DOMAIN_IN_USE, 409 CALENDAR_NOT_SYNCED, 503 INTEGRATIONS_NOT_READY (INTEGRATIONS_ENCRYPTION_KEY unset),
 * 409 DUPLICATE_RECORD (email), 429 RATE_LIMITED.
 *
 *   GET    /                           → { ready: { ok, reason }, keyStatus: ok|missing|unreadable, activeKeyId, publicApiUrl,
 *                                          publicApiUrlConfigured, webhooksActive, webhooksOffReason (no_public_url|needs_https|
 *                                          disabled|sync_disabled|key_missing|null, P2-7), pollMinutesWithWebhooks (the larger of
 *                                          CALENDAR_POLL_MINUTES_WITH_WEBHOOKS and the calendar poll interval), fakeProvider, worker,
 *                                          workerStatus (running|not_seen|no_redis), syncEnabled, providers: ProviderAdminDto[]
 *                                          (P2-7: + webhook { status: live|starting|errors|off|unavailable, reason, active,
 *                                          failed, waiting } | null),
 *                                          settings: CalendarSyncSettings, syncTypes: [{ value, label, calendarSync, videoMeeting, locked, lockReason? }] }
 *   PUT    /providers/:provider        { enabled?, serviceAccountKey? (google: the key file's text, write-only),
 *                                        clientId? (microsoft, zoom), clientSecret? (microsoft, zoom; write-only, ≥ 8 chars),
 *                                        webhookSecret? (zoom), clientSecretExpiresOn? (YYYY-MM-DD | null; microsoft, zoom),
 *                                        settings? (google { domains }, microsoft { tenantId, domains }) } → ProviderAdminDto
 *                                        Any credentials change bumps clientVersion and clears the last test and health.
 *                                        Switching on needs complete credentials (409 INTEGRATION_NOT_CONFIGURED) and a
 *                                        passing app-level test since the last credentials change (409 INTEGRATION_NOT_TESTED).
 *                                        Domains: company domains only (400), one provider each (409 DOMAIN_IN_USE).
 *                                        People are enrolled / stopped to match after the save.
 *   DELETE /providers/:provider/secret → ProviderAdminDto (secrets / key removed, provider switched off, live rows stopped)
 *   POST   /providers/:provider/test   { asUsername? } → { ok, code, message, steps: [{ step: app|user, ok, code, message }],
 *                                        testedAt } (saved credentials; 6 / min per admin, in memory whenever Redis can't
 *                                        count). Stored as lastTest only if the credentials are unchanged since the probe
 *                                        began, else code credentials_changed. asUsername: only someone this provider
 *                                        would sync (else 409 CALENDAR_TEST_NOT_ALLOWED); audited TEST_AS_USER.
 *   PUT    /settings                   partial CalendarSyncSettings → CalendarSyncSettings (ModuleSetting activities/calendarSync).
 *                                        409 DOMAIN_IN_USE when a removed company domain is still a provider's.
 *   PUT    /sync-types                 { "<Followup Type>": boolean } → syncTypes (option meta calendarSync; Task / Note refused)
 *   PUT    /video-types                { "<Followup Type>": boolean } → syncTypes (option meta videoMeeting: offers a Video
 *                                        meeting on the activity form; Task / Note refused; Calendar Phase 3, P3-1)
 *   GET    /people                     ?search&issue=any|missing|duplicate|not_company|calendar_problem → active non-group users
 *                                        [{ username, fullName, department, role, email, emailIssue,
 *                                           calendar: { target, reason, connection, choice } }]
 *                                        (P2-7: connection.webhook { status: active|failed|waiting, expiresAt } | null)
 *   PUT    /people/:username/email     { email (required; '' / null clears), allowOtherDomain? } → person row
 *                                        (users/userEmail.service.ts: lower-cased, unique among active non-group users,
 *                                        company domain unless allowOtherDomain; audited User UPDATE). The person's
 *                                        calendar sync moves to the new mailbox.
 *   PUT    /people/:username/calendar  { provider? (google|microsoft|fake|null = by email domain), excluded?, note?,
 *                                        importMeetings? (P2-8 "Import customer meetings") } → person row
 *                                        (CalendarSyncUser, audited; the person is reconciled at once). importMeetings
 *                                        true needs the company switch allowMeetingImport (409 MEETING_IMPORT_OFF);
 *                                        turning it on starts one full pull of the person's calendar
 *   POST   /people/:username/calendar/check → person row + { check: ok|user_error|provider_unhealthy|transient|skipped }
 *                                        ("Check now"; 409 CALENDAR_NOT_SYNCED without a live row; same rate limit as tests)
 *   POST   /people/:username/calendar/sync  → person row + { sync: { status: queued|done|recent|busy|not_ready|failed|off,
 *                                        changed?, lastSyncedAt } } (P2-5 "Sync now": pull the person's calendar changes
 *                                        now; 409 CALENDAR_NOT_SYNCED without a live row; same rate limit as tests)
 *
 * All integrations tab (INT-07, CRM-274 / CRM-275; connector.service.ts):
 *   GET    /overview                   → ConnectorDto[] in catalog order (key, label, category, description, availability,
 *                                        planItem, managedOn, enabled, health, healthText, lastRunAt, lastOkAt, lastErrorAt,
 *                                        lastError, usage, setup?)
 *   PUT    /quickemailverification     { enabled?, apiKey? (write-only, sealed) } → ConnectorDto. Audited.
 *   DELETE /quickemailverification/key → ConnectorDto (the server's key, if any, is used again). Audited.
 *   POST   /quickemailverification/test { apiKey? } → { ok, code, message, remainingCredits, testedAt, keySource } (one
 *                                        credit; same rate limit as tests; 409 CONNECTOR_NOT_CONFIGURED without a key)
 *
 * IndiaMART (INT-01, CRM-282; indiamart.service.ts, indiamart.pull.ts). Every call to IndiaMART (pulls and tests) keeps
 * its 5-minute gap: 409 INDIAMART_TOO_SOON ("Try again in N minutes"), 409 INDIAMART_BUSY while a pull runs.
 *   PUT    /indiamart                  { enabled?, apiKey? (write-only, sealed, ≥ 20 chars), settings? { pullMinutes 5–60,
 *                                        owner (active user | null), queryTypes (W|B|P|WA|BIZ, ≥ 1), productMap
 *                                        [{ text, category (active Product Category) }] ≤ 100 } } → ConnectorDto. Switching
 *                                        on needs a saved key (409 CONNECTOR_NOT_CONFIGURED); the first key save switches it
 *                                        on. Audited without the key.
 *   DELETE /indiamart/key              → ConnectorDto (key removed, switched off). Audited.
 *   POST   /indiamart/test             { apiKey? } → { ok, code, message, testedAt } (typed or saved key; one call for the last
 *                                        10 minutes, nothing added; recorded in the run log; same rate limit as tests)
 *   POST   /indiamart/pull             → ConnectorRunDto (Pull now: starts in the background; 409 CONNECTOR_NOT_CONFIGURED /
 *                                        CONNECTOR_OFF)
 *   GET    /indiamart/runs             ?before (ISO startedAt)&limit (≤ 100, default 25) → ConnectorRunDto[] newest first
 *   GET    /indiamart/runs/:id/items   → ConnectorItemDto[] (the enquiries the run handled)
 *   GET    /indiamart/items            ?outcome=created|linked|skipped|failed → ConnectorItemDto[] (≤ 200, newest first)
 *   POST   /indiamart/items/:id/retry  → ConnectorItemDto (a failed enquiry the pulls gave up on: retried by the next pull).
 *                                        Audited.
 *
 * Removed in P2-2b: GET /connections and POST /connections/:id/disconnect (the People tab covers both).
 */
const router = Router();
router.use(authenticate, requireAdminArea('channels'));

const TEST_LIMIT = 6;
const TEST_WINDOW_SECONDS = 60;
const TEST_LIMIT_MESSAGE = 'Too many connection tests. Wait a minute and try again.';
const testLimitKey = (req: Request) => `user:${req.user?.id ?? 'unknown'}`;

/**
 * In-memory fallback whenever Redis can't count a test (down, or a command failing while it reports ready), so the
 * probes can't be used to hammer Google / Microsoft. Per process.
 */
const localTestHits = new Map<string, { count: number; resetAt: number }>();
export function localTestLimit(key: string, now: number = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const entry = localTestHits.get(key);
    if (!entry || entry.resetAt <= now) {
        if (localTestHits.size > 1000) localTestHits.clear();
        localTestHits.set(key, { count: 1, resetAt: now + TEST_WINDOW_SECONDS * 1000 });
        return { allowed: true, retryAfterSeconds: 0 };
    }
    entry.count += 1;
    return { allowed: entry.count <= TEST_LIMIT, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}

export function localTestLimiter(req: Request, res: Response, next: NextFunction): void {
    const { allowed, retryAfterSeconds } = localTestLimit(testLimitKey(req));
    if (allowed) return next();
    res.setHeader('Retry-After', String(retryAfterSeconds));
    next(new HttpError(TEST_LIMIT_MESSAGE, StatusCodes.TOO_MANY_REQUESTS, { code: 'RATE_LIMITED' }));
}

/** 6 tests / min per admin: Redis when it can count, the in-memory limiter otherwise (never unlimited). */
export const testLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:integration-test',
    max: TEST_LIMIT,
    windowSeconds: TEST_WINDOW_SECONDS,
    keyGenerator: testLimitKey,
    message: TEST_LIMIT_MESSAGE,
    fallback: localTestLimiter,
});

const providerOf = (req: Request) => req.params.provider as IntegrationProviderKey;

router.get('/', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await integrationService.getAdmin());
});

router.put('/providers/:provider', validateRequest({ params: providerParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.saveProvider(providerOf(req), req.body, requireUser(req)), 'Saved');
});

router.delete('/providers/:provider/secret', validateRequest({ params: providerParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.clearSecret(providerOf(req), requireUser(req)), 'Secret removed');
});

router.post('/providers/:provider/test', validateRequest({ params: providerParamSchema }), testLimiter, async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.testProvider(providerOf(req), req.body ?? {}, requireUser(req)));
});

router.put('/settings', validateRequest({ body: settingsBodySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await saveCalendarSettings(req.body, requireUser(req)), 'Settings saved');
});

router.put('/sync-types', validateRequest({ body: syncTypesBodySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.saveSyncTypes(req.body, requireUser(req)), 'Saved');
});

router.put('/video-types', validateRequest({ body: syncTypesBodySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.saveVideoTypes(req.body, requireUser(req)), 'Saved');
});

router.get('/people', validateRequest({ query: peopleQuerySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.listPeople(req.query));
});

router.put('/people/:username/email', validateRequest({ params: usernameParamSchema, body: personEmailBodySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.setPersonEmail(String(req.params.username), req.body, requireUser(req)), 'Email saved');
});

router.put('/people/:username/calendar', validateRequest({ params: usernameParamSchema, body: personCalendarBodySchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.setPersonCalendar(String(req.params.username), req.body, requireUser(req)), 'Calendar choice saved');
});

router.post('/people/:username/calendar/check', validateRequest({ params: usernameParamSchema }), testLimiter, async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.checkPersonCalendar(String(req.params.username)));
});

router.post('/people/:username/calendar/sync', validateRequest({ params: usernameParamSchema }), testLimiter, async (req: Request, res: Response) => {
    sendSuccess(res, await integrationService.syncPersonCalendar(String(req.params.username)));
});

router.get('/overview', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await connectorService.list());
});

router.put('/quickemailverification', validateRequest({ body: qevSaveSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await connectorService.saveQev(req.body, requireUser(req)), 'Saved');
});

router.delete('/quickemailverification/key', async (req: Request, res: Response) => {
    sendSuccess(res, await connectorService.removeQevKey(requireUser(req)), 'Key removed');
});

router.post('/quickemailverification/test', testLimiter, validateRequest({ body: qevTestSchema }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await connectorService.testQev(req.body));
});

router.put('/indiamart', validateRequest({ body: indiamartSaveSchema }), async (req: Request, res: Response) => {
    await indiamartService.save(req.body, requireUser(req));
    sendSuccess(res, await connectorService.get('indiamart'), 'Saved');
});

router.delete('/indiamart/key', async (req: Request, res: Response) => {
    await indiamartService.removeKey(requireUser(req));
    sendSuccess(res, await connectorService.get('indiamart'), 'Key removed');
});

router.post('/indiamart/test', testLimiter, validateRequest({ body: indiamartTestSchema }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await indiamartService.test(req.body, requireUser(req)));
});

router.post('/indiamart/pull', testLimiter, async (req: Request, res: Response) => {
    sendSuccess(res, await indiamartService.pull(requireUser(req)), 'Pull started', StatusCodes.ACCEPTED);
});

router.get('/indiamart/runs', validateRequest({ query: runsQuerySchema }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await indiamartService.runs(req.query));
});

router.get('/indiamart/runs/:id/items', validateRequest({ params: runParamSchema }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await indiamartService.runItems(String(req.params.id)));
});

router.get('/indiamart/items', validateRequest({ query: itemsQuerySchema }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await indiamartService.items(req.query));
});

router.post('/indiamart/items/:id/retry', validateRequest({ params: runParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await indiamartService.retryItem(String(req.params.id), requireUser(req)), 'The next pull retries it');
});

export default router;
