import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { secretBox } from '../../services/secretBox.js';
import { HttpError } from '../../utils/httpError.js';

/**
 * Outbound Email settings (Admin › Email › Outbound Email; docs/system-design.md › Email): one OutboundEmailSetting
 * row. Two ways to send:
 *   gmail  Gmail API as `senderEmail`, with the Google Workspace service account key already uploaded on Admin › API
 *          Integrations (domain-wide delegation, scope gmail.send). No credential is stored or shown here.
 *   smtp   the SMTP server entered on the page (host, port, security, username, password; CRM-149), or, while no
 *          host is saved there, the server's SMTP_* environment settings (MAIL_ENABLED + SMTP_HOST) as before.
 *          The password is sealed with secretBox (AAD `OutboundEmailSetting:1:smtpPass`), never returned to the
 *          browser, never logged and never written to the audit log (only whether one is saved).
 * No row = the SMTP environment settings alone (how the CRM sent mail before this page existed).
 *
 * Every process (API, worker) keeps a snapshot, refreshed at most every 30 s and right after a save in this process,
 * so `isMailConfigured()` stays synchronous for its callers.
 */

export const OUTBOUND_PROVIDERS = ['gmail', 'smtp'] as const;
export type OutboundProvider = (typeof OUTBOUND_PROVIDERS)[number];

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const DEFAULT_DAILY_LIMIT = 1500;
/** Google Workspace allows 2,000 messages per user per day. */
export const MAX_DAILY_LIMIT = 2000;
const SETTINGS_ID = 1;
export const SMTP_PASS_AAD = `OutboundEmailSetting:${SETTINGS_ID}:smtpPass`;
export const DEFAULT_SMTP_PORT = 587;

/** One-click presets on the page (the frontend keeps the same list in emailAdmin.types.ts). */
export const SMTP_PRESETS = {
    gmail: { label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 587, secure: false },
    outlook: { label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: false },
} as const;
const SNAPSHOT_TTL_MS = 30_000;

export interface OutboundSettings {
    provider: OutboundProvider;
    enabled: boolean;
    senderEmail: string | null;
    senderName: string | null;
    replyTo: string | null;
    dailyLimit: number;
    /** SMTP server entered on the page; null = use the SMTP_* environment settings. */
    smtpHost: string | null;
    smtpPort: number;
    /** true = TLS from the first byte (465); false = STARTTLS required (587). */
    smtpSecure: boolean;
    smtpUser: string | null;
    /** The sealed password (secretBox). Internal: never put in a DTO, a log or the audit log. */
    smtpPassEnc: string | null;
    lastTestAt: Date | null;
    lastTestOk: boolean | null;
    lastTestMessage: string | null;
    updatedBy: string | null;
    updatedAt: Date | null;
    /** False while no row exists (the SMTP environment settings alone). */
    saved: boolean;
}

export interface GoogleKeyInfo {
    configured: boolean;
    clientEmail: string | null;
    clientId: string | null;
}

export interface MailConfig {
    settings: OutboundSettings;
    googleKey: GoogleKeyInfo;
}

export type MailReadiness =
    | { ready: true; provider: OutboundProvider; fromEmail: string; fromName: string | null }
    | { ready: false; provider: OutboundProvider; reason: string };

const LEGACY: OutboundSettings = Object.freeze({
    provider: 'smtp',
    enabled: true,
    senderEmail: null,
    senderName: null,
    replyTo: null,
    dailyLimit: DEFAULT_DAILY_LIMIT,
    smtpHost: null,
    smtpPort: DEFAULT_SMTP_PORT,
    smtpSecure: false,
    smtpUser: null,
    smtpPassEnc: null,
    lastTestAt: null,
    lastTestOk: null,
    lastTestMessage: null,
    updatedBy: null,
    updatedAt: null,
    saved: false,
}) as OutboundSettings;

const NO_KEY: GoogleKeyInfo = { configured: false, clientEmail: null, clientId: null };

