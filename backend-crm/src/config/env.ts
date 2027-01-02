import 'dotenv/config';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { resolveDatabaseUrl } from './databaseUrl.js';
import { configureSecretBox, parseKeyRing, SecretBoxError } from '../services/secretBox.js';
import { configureFileCipher } from '../services/fileCipher.js';

/** Used only outside production so local dev starts without a secret; production must set JWT_SECRET. */
const DEV_JWT_SECRET = 'dev-only-insecure-jwt-secret-do-not-use-in-production';

/** `KEY=` (blank in .env) reads as not set. */
const blankToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
/** Optional text setting; blank = not set. */
const optionalText = z.preprocess(blankToUndefined, z.string().trim().optional());

/** CALENDAR_POLL_MINUTES values: the ones that divide 60, so the poll cron's ticks are evenly spaced. */
export const POLL_MINUTE_STEPS: readonly number[] = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60];

const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
        PORT: z.coerce.number().int().positive().default(8008),
        /**
         * Address the API listens on (code review S7). Unset: every network interface, as before. `127.0.0.1` keeps
         * the API reachable only from this machine (the Next.js `/api` proxy), when browsers and calendar webhooks
         * never call it directly.
         */
        LISTEN_HOST: optionalText,
        CLIENT_ORIGIN: z.url().default('http://localhost:8007'),
        /**
         * More browser origins allowed to call the API with the sign-in cookie (CORS), comma separated, e.g.
         * `http://10.0.32.127:8007`. Only needed when a page calls the API directly (NEXT_PUBLIC_API_URL / direct mode)
         * from an address other than CLIENT_ORIGIN; the usual same-origin `/api` proxy needs none (code review S3).
         */
        CORS_ALLOWED_ORIGINS: optionalText,
        /**
         * Express `trust proxy`: which proxies in front of the API may report the client's address (X-Forwarded-For),
         * for rate limits and audit IPs. A hop count (`1`, `2`), `true` / `false`, or addresses / names such as
         * `loopback` or `loopback, 10.0.0.0/8`. Unset: 1 hop in production, `loopback` in development (the Next.js
         * `/api` proxy on the same machine).
         */
        TRUST_PROXY: optionalText,
        LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

        JWT_SECRET: z.string().min(1).optional(),
        /** Lifetime of a login session: JWT expiry, auth cookie max-age and Redis session TTL. */
        SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(8 * 60 * 60),
        /**
         * SameSite of the sign-in cookie. `lax` (default): the browser keeps it off requests other websites start, so they
         * can't act as the signed-in user (CSRF). `none` only for a frontend on another site that calls the API directly
         * (`NEXT_PUBLIC_API_URL` on a different domain); it needs https.
         */
        COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

        DATABASE_URL: z.string({ error: 'DATABASE_URL (or DB_SERVER + DB_* variables) is required.' }).min(1),
        REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
        /**
         * Most database connections the API (or worker) keeps open (code review N3). Used unless DATABASE_URL sets
         * `connectionLimit` itself. A list page runs its count and its page side by side, search up to 18 queries.
         */
        DB_POOL_SIZE: z.coerce.number().int().min(2).max(200).default(20),
        /** Ping the database this often so pooled connections never go cold. 0 disables. */
        DB_KEEPALIVE_INTERVAL_MS: z.coerce.number().int().min(0).default(0),

        LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
        LOGIN_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(15 * 60),

        /** Timezone of wall-clock values entered in forms (ticket due dates) and of audit display times. */
        BUSINESS_TIMEZONE: z
            .string()
            .default('Asia/Kolkata')
            .refine((tz) => {
                try {
                    new Intl.DateTimeFormat('en-US', { timeZone: tz });
                    return true;
                } catch {
                    return false;
                }
            }, 'BUSINESS_TIMEZONE must be a valid IANA timezone (e.g. Asia/Kolkata).'),
        /** Run the BullMQ workers inside the API process (set false when running `npm run worker` separately). */
        RUN_WORKERS: z
            .enum(['true', 'false'])
            .default('true')
            .transform((value) => value === 'true'),

        /** PDF generation (src/modules/pdf): concurrent Chromium pages, per-render timeout, Redis cache TTL (0 disables). */
        PDF_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(3),
        PDF_RENDER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
        PDF_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(86_400).default(600),
        /** Chromium is closed after this long without a PDF and started again by the next one (0 keeps it open). */
        PDF_BROWSER_IDLE_SECONDS: z.coerce.number().int().min(0).max(86_400).default(300),
        /** Use an installed Chrome / Chromium instead of the browser Puppeteer downloads. */
        PUPPETEER_EXECUTABLE_PATH: z.string().trim().min(1).optional(),
        /**
         * Chromium's --no-sandbox: `auto` adds it when the API runs as root on Linux, or after Chrome reports its sandbox
         * can't start; `true` always; `false` never.
         */
        PDF_CHROMIUM_NO_SANDBOX: z
            .enum(['auto', 'true', 'false'])
            .default('auto')
            .transform((value): boolean | 'auto' => (value === 'auto' ? 'auto' : value === 'true')),

        /** Check saved lead / contact / organization emails in the background (syntax, typos, disposable, DNS). */
        EMAIL_VERIFICATION_ENABLED: z
            .enum(['true', 'false'])
            .default('true')
            .transform((value) => value === 'true'),
        /** QuickEmailVerification API key: adds the mailbox-exists check. Without it only the free checks run. */
        QUICKEMAILVERIFICATION_API_KEY: z.string().trim().min(1).optional(),
        /**
         * Admin bulk checks of at least this many addresses use the provider's List API (one CSV upload, polled);
         * smaller ones call the single-address API per address (the provider recommends that up to 1,000).
         */
        EMAIL_VERIFICATION_LIST_API_MIN: z.coerce.number().int().min(1).max(1_000_000).default(1_000),

        /** Audit log exports (kept 24 h). Shared storage when workers run in their own process. */
        AUDIT_EXPORT_DIR: z.string().trim().min(1).optional(),
        /** Ledger digests of the audit log: outside the database server, on storage its admins can't change. */
        AUDIT_DIGEST_DIR: z.string().trim().min(1).optional(),
        /** Longest a "Verify integrity" run may take; it reads the whole ledger (~100 s per million entries). */
        AUDIT_VERIFY_TIMEOUT_MS: z.coerce.number().int().min(60_000).max(6 * 60 * 60 * 1000).default(30 * 60 * 1000),

        /** Notifications (navbar bell): read rows older than this many days are deleted nightly, any row after twice that. */
        NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
        /**
         * The 9 AM morning summary email (it also needs outgoing email). Only the default of Admin › Jobs Monitor ›
         * Schedules (SYS-01) until an admin saves there.
         */
        MORNING_SUMMARY_ENABLED: z
            .enum(['true', 'false'])
            .default('true')
            .transform((value) => value === 'true'),
        /**
         * When the morning summary goes out by default, in BUSINESS_TIMEZONE (cron: minute hour * * day-of-week). The
         * schedules page keeps a time and weekdays; a pattern it can't read as those starts it at 09:00 Mon–Sat.
         */
        MORNING_SUMMARY_CRON: z
            .string()
            .trim()
            .default('0 9 * * 1-6')
            .refine((pattern) => [5, 6].includes(pattern.split(/\s+/).length), 'MORNING_SUMMARY_CRON must be a cron pattern such as "0 9 * * 1-6".'),
        /** Users with nothing due get no morning summary. */
        MORNING_SUMMARY_SKIP_EMPTY: z
            .enum(['true', 'false'])
            .default('true')
            .transform((value) => value === 'true'),

        /** Outgoing email (src/services/mail.service.ts). Off by default: nothing is sent until this is true and SMTP_HOST is set. */
        MAIL_ENABLED: z
            .enum(['true', 'false'])
            .default('false')
            .transform((value) => value === 'true'),
        /** SMTP server, e.g. smtp-relay.gmail.com (Google Workspace SMTP relay) or smtp.gmail.com (a mailbox + app password). */
        SMTP_HOST: optionalText,
        SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(587),
        /** true = TLS from the first byte (port 465); false = STARTTLS upgrade (port 587). */
        SMTP_SECURE: z
            .enum(['true', 'false'])
            .default('false')
            .transform((value) => value === 'true'),
        /** Optional: the relay authenticates the server by its IP address; a mailbox needs both. */
        SMTP_USER: optionalText,
        SMTP_PASS: optionalText,
        /** Host name sent in EHLO (Google's relay refuses a bare `localhost`), e.g. crm.nandiniinfosys.com. */
        SMTP_EHLO_NAME: optionalText,
        /**
         * Optional fallback sender (`Name <address>`) for server-environment SMTP. No built-in default: with no sender
         * on Admin › Email and no MAIL_FROM, mail goes out as SMTP_USER (when it is an address) or stays off.
         */
        MAIL_FROM: optionalText,
        /** Address of the web app as users open it, for links in emails. Defaults to CLIENT_ORIGIN. */
        APP_PUBLIC_URL: z.preprocess(blankToUndefined, z.url().optional()),
        /**
         * Browser push (COM-02): a VAPID key pair (base64url, `npx web-push generate-vapid-keys`). Both unset → the CRM
         * generates a pair once and keeps it in the database, sealed with INTEGRATIONS_ENCRYPTION_KEY (push is off when
         * that key isn't set either). Set both or neither.
         */
        WEB_PUSH_PUBLIC_KEY: optionalText,
        WEB_PUSH_PRIVATE_KEY: optionalText,
        /** Contact the push services may use (`mailto:` or https URL); default mailto: of the CRM's sender, else APP_PUBLIC_URL. */
        WEB_PUSH_SUBJECT: optionalText,
        /** EmailLog rows older than this many days are deleted nightly. */
        EMAIL_LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(180),

        /**
         * Integrations (Admin › Integrations, calendar sync): the key ring that seals client secrets and OAuth
         * tokens in the database (src/services/secretBox.ts). One base64 32-byte key, or `kid:base64,…` (first =
         * active). Unset → the app runs and integrations are "not ready"; malformed → start-up fails.
         */
        INTEGRATIONS_ENCRYPTION_KEY: z.preprocess(blankToUndefined, z.string().trim().optional()).superRefine((value, ctx) => {
            try {
                parseKeyRing(value);
            } catch (err) {
                ctx.addIssue({ code: 'custom', message: err instanceof SecretBoxError ? err.message : 'Invalid key ring.' });
            }
        }),
        /**
         * Virus scanning of uploads (CRM-344): ClamAV's clamd daemon over TCP (services/virusScanner.ts). Unset host →
         * scanning is off (start-up and System Health warn). VIRUS_SCAN_WHEN_DOWN: `block` (default) refuses uploads
         * while the scanner can't be reached; `allow` stores them marked unscanned (`npm run files:scan` checks them later).
         */
        CLAMAV_HOST: optionalText,
        CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
        CLAMAV_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(30_000),
        VIRUS_SCAN_WHEN_DOWN: z.enum(['block', 'allow'], { error: 'VIRUS_SCAN_WHEN_DOWN must be block or allow.' }).default('block'),
        /**
         * Uploaded files (RecordFile, CRM-340): the key ring that encrypts file contents in the database
         * (src/services/fileCipher.ts), written like INTEGRATIONS_ENCRYPTION_KEY. Unset → new files are stored
         * unencrypted (start-up and System Health warn); malformed → start-up fails.
         */
        FILES_ENCRYPTION_KEY: z.preprocess(blankToUndefined, z.string().trim().optional()).superRefine((value, ctx) => {
            try {
                parseKeyRing(value);
            } catch (err) {
                ctx.addIssue({ code: 'custom', message: err instanceof SecretBoxError ? err.message : 'Invalid key ring.' });
            }
        }),
        /**
         * Public base URL of this API as Google / Microsoft reach it (no trailing slash): calendar webhook URLs (P2-7)
         * are built from it. Default http://localhost:<PORT> outside production. Admin-managed calendar sync (P2-2b)
         * doesn't need it. Production: https://crm.nandiniinfosys.com.
         */
        PUBLIC_API_URL: z.preprocess(blankToUndefined, z.url().optional()),
        /**
         * Dev-only in-memory calendar provider `fake` in admin mode: it serves every company domain no enabled real provider
         * claims, so enrolment → check runs end to end without Google or Microsoft. Ignored,
         * with a start-up warning, when NODE_ENV=production. Never set it on the shared server.
         */
        CALENDAR_FAKE_PROVIDER: z
            .enum(['true', 'false'])
            .default('false')
            .transform((value) => value === 'true'),
        /**
         * Kill switch of the CRM → calendar push engine (Calendar Phase 2 P2-3b). `false` stops every push, the outbox
         * sweep and the enrolled job (links stay dirty and push once it is back on); connection checks still run.
         * Providers stay off until an admin switches them on, so `true` changes nothing until then.
         */
        CALENDAR_SYNC_ENABLED: z
            .enum(['true', 'false'])
            .default('true')
            .transform((value) => value === 'true'),
        /**
         * Default office hours of the calendar poll (Calendar Phase 2 P2-5; Admin › Jobs Monitor › Schedules, SYS-01, once
         * saved), business timezone, `HH:MM-HH:MM` (start before end, same day). Background pulls and the Redis-down fallback run only inside them, so SQL Server stays quiet
         * overnight; changes made in the calendar outside them arrive at the next start (or on Sync now).
         */
        CALENDAR_SYNC_HOURS: z
            .preprocess(blankToUndefined, z.string().trim().default('07:00-22:00'))
            .refine((value) => {
                const match = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-4]):([0-5]\d)$/.exec(value);
                if (!match) return false;
                const end = Number(match[3]) * 60 + Number(match[4]);
                return end <= 24 * 60 && Number(match[1]) * 60 + Number(match[2]) < end;
            }, 'CALENDAR_SYNC_HOURS must look like 07:00-22:00 (start before end, same day).'),
        /**
         * Default minutes between calendar polls inside the sync hours (P2-5; Jobs Monitor › Schedules once saved), 5. Only values that divide 60: the
         * cron's minute step restarts at :00 each hour, so 45 would poll 45 and 15 minutes apart.
         */
        CALENDAR_POLL_MINUTES: z.coerce
            .number()
            .int()
            .refine((value) => POLL_MINUTE_STEPS.includes(value), `CALENDAR_POLL_MINUTES must be one of ${POLL_MINUTE_STEPS.join(', ')} (a value that divides 60).`)
            .default(5),
        /**
         * Calendar webhooks (Calendar Phase 2 P2-7): the safety-net poll of a person whose Google push channel / Graph
         * subscription is healthy, in minutes (5–120, default 30). Polls of everyone else keep CALENDAR_POLL_MINUTES, and
         * every poll stays inside CALENDAR_SYNC_HOURS.
         */
        CALENDAR_POLL_MINUTES_WITH_WEBHOOKS: z.coerce.number().int().min(5).max(120).default(30),
        /**
         * Calendar webhooks on / off (P2-7), default true. Effective only when PUBLIC_API_URL starts with https:// (Google
         * and Microsoft only call https addresses with a valid certificate); false stops every channel at the next nightly
         * run and polling carries on alone.
         */
        CALENDAR_WEBHOOKS_ENABLED: z
            .enum(['true', 'false'])
            .default('true')
            .transform((value) => value === 'true'),
        /**
         * Email logging (Calendar Phase 4) server kill switch, default true. The company switch on Admin › API
         * Integrations decides; false here stops every mailbox run (logged emails stay readable).
         */
        EMAIL_LOG_ENABLED: z
            .enum(['true', 'false'])
            .default('true')
            .transform((value) => value === 'true'),
        /** Minutes between two email-logging runs of one mailbox (5–120, default 15), inside CALENDAR_SYNC_HOURS only. */
        EMAIL_LOG_POLL_MINUTES: z.coerce.number().int().min(5).max(120).default(15),

        /**
         * Booking links (Calendar Phase 4): the key that signs the times a public booking page offers (slot tokens,
         * booking-links/bookingLink.token.ts). Optional: unset → a key derived from JWT_SECRET (HKDF, its own purpose).
         * Set it (≥ 32 random characters) to rotate slot tokens without signing everyone out. Same value on every API
         * instance. Changing it only voids times shown in the last 30 minutes.
         */
        BOOKING_SIGNING_KEY: z.preprocess(blankToUndefined, z.string().min(32, 'BOOKING_SIGNING_KEY must be at least 32 characters.').optional()),
    })
    .superRefine((env, ctx) => {
        if (env.NODE_ENV === 'production' && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
            ctx.addIssue({
                code: 'custom',
                path: ['JWT_SECRET'],
                message: 'JWT_SECRET must be set to at least 32 characters in production.',
            });
        }
        if (Boolean(env.WEB_PUSH_PUBLIC_KEY) !== Boolean(env.WEB_PUSH_PRIVATE_KEY)) {
            ctx.addIssue({ code: 'custom', path: ['WEB_PUSH_PRIVATE_KEY'], message: 'Set both WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY, or neither.' });
        }
    });

