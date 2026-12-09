/**
 * Diagnostics rules (admin plan SYS-03, Jira CRM-337; Admin › System Health › Diagnostics). Pure: the service
 * (systemHealth.diagnostics.ts) gathers the facts, these turn them into statuses, readiness checks and a redacted
 * configuration for the diagnostic bundle.
 */

export type ServiceStatus = 'ok' | 'warning' | 'error';
export type ServiceKey = 'api' | 'database' | 'redis' | 'pdf' | 'mail' | 'workers' | 'virusScanner';

export interface ServiceCheckDto {
    key: ServiceKey;
    label: string;
    status: ServiceStatus;
    /** One line: what is going on ("Connected", "No worker is running"). */
    summary: string;
    /** More detail (an error message, a version), or null. */
    detail: string | null;
    /** How long the check took, or null when it didn't time anything. */
    ms: number | null;
}

export type ReadinessStatus = 'ok' | 'warning' | 'info';

export interface ReadinessCheckDto {
    key: string;
    label: string;
    status: ReadinessStatus;
    message: string;
    /** Where it is fixed in the CRM (an admin page), or null when it is a server setting. */
    href: string | null;
}

export interface MigrationsDto {
    applied: number;
    latest: { name: string; appliedAt: string } | null;
    /** In `prisma/migrations` but not applied to this database (oldest first). */
    pending: string[];
    /** Started but never finished, or rolled back (need a look before the next deploy). */
    failed: string[];
    /** Whether the server could read its `prisma/migrations` folder (pending is empty when it couldn't). */
    folderRead: boolean;
}

export interface MigrationRow {
    name: string;
    finishedAt: Date | null;
    rolledBackAt: Date | null;
}

/** Applied, latest, pending and failed migrations from the `_prisma_migrations` rows and the folder's names. */
export function migrationsOf(rows: MigrationRow[], folderNames: string[] | null): MigrationsDto {
    const done = rows.filter((r) => r.finishedAt && !r.rolledBackAt).sort((a, b) => a.name.localeCompare(b.name));
    const doneNames = new Set(done.map((r) => r.name));
    const failed = [...new Set(rows.filter((r) => (!r.finishedAt || r.rolledBackAt) && !doneNames.has(r.name)).map((r) => r.name))].sort();
    const last = done.at(-1);
    return {
        applied: done.length,
        latest: last ? { name: last.name, appliedAt: (last.finishedAt as Date).toISOString() } : null,
        pending: (folderNames ?? []).filter((name) => !doneNames.has(name) && !failed.includes(name)).sort(),
        failed,
        folderRead: folderNames !== null,
    };
}

/** A migration folder name (`20270212090000_drop_pdf_template_active_dates`): 14 digits, underscore, words. */
export const isMigrationName = (name: string): boolean => /^\d{14}_[a-z0-9_]+$/i.test(name);

// ---- Readiness ----

export interface ReadinessFacts {
    production: boolean;
    mail: { ready: boolean; reason: string | null };
    morningSummaryOn: boolean;
    appPublicUrl: string;
    publicApiUrl: string | null;
    integrationsKey: boolean;
    /** FILES_ENCRYPTION_KEY is set (CRM-340). */
    filesKey: boolean;
    /** Uploaded files, profile photos and PDF images still stored unencrypted (null when they couldn't be counted). */
    unencryptedFiles: number | null;
    /** Virus scanning (CRM-344): off (no CLAMAV_HOST), the scanner's status, and files not yet scanned / found infected. */
    virusScan: { configured: boolean; scannerOk: boolean; whenDown: 'block' | 'allow'; unscannedFiles: number | null; infectedFiles: number | null };
    /** This API's own SQL Server connection is encrypted (null when it couldn't be read). */
    dbConnectionEncrypted: boolean | null;
    auditDigestDirSet: boolean;
    /** Backup level from Admin › System Health › Backups (`unknown` when msdb can't be read). */
    backup: 'ok' | 'stale' | 'unknown';
    workersLive: number;
    redisUp: boolean;
    pdfOk: boolean;
    /** Browser push (COM-02): `ok` with a key pair in force, else why not. */
    push: 'ok' | 'no_keys' | 'keys_unreadable';
    usingDevJwtSecret: boolean;
    migrationsPending: number;
}