/** `Name <address>` of the MAIL_FROM setting, split. */
export function parseFromHeader(value: string): { name: string | null; email: string } {
    const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(value);
    if (match) return { name: match[1].trim() || null, email: match[2].trim() };
    return { name: null, email: value.trim() };
}

export const MAIL_OFF_REASONS = {
    switchedOff: 'Outgoing email is switched off on Admin › Email › Outbound Email.',
    noSender: 'No sender address is set on Admin › Email › Outbound Email.',
    noGoogleKey: 'No Google Workspace service account key is uploaded yet (Admin › Integrations › Calendar & email).',
    noEncryptionKey: 'INTEGRATIONS_ENCRYPTION_KEY is not set on the server, so the Google key cannot be read.',
    smtpOff: 'No SMTP server is set up: enter one on Admin › Email › Outbound Email (or set MAIL_ENABLED and SMTP_HOST on the server).',
    noSenderSmtp: 'No sender address is set: enter one on Admin › Email › Outbound Email (or use an SMTP username that is an email address).',
    noEncryptionKeySmtp: 'INTEGRATIONS_ENCRYPTION_KEY is not set on the server, so the saved SMTP password cannot be read.',
} as const;

type EnvMail = Pick<typeof ENV.MAIL, 'ENABLED' | 'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_SECURE' | 'SMTP_USER' | 'SMTP_PASS' | 'SMTP_EHLO_NAME'>;

/** What nodemailer is given (smtpTransportOptions in mail.service.ts), named like the environment settings. */
export interface SmtpSettings {
    SMTP_HOST: string | undefined;
    SMTP_PORT: number;
    SMTP_SECURE: boolean;
    SMTP_USER: string | undefined;
    SMTP_PASS: string | undefined;
    SMTP_EHLO_NAME: string | undefined;
}

/** Where SMTP settings come from: the page (a host is saved), the server's environment, or nowhere. Pure. */
export function smtpSourceOf(settings: Pick<OutboundSettings, 'smtpHost'>, mail: Pick<EnvMail, 'ENABLED' | 'SMTP_HOST'> = ENV.MAIL): 'page' | 'server' | null {
    if (settings.smtpHost) return 'page';
    return mail.ENABLED && mail.SMTP_HOST ? 'server' : null;
}

/**
 * The SMTP settings to send with: the page's (password opened here, only for the transport) or the environment's.
 * Null when neither is set up. Throws SecretBoxError when the saved password can't be opened.
 */
export function smtpSettingsOf(settings: OutboundSettings, mail: EnvMail = ENV.MAIL): SmtpSettings | null {
    const source = smtpSourceOf(settings, mail);
    if (source === 'page') {
        return {
            SMTP_HOST: settings.smtpHost ?? undefined,
            SMTP_PORT: settings.smtpPort,
            SMTP_SECURE: settings.smtpSecure,
            SMTP_USER: settings.smtpUser ?? undefined,
            SMTP_PASS: settings.smtpPassEnc ? secretBox.open(settings.smtpPassEnc, SMTP_PASS_AAD) : undefined,
            SMTP_EHLO_NAME: mail.SMTP_EHLO_NAME,
        };
    }
    if (source === 'server') {
        return { SMTP_HOST: mail.SMTP_HOST, SMTP_PORT: mail.SMTP_PORT, SMTP_SECURE: mail.SMTP_SECURE, SMTP_USER: mail.SMTP_USER, SMTP_PASS: mail.SMTP_PASS, SMTP_EHLO_NAME: mail.SMTP_EHLO_NAME };
    }
    return null;
}

/** Replaces the password inside an SMTP server's error text, in case a server echoes it back. */
export function maskSecret(text: string, secret: string | undefined): string {
    return secret && secret.length >= 3 ? text.split(secret).join('••••') : text;
}

/** The SMTP username in lower case when it is an email address (Gmail and Microsoft 365 send as that mailbox), else null. */
const usernameAddress = (user: string | null | undefined): string | null => (user && z.email().safeParse(user).success ? user.toLowerCase() : null);