const parsed = envSchema.safeParse({ ...process.env, DATABASE_URL: resolveDatabaseUrl() });

if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `  • ${issue.path.join('.') || 'env'}: ${issue.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
}

const env = parsed.data;

/** Parsed again here (the schema only validated it): the ring the secret box seals and opens with. */
const integrationsKeyRing = parseKeyRing(env.INTEGRATIONS_ENCRYPTION_KEY);
configureSecretBox(integrationsKeyRing);
/** The ring uploaded files are encrypted with (null: stored unencrypted). */
const filesKeyRing = parseKeyRing(env.FILES_ENCRYPTION_KEY);
configureFileCipher(filesKeyRing);
const publicApiUrl = (env.PUBLIC_API_URL ?? (env.NODE_ENV === 'production' ? undefined : `http://localhost:${env.PORT}`))?.replace(/\/+$/, '');

/**
 * Why integrations can't be used yet (Admin › Integrations shows it), or null when they can. Admin-managed calendar
 * sync (P2-2b) needs no redirect URI, so PUBLIC_API_URL no longer gates readiness (webhooks, P2-7, still need it).
 */
export type IntegrationsNotReadyReason = 'key_missing';
const integrationsReadyReason: IntegrationsNotReadyReason | null = !integrationsKeyRing ? 'key_missing' : null;