const https = (url: string | null) => Boolean(url && /^https:\/\//i.test(url));

/** One readiness check per setting the CRM needs for production, in the order an admin would fix them. */
export function readinessChecks(f: ReadinessFacts): ReadinessCheckDto[] {
    const checks: ReadinessCheckDto[] = [];
    const add = (key: string, label: string, status: ReadinessStatus, message: string, href: string | null = null) => checks.push({ key, label, status, message, href });

    add(
        'migrations',
        'Database up to date',
        f.migrationsPending === 0 ? 'ok' : 'warning',
        f.migrationsPending === 0 ? 'Every database migration that came with this version is applied.' : `${f.migrationsPending} migration(s) not applied yet: run \`npx prisma migrate deploy\` on the server.`,
    );
    add(
        'redis',
        'Redis',
        f.redisUp ? 'ok' : 'warning',
        f.redisUp ? 'Connected: background jobs, caches and sign-in limits work.' : 'Not reachable: background jobs run inline and caches are off. Start Redis and check REDIS_URL.',
        f.redisUp ? null : '/admin/jobs',
    );
    add(
        'workers',
        'Background workers',
        f.workersLive > 0 ? 'ok' : 'warning',
        f.workersLive > 0 ? `${f.workersLive} worker process(es) running.` : 'No worker is running: reminders, emails and imports wait. Run `npm run worker` or start the API with RUN_WORKERS=true.',
        '/admin/jobs',
    );
    add(
        'mail',
        'Outgoing email',
        f.mail.ready ? 'ok' : 'warning',
        f.mail.ready ? 'Set up: invitations, reminders and summaries can be emailed.' : (f.mail.reason ?? 'Outgoing email is not set up.'),
        '/admin/email?tab=outbound',
    );
    if (f.morningSummaryOn && !f.mail.ready) {
        add('morningSummary', 'Morning summary', 'warning', 'The morning summary is on but no email can be sent. Set up outgoing email, or switch the summary off.', '/admin/jobs?tab=schedules');
    }
    add(
        'appUrl',
        'Link address in emails',
        https(f.appPublicUrl) ? 'ok' : f.production ? 'warning' : 'info',
        https(f.appPublicUrl)
            ? `Emails link to ${f.appPublicUrl}.`
            : `Emails link to ${f.appPublicUrl}, which is not https. Set APP_PUBLIC_URL to the address people open the CRM at.`,
    );
    add(
        'publicApi',
        'Public API address',
        https(f.publicApiUrl) ? 'ok' : 'info',
        https(f.publicApiUrl)
            ? `Calendar webhooks and web forms reach ${f.publicApiUrl}.`
            : 'PUBLIC_API_URL is not an https address: calendar changes come back by polling only (no webhooks).',
        '/admin/integrations',
    );
    add(
        'encryptionKey',
        'Encryption key',
        f.integrationsKey ? 'ok' : 'warning',
        f.integrationsKey ? 'Set: provider keys and passwords are stored sealed.' : 'INTEGRATIONS_ENCRYPTION_KEY is not set: calendar, Gmail and connector keys cannot be saved.',
        '/admin/integrations',
    );
    add(
        'filesKey',
        'File encryption',
        f.filesKey && f.unencryptedFiles === 0 ? 'ok' : f.production || f.filesKey ? 'warning' : 'info',
        !f.filesKey
            ? 'FILES_ENCRYPTION_KEY is not set: uploaded files, profile photos and PDF images are stored in the database unencrypted.'
            : f.unencryptedFiles
              ? `Set, but ${f.unencryptedFiles} file(s) uploaded before it are still unencrypted: run \`npm run files:encrypt\` on the server.`
              : 'Set: uploaded files, profile photos and PDF images are stored encrypted.',
    );
    {
        const v = f.virusScan;
        const status: ReadinessStatus = !v.configured
            ? f.production
                ? 'warning'
                : 'info'
            : !v.scannerOk || (v.infectedFiles ?? 0) > 0 || (v.unscannedFiles ?? 0) > 0
              ? 'warning'
              : 'ok';
        add(
            'virusScan',
            'Virus scanning',
            status,
            !v.configured
                ? 'CLAMAV_HOST is not set: uploads are not scanned for viruses.'
                : !v.scannerOk
                  ? v.whenDown === 'block'
                      ? "The virus scanner can't be reached: uploads are refused until it is back."
                      : "The virus scanner can't be reached: uploads are stored unscanned (VIRUS_SCAN_WHEN_DOWN=allow)."
                  : v.infectedFiles
                    ? `${v.infectedFiles} stored file(s) were found infected and are blocked: see Admin › Audit Log › Alerts.`
                    : v.unscannedFiles
                      ? `Uploads are scanned, but ${v.unscannedFiles} older file(s) aren't yet: run \`npm run files:scan\` on the server.`
                      : 'Every upload is scanned for viruses.',
            v.infectedFiles ? '/admin/audit-log?tab=alerts' : null,
        );
    }
    add(
        'dbConnection',
        'Encrypted database connection',
        f.dbConnectionEncrypted ? 'ok' : f.dbConnectionEncrypted === null ? 'info' : f.production ? 'warning' : 'info',
        f.dbConnectionEncrypted
            ? 'Traffic between the API and SQL Server is encrypted.'
            : f.dbConnectionEncrypted === null
              ? "Couldn't read whether the database connection is encrypted."
              : 'Traffic between the API and SQL Server is not encrypted: set DB_ENCRYPT=true (or encrypt=true in DATABASE_URL).',
    );
    add(
        'push',
        'Browser notifications',
        f.push === 'ok' ? 'ok' : 'info',
        f.push === 'ok'
            ? 'Set up: people can turn on browser notifications on My Profile.'
            : f.push === 'keys_unreadable'
              ? 'The stored push keys cannot be opened (the encryption key changed). Set WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY.'
              : 'Off: set INTEGRATIONS_ENCRYPTION_KEY (the CRM then makes its own push keys), or WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY.',
        '/admin/notifications',
    );
    add(
        'jwtSecret',
        'Sign-in secret',
        f.usingDevJwtSecret ? (f.production ? 'warning' : 'info') : 'ok',
        f.usingDevJwtSecret ? 'JWT_SECRET is not set: sign-ins use the development secret. Set a random 64-character secret.' : 'Set.',
    );
    add(
        'auditDigest',
        'Audit fingerprints folder',
        f.auditDigestDirSet ? 'ok' : 'info',
        f.auditDigestDirSet
            ? 'Nightly audit fingerprints are saved outside the database.'
            : 'AUDIT_DIGEST_DIR is not set: fingerprints are saved next to the app. Point it at a folder the database cannot reach.',
        '/admin/audit-log',
    );
    add(
        'backups',
        'Backups',
        f.backup === 'ok' ? 'ok' : f.backup === 'stale' ? 'warning' : 'info',
        f.backup === 'ok' ? 'A recent full backup is on record.' : f.backup === 'stale' ? 'The last full backup is older than allowed.' : 'Backups could not be read from SQL Server (msdb).',
        '/admin/system-health?tab=backups',
    );
    add(
        'pdf',
        'PDF browser',
        f.pdfOk ? 'ok' : 'warning',
        f.pdfOk ? 'Chrome / Chromium starts: quotations and other PDFs can be printed.' : 'Chrome / Chromium could not start: PDFs fail. See the PDF line above for the cause.',
    );
    return checks;
}

// ---- Redaction (diagnostic bundle) ----

/** Config keys whose values are secrets or hold one (a connection string carries a password): only "set" / "not set". */
const SECRET_KEY = /secret|password|pass$|_pass_|key|token|private|credential|signing|database_url|redis_url|dsn/i;

/** The value shown for a secret: whether it is set, never the value. */
const hidden = (value: unknown) => (value === undefined || value === null || value === '' ? 'not set' : 'set (hidden)');

/**
 * A copy of a configuration object fit to share: values under secret-looking keys become "set (hidden)" / "not set",
 * URLs lose their user name and password, and the rest stays. Recurses into objects and arrays. Pure.
 */
export function redactConfig(value: unknown, key = ''): unknown {
    if (key && SECRET_KEY.test(key)) return typeof value === 'boolean' ? value : hidden(value);
    if (Array.isArray(value)) return value.map((v) => redactConfig(v));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, redactConfig(v, k)]));
    }
    if (typeof value === 'string') return value.replace(/(\w+:\/\/)[^/@\s]+@/g, '$1***@');
    return value;
}