/**
 * Whether and how mail can be sent with this configuration. Pure. There is no built-in sender: the From address is the
 * page's sender address, else (SMTP) the server's optional MAIL_FROM or the SMTP username when it is an address.
 * With none of these, mail is off with `noSenderSmtp` rather than sent from a made-up address.
 */
export function readinessOf(
    config: MailConfig,
    mail: Pick<typeof ENV.MAIL, 'ENABLED' | 'SMTP_HOST' | 'FROM'> & Partial<Pick<typeof ENV.MAIL, 'SMTP_USER'>> = ENV.MAIL,
    encryptionReady = secretBox.ready(),
): MailReadiness {
    const { settings, googleKey } = config;
    if (settings.provider === 'gmail') {
        if (!settings.enabled) return { ready: false, provider: 'gmail', reason: MAIL_OFF_REASONS.switchedOff };
        if (!settings.senderEmail) return { ready: false, provider: 'gmail', reason: MAIL_OFF_REASONS.noSender };
        if (!encryptionReady) return { ready: false, provider: 'gmail', reason: MAIL_OFF_REASONS.noEncryptionKey };
        if (!googleKey.configured) return { ready: false, provider: 'gmail', reason: MAIL_OFF_REASONS.noGoogleKey };
        return { ready: true, provider: 'gmail', fromEmail: settings.senderEmail, fromName: settings.senderName };
    }
    if (settings.saved && !settings.enabled) return { ready: false, provider: 'smtp', reason: MAIL_OFF_REASONS.switchedOff };
    const source = smtpSourceOf(settings, mail);
    if (!source) return { ready: false, provider: 'smtp', reason: MAIL_OFF_REASONS.smtpOff };
    const envFrom = mail.FROM ? parseFromHeader(mail.FROM) : null;
    let fromEmail: string | null;
    let fromName: string | null;
    if (source === 'page') {
        if (settings.smtpPassEnc && !encryptionReady) return { ready: false, provider: 'smtp', reason: MAIL_OFF_REASONS.noEncryptionKeySmtp };
        // Gmail and Microsoft 365 send as the signed-in mailbox: without a sender address, that is the username.
        const userEmail = usernameAddress(settings.smtpUser);
        fromEmail = settings.senderEmail ?? userEmail ?? envFrom?.email ?? null;
        fromName = settings.senderName ?? (settings.senderEmail || userEmail ? null : (envFrom?.name ?? null));
    } else {
        fromEmail = settings.senderEmail ?? envFrom?.email ?? usernameAddress(mail.SMTP_USER);
        fromName = settings.senderEmail ? settings.senderName : (settings.senderName ?? envFrom?.name ?? null);
    }
    if (!fromEmail) return { ready: false, provider: 'smtp', reason: MAIL_OFF_REASONS.noSenderSmtp };
    return { ready: true, provider: 'smtp', fromEmail, fromName };
}

type SettingsRow = Awaited<ReturnType<typeof prisma.outboundEmailSetting.findUnique>>;

function toSettings(row: SettingsRow): OutboundSettings {
    if (!row) return { ...LEGACY };
    return {
        provider: row.provider === 'smtp' ? 'smtp' : 'gmail',
        enabled: row.enabled,
        senderEmail: row.senderEmail,
        senderName: row.senderName,
        replyTo: row.replyTo,
        dailyLimit: row.dailyLimit,
        smtpHost: row.smtpHost,
        smtpPort: row.smtpPort,
        smtpSecure: row.smtpSecure,
        smtpUser: row.smtpUser,
        smtpPassEnc: row.smtpPassEnc,
        lastTestAt: row.lastTestAt,
        lastTestOk: row.lastTestOk,
        lastTestMessage: row.lastTestMessage,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt,
        saved: true,
    };
}