/**
 * Why calendar webhooks are off (P2-7), or null when they are live: no public address, not https, switched off with
 * CALENDAR_WEBHOOKS_ENABLED=false, calendar sync itself switched off (CALENDAR_SYNC_ENABLED=false), or no
 * INTEGRATIONS_ENCRYPTION_KEY (channel tokens are signed with it; webhooksLive() needs it too).
 */
export const WEBHOOKS_OFF_REASONS = ['no_public_url', 'needs_https', 'disabled', 'sync_disabled', 'key_missing'] as const;
export type WebhooksOffReason = (typeof WEBHOOKS_OFF_REASONS)[number];
const webhooksOffReason: WebhooksOffReason | null = !publicApiUrl
    ? 'no_public_url'
    : !publicApiUrl.startsWith('https://')
      ? 'needs_https'
      : !env.CALENDAR_WEBHOOKS_ENABLED
        ? 'disabled'
        : !env.CALENDAR_SYNC_ENABLED
          ? 'sync_disabled'
          : !integrationsKeyRing
            ? 'key_missing'
            : null;

/** TRUST_PROXY as Express takes it: a hop count, a boolean, or a list of addresses / subnets / names. */
export function parseTrustProxy(value: string | undefined, isProduction: boolean): number | boolean | string {
    if (value === undefined) return isProduction ? 1 : 'loopback';
    if (/^\d+$/.test(value)) return Number(value);
    if (value === 'true' || value === 'false') return value === 'true';
    return value;
}