/** The Google key's non-secret facts (never the key). Imported lazily: the calendar registry pulls in a lot. */
async function loadGoogleKey(): Promise<GoogleKeyInfo> {
    try {
        const { loadProviderAccess } = await import('../calendar-sync/providers/registry.js');
        const access = await loadProviderAccess('google');
        if (!access.creds || access.creds.kind !== 'google') return NO_KEY;
        return { configured: true, clientEmail: access.creds.key.clientEmail, clientId: access.creds.key.clientId };
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Could not read the Google service account key for outbound email');
        return NO_KEY;
    }
}

let snapshot: { config: MailConfig; at: number } | null = null;
let loading: Promise<MailConfig> | null = null;

/** Reads the settings and the Google key's facts (fresh). */
export async function loadMailConfig(): Promise<MailConfig> {
    loading ??= (async () => {
        try {
            const [row, googleKey] = await Promise.all([prisma.outboundEmailSetting.findUnique({ where: { id: SETTINGS_ID } }), loadGoogleKey()]);
            const config = { settings: toSettings(row), googleKey };
            snapshot = { config, at: Date.now() };
            return config;
        } finally {
            loading = null;
        }
    })();
    return loading;
}

/** The snapshot, refreshed when older than 30 s. Falls back to the last snapshot (or the legacy settings) on a DB error. */
export async function getMailConfig(): Promise<MailConfig> {
    if (snapshot && Date.now() - snapshot.at < SNAPSHOT_TTL_MS) return snapshot.config;
    try {
        return await loadMailConfig();
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Could not read the outbound email settings');
        return snapshot?.config ?? { settings: { ...LEGACY }, googleKey: NO_KEY };
    }
}

/** The last snapshot (synchronous callers); the legacy SMTP settings until the first load. */
export const currentMailConfig = (): MailConfig => snapshot?.config ?? { settings: { ...LEGACY }, googleKey: NO_KEY };

/** Drops the snapshot (a save in this process, tests). */
export function invalidateMailConfig(): void {
    snapshot = null;
}

/** Tests: use this configuration. */
export function setMailConfigForTests(config: MailConfig | null): void {
    snapshot = config ? { config, at: Number.MAX_SAFE_INTEGER / 2 } : null;
}

let timer: NodeJS.Timeout | undefined;

/** Loads the snapshot at start-up and keeps it fresh (API and worker processes). */
export function startMailConfigRefresh(): void {
    void getMailConfig();
    timer ??= setInterval(() => void getMailConfig(), SNAPSHOT_TTL_MS);
    timer.unref();
}

export function stopMailConfigRefresh(): void {
    if (timer) clearInterval(timer);
    timer = undefined;
}

// ── Saving ────────────────────────────────────────────────────────────────────────────────────────────────────

const optionalEmail = (label: string) =>
    z
        .union([z.string(), z.null()])
        .optional()
        .transform((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v))
        .refine((v) => v === undefined || v === null || v === '' || z.email().safeParse(v).success, { message: `${label} must be a valid email address.` })
        .transform((v) => (v === '' ? null : v));

/** PUT /api/admin/email/outbound: any subset of the settings. */
export const outboundSettingsPatchSchema = z
    .object({
        provider: z.enum(OUTBOUND_PROVIDERS, { error: 'Send with must be Gmail API or SMTP.' }).optional(),
        enabled: z.boolean({ error: 'Sending must be on or off.' }).optional(),
        senderEmail: optionalEmail('Sender address'),
        senderName: z
            .union([z.string(), z.null()])
            .optional()
            .transform((v) => (typeof v === 'string' ? v.replace(/[\r\n"<>]/g, ' ').replace(/\s+/g, ' ').trim() || null : v))
            .refine((v) => !v || v.length <= 120, { message: 'Display name can be at most 120 characters.' }),
        replyTo: optionalEmail('Reply-to address'),
        dailyLimit: z.coerce
            .number({ error: 'Daily limit must be a number.' })
            .int('Daily limit must be a whole number.')
            .min(1, 'Daily limit must be at least 1.')
            .max(MAX_DAILY_LIMIT, `Daily limit can be at most ${MAX_DAILY_LIMIT} (the Google Workspace limit).`)
            .optional(),
        /** Empty / null = use the server's SMTP_* settings (also clears the saved username and password). */
        smtpHost: z
            .union([z.string(), z.null()])
            .optional()
            .transform((v) => (typeof v === 'string' ? v.trim().toLowerCase() || null : v))
            .refine((v) => !v || (v.length <= 255 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(v)), {
                message: 'SMTP server must be a host name such as smtp.office365.com.',
            }),
        smtpPort: z.coerce
            .number({ error: 'Port must be a number.' })
            .int('Port must be a whole number.')
            .min(1, 'Port must be between 1 and 65535.')
            .max(65535, 'Port must be between 1 and 65535.')
            .optional(),
        smtpSecure: z.boolean({ error: 'Security must be STARTTLS or SSL/TLS.' }).optional(),
        smtpUser: z
            .union([z.string(), z.null()])
            .optional()
            .transform((v) => (typeof v === 'string' ? v.trim() || null : v))
            .refine((v) => !v || (v.length <= 255 && !/[\r\n]/.test(v)), { message: 'Username can be at most 255 characters on one line.' }),
        /** A new password; empty / left out = keep the saved one; null = remove it. Never returned or logged. */
        smtpPassword: z
            .union([z.string(), z.null()])
            .optional()
            .refine((v) => typeof v !== 'string' || (v.length <= 500 && !/[\r\n]/.test(v)), { message: 'Password can be at most 500 characters on one line.' }),
    })
    .strict()
    .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

export type OutboundSettingsPatch = z.infer<typeof outboundSettingsPatchSchema>;

const legacySmtpOn = () => ENV.MAIL.ENABLED && Boolean(ENV.MAIL.SMTP_HOST);

/** How the settings row starts when it is first created: the way the server already sent (SMTP when its settings are on). */
export function firstSaveDefaults(smtpOn = legacySmtpOn()): { provider: OutboundProvider; enabled: boolean } {
    return { provider: smtpOn ? 'smtp' : 'gmail', enabled: smtpOn };
}

export const SETTINGS_FIELDS = ['provider', 'enabled', 'senderEmail', 'senderName', 'replyTo', 'dailyLimit', 'smtpHost', 'smtpPort', 'smtpSecure', 'smtpUser'] as const;

/** Changing any of these makes the last check stale. */
const TEST_RESET_FIELDS = ['provider', 'senderEmail', 'smtpHost', 'smtpPort', 'smtpSecure', 'smtpUser', 'smtpPassEnc'] as const;

/**
 * How and as whom mail is sent, and where replies go (the SMTP password too): set-password and reset links travel
 * through it, and a reply quotes them.
 */
export const OUTBOUND_TRANSPORT_FIELDS = ['provider', 'senderEmail', 'replyTo', 'smtpHost', 'smtpPort', 'smtpSecure', 'smtpUser'] as const;

export const OUTBOUND_TRANSPORT_FULL_ADMIN_MESSAGE = 'Only a full admin can change how mail is sent: the provider, sender or reply-to address, or SMTP server.';

/**
 * The transport fields a save changes (`smtpPassword` when it sets or removes a password). Pure. A field sent with its
 * saved value is not a change, so a form that sends every field can still save the others.
 */
export function changedTransportFields(data: Record<string, unknown>, before: OutboundSettings): string[] {
    const changed: string[] = OUTBOUND_TRANSPORT_FIELDS.filter((f) => f in data && data[f] !== before[f]);
    if ('smtpPassEnc' in data && (data.smtpPassEnc !== null || before.smtpPassEnc !== null)) changed.push('smtpPassword');
    return changed;
}

/**
 * Saves a patch (creating the row with the current values when it doesn't exist yet). Returns before / after. Without
 * `mayChangeTransport` (only a full admin may, SEC-10: pointing mail elsewhere could expose any account's set-password
 * link), a change to how or as whom mail is sent is 403 ADMIN_AREA_NOT_HELD on those fields.
 */
export async function saveOutboundSettings(
    patch: OutboundSettingsPatch,
    username: string,
    options: { mayChangeTransport?: boolean } = {},
): Promise<{ before: OutboundSettings; after: OutboundSettings }> {
    const before = toSettings(await prisma.outboundEmailSetting.findUnique({ where: { id: SETTINGS_ID } }));
    const data: Record<string, unknown> = {};
    for (const field of SETTINGS_FIELDS) if (patch[field] !== undefined) data[field] = patch[field];
    if (typeof patch.smtpPassword === 'string' && patch.smtpPassword !== '') {
        if (!secretBox.ready()) {
            throw HttpError.badRequest('INTEGRATIONS_ENCRYPTION_KEY is not set on the server, so an SMTP password cannot be stored. Ask whoever runs the server to set it.');
        }
        data.smtpPassEnc = secretBox.seal(patch.smtpPassword, SMTP_PASS_AAD);
    } else if (patch.smtpPassword === null) {
        data.smtpPassEnc = null;
    }
    // Back to the server's settings: drop the page's login too. A save that only repeats an empty host (the page sends
    // it with every save) leaves a login saved without a host alone when the caller may not change the transport.
    if (patch.smtpHost === null && (before.smtpHost !== null || options.mayChangeTransport !== false)) {
        data.smtpUser = null;
        data.smtpPassEnc = null;
    }
    if (options.mayChangeTransport === false) {
        const changed = changedTransportFields(data, before);
        if (changed.length > 0) {
            throw new HttpError(OUTBOUND_TRANSPORT_FULL_ADMIN_MESSAGE, 403, {
                code: 'ADMIN_AREA_NOT_HELD',
                errors: changed.map((field) => ({ message: OUTBOUND_TRANSPORT_FULL_ADMIN_MESSAGE, path: [field] })),
            });
        }
    }
    // Changing how or as whom mail is sent makes the last check stale.
    const resetsTest = TEST_RESET_FIELDS.some((f) => f in data && data[f] !== before[f]);
    const row = await prisma.outboundEmailSetting.upsert({
        where: { id: SETTINGS_ID },
        create: {
            id: SETTINGS_ID,
            // First save: keep sending the way the server did (SMTP when its environment settings are on).
            ...(before.saved ? { provider: before.provider, enabled: before.enabled } : firstSaveDefaults()),
            dailyLimit: before.dailyLimit,
            ...data,
            updatedBy: username,
        },
        update: { ...data, ...(resetsTest ? { lastTestAt: null, lastTestOk: null, lastTestMessage: null } : {}), updatedBy: username },
    });
    invalidateMailConfig();
    return { before, after: toSettings(row) };
}

/** Records the outcome of Check connection / Send test email. */
export async function recordOutboundTest(ok: boolean, message: string, at = new Date()): Promise<void> {
    await prisma.outboundEmailSetting
        .upsert({
            where: { id: SETTINGS_ID },
            // No row yet: create it as the first Save would (SMTP and on while the server's SMTP settings are on), so a
            // check on a never-saved page doesn't switch working SMTP mail off.
            create: { id: SETTINGS_ID, ...firstSaveDefaults(), lastTestAt: at, lastTestOk: ok, lastTestMessage: message.slice(0, 300) },
            update: { lastTestAt: at, lastTestOk: ok, lastTestMessage: message.slice(0, 300) },
        })
        .catch((err: Error) => logger.warn({ err: err.message }, 'Could not record the outbound email check'));
    invalidateMailConfig();
}

/** The address the CRM sends as (or would, once mail is fully set up), from the last snapshot; null when none is set. */
export function currentSenderEmail(config: MailConfig = currentMailConfig()): string | null {
    if (config.settings.senderEmail) return config.settings.senderEmail;
    const readiness = readinessOf(config);
    return readiness.ready ? readiness.fromEmail : null;
}