export const ENV = {
    NODE_ENV: env.NODE_ENV,
    IS_PRODUCTION: env.NODE_ENV === 'production',
    PORT: env.PORT,
    LISTEN_HOST: env.LISTEN_HOST ?? null,
    CLIENT_ORIGIN: env.CLIENT_ORIGIN,
    CORS_ALLOWED_ORIGINS: (env.CORS_ALLOWED_ORIGINS ?? '')
        .split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean),
    TRUST_PROXY: parseTrustProxy(env.TRUST_PROXY, env.NODE_ENV === 'production'),
    LOG_LEVEL: env.LOG_LEVEL,
    JWT_SECRET: env.JWT_SECRET ?? DEV_JWT_SECRET,
    /** True when the insecure development secret is in use (logged as a warning at startup). */
    USING_DEV_JWT_SECRET: !env.JWT_SECRET,
    SESSION_TTL_SECONDS: env.SESSION_TTL_SECONDS,
    DATABASE_URL: env.DATABASE_URL,
    DB_POOL_SIZE: env.DB_POOL_SIZE,
    DB_KEEPALIVE_INTERVAL_MS: env.DB_KEEPALIVE_INTERVAL_MS,
    REDIS_URL: env.REDIS_URL,
    BUSINESS_TIMEZONE: env.BUSINESS_TIMEZONE,
    RUN_WORKERS: env.RUN_WORKERS,
    RATE_LIMIT: {
        LOGIN_MAX: env.LOGIN_RATE_LIMIT_MAX,
        LOGIN_WINDOW_SECONDS: env.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    },
    PDF: {
        MAX_CONCURRENCY: env.PDF_MAX_CONCURRENCY,
        RENDER_TIMEOUT_MS: env.PDF_RENDER_TIMEOUT_MS,
        CACHE_TTL_SECONDS: env.PDF_CACHE_TTL_SECONDS,
        BROWSER_IDLE_MS: env.PDF_BROWSER_IDLE_SECONDS * 1000,
        PUPPETEER_EXECUTABLE_PATH: env.PUPPETEER_EXECUTABLE_PATH,
        CHROMIUM_NO_SANDBOX: env.PDF_CHROMIUM_NO_SANDBOX,
    },
    EMAIL_VERIFICATION: {
        ENABLED: env.EMAIL_VERIFICATION_ENABLED,
        QEV_API_KEY: env.QUICKEMAILVERIFICATION_API_KEY,
        LIST_API_MIN: env.EMAIL_VERIFICATION_LIST_API_MIN,
    },
    AUDIT: {
        EXPORT_DIR: path.resolve(env.AUDIT_EXPORT_DIR ?? path.join(os.tmpdir(), 'nandini-crm', 'audit-exports')),
        DIGEST_DIR: path.resolve(env.AUDIT_DIGEST_DIR ?? path.join('storage', 'audit-digests')),
        /** True when AUDIT_DIGEST_DIR is set (the default folder sits next to the app: fine for development only). */
        DIGEST_DIR_CONFIGURED: Boolean(env.AUDIT_DIGEST_DIR),
        VERIFY_TIMEOUT_MS: env.AUDIT_VERIFY_TIMEOUT_MS,
    },
    COOKIE: {
        NAME: 'token',
        MAX_AGE_MS: env.SESSION_TTL_SECONDS * 1000,
        SAME_SITE: env.COOKIE_SAME_SITE,
    },
    /** In-app notifications and the morning summary email (src/modules/notifications). */
    NOTIFICATIONS: {
        RETENTION_DAYS: env.NOTIFICATION_RETENTION_DAYS,
        MORNING_SUMMARY_ENABLED: env.MORNING_SUMMARY_ENABLED,
        MORNING_SUMMARY_CRON: env.MORNING_SUMMARY_CRON,
        MORNING_SUMMARY_SKIP_EMPTY: env.MORNING_SUMMARY_SKIP_EMPTY,
    },
    /** Outgoing email (src/services/mail.service.ts). */
    MAIL: {
        ENABLED: env.MAIL_ENABLED,
        SMTP_HOST: env.SMTP_HOST,
        SMTP_PORT: env.SMTP_PORT,
        SMTP_SECURE: env.SMTP_SECURE,
        SMTP_USER: env.SMTP_USER,
        SMTP_PASS: env.SMTP_PASS,
        SMTP_EHLO_NAME: env.SMTP_EHLO_NAME,
        FROM: env.MAIL_FROM,
        /** Base of links in emails, without a trailing slash. */
        APP_PUBLIC_URL: (env.APP_PUBLIC_URL ?? env.CLIENT_ORIGIN).replace(/\/+$/, ''),
        LOG_RETENTION_DAYS: env.EMAIL_LOG_RETENTION_DAYS,
    },
    /** Browser push (src/modules/push). Keys null = generated once and stored (push.keys.ts). */
    WEB_PUSH: {
        PUBLIC_KEY: env.WEB_PUSH_PUBLIC_KEY ?? null,
        PRIVATE_KEY: env.WEB_PUSH_PRIVATE_KEY ?? null,
        SUBJECT: env.WEB_PUSH_SUBJECT ?? null,
    },
    /** Uploaded record files (CRM-340). */
    FILES: {
        /** Whether FILES_ENCRYPTION_KEY is set (new files are encrypted). */
        ENCRYPTION_KEY_CONFIGURED: filesKeyRing !== null,
    },
    /** Virus scanning of uploads with ClamAV (CRM-344); null host = off. */
    VIRUS_SCAN: {
        HOST: env.CLAMAV_HOST ?? null,
        PORT: env.CLAMAV_PORT,
        TIMEOUT_MS: env.CLAMAV_TIMEOUT_MS,
        WHEN_DOWN: env.VIRUS_SCAN_WHEN_DOWN,
    },
    /** Booking links (Calendar Phase 4). */
    BOOKING: {
        /** BOOKING_SIGNING_KEY; null = derived from JWT_SECRET. */
        SIGNING_KEY: env.BOOKING_SIGNING_KEY ?? null,
    },
    /** Admin › Integrations and calendar sync (Calendar Phase 2). Client ids / secrets live in the database, sealed. */
    INTEGRATIONS: {
        /** Whether INTEGRATIONS_ENCRYPTION_KEY is set (the ring itself stays inside secretBox.ts). */
        KEY_CONFIGURED: integrationsKeyRing !== null,
        /** Kid new values are sealed with, e.g. `k1`; null without a key. */
        ACTIVE_KEY_ID: integrationsKeyRing?.activeKid ?? null,
        /** Public base URL of the API, no trailing slash; null in production until PUBLIC_API_URL is set. */
        PUBLIC_API_URL: publicApiUrl ?? null,
        /** True when PUBLIC_API_URL came from the environment rather than the localhost default. */
        PUBLIC_API_URL_CONFIGURED: Boolean(env.PUBLIC_API_URL),
        READY_REASON: integrationsReadyReason,
        /** The dev-only `fake` calendar provider is offered (CALENDAR_FAKE_PROVIDER=true outside production). */
        FAKE_PROVIDER: env.CALENDAR_FAKE_PROVIDER && env.NODE_ENV !== 'production',
        /** CALENDAR_FAKE_PROVIDER=true was set in production and is ignored (start-up warning). */
        FAKE_PROVIDER_IGNORED: env.CALENDAR_FAKE_PROVIDER && env.NODE_ENV === 'production',
        /** CALENDAR_SYNC_ENABLED: the push engine runs (P2-3b). */
        SYNC_ENABLED: env.CALENDAR_SYNC_ENABLED,
        /** CALENDAR_SYNC_HOURS (`HH:MM-HH:MM`, business timezone; parsed by calendar-sync/syncHours.ts). */
        SYNC_HOURS: env.CALENDAR_SYNC_HOURS,
        /** CALENDAR_POLL_MINUTES: minutes between polls inside the sync hours. */
        POLL_MINUTES: env.CALENDAR_POLL_MINUTES,
        /** CALENDAR_POLL_MINUTES_WITH_WEBHOOKS: safety-net poll of people whose webhook channel is healthy (P2-7). */
        POLL_MINUTES_WITH_WEBHOOKS: env.CALENDAR_POLL_MINUTES_WITH_WEBHOOKS,
        /** CALENDAR_WEBHOOKS_ENABLED as set (P2-7). */
        WEBHOOKS_ENABLED: env.CALENDAR_WEBHOOKS_ENABLED,
        /** Calendar webhooks are live: https PUBLIC_API_URL, CALENDAR_WEBHOOKS_ENABLED and CALENDAR_SYNC_ENABLED (P2-7). */
        WEBHOOKS_ACTIVE: webhooksOffReason === null,
        /** Why they are not (null while live). */
        WEBHOOKS_OFF_REASON: webhooksOffReason,
        /** EMAIL_LOG_ENABLED: email-logging runs may happen (the company switch still decides). */
        EMAIL_LOG_ENABLED: env.EMAIL_LOG_ENABLED,
        /** EMAIL_LOG_POLL_MINUTES: minutes between two runs of one mailbox (inside the sync hours). */
        EMAIL_LOG_POLL_MINUTES: env.EMAIL_LOG_POLL_MINUTES,
    },
} as const;
