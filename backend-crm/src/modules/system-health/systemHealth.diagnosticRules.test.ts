import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isMigrationName, migrationsOf, readinessChecks, redactConfig, type ReadinessFacts } from './systemHealth.diagnosticRules.js';

const at = (iso: string) => new Date(iso);

describe('diagnostics rules (SYS-03)', () => {
    it('migrations: applied, latest, pending from the folder, failed ones apart', () => {
        const dto = migrationsOf(
            [
                { name: '20270101000000_a', finishedAt: at('2027-01-01T00:00:00Z'), rolledBackAt: null },
                { name: '20270102000000_b', finishedAt: at('2027-01-02T00:00:00Z'), rolledBackAt: null },
                { name: '20270103000000_c', finishedAt: null, rolledBackAt: null },
                { name: '20270104000000_d', finishedAt: at('2027-01-04T00:00:00Z'), rolledBackAt: at('2027-01-04T00:01:00Z') },
            ],
            ['20270101000000_a', '20270102000000_b', '20270103000000_c', '20270104000000_d', '20270105000000_e'],
        );
        assert.equal(dto.applied, 2);
        assert.deepEqual(dto.latest, { name: '20270102000000_b', appliedAt: '2027-01-02T00:00:00.000Z' });
        assert.deepEqual(dto.failed, ['20270103000000_c', '20270104000000_d']);
        assert.deepEqual(dto.pending, ['20270105000000_e']);
        assert.equal(dto.folderRead, true);
    });

    it('migrations: a failed attempt that was applied later is not failed; no folder means nothing pending', () => {
        const dto = migrationsOf(
            [
                { name: '20270101000000_a', finishedAt: null, rolledBackAt: at('2027-01-01T00:00:00Z') },
                { name: '20270101000000_a', finishedAt: at('2027-01-01T01:00:00Z'), rolledBackAt: null },
            ],
            null,
        );
        assert.deepEqual(dto.failed, []);
        assert.deepEqual(dto.pending, []);
        assert.equal(dto.folderRead, false);
        assert.equal(isMigrationName('20270212090000_drop_pdf_template_active_dates'), true);
        assert.equal(isMigrationName('migration_lock.toml'), false);
    });

    const facts = (over: Partial<ReadinessFacts> = {}): ReadinessFacts => ({
        production: true,
        mail: { ready: true, reason: null },
        morningSummaryOn: true,
        appPublicUrl: 'https://crm.example.in',
        publicApiUrl: 'https://api.example.in',
        integrationsKey: true,
        filesKey: true,
        unencryptedFiles: 0,
        dbConnectionEncrypted: true,
        virusScan: { configured: true, scannerOk: true, whenDown: 'block', unscannedFiles: 0, infectedFiles: 0 },
        auditDigestDirSet: true,
        backup: 'ok',
        workersLive: 1,
        redisUp: true,
        pdfOk: true,
        push: 'ok',
        usingDevJwtSecret: false,
        migrationsPending: 0,
        ...over,
    });

    it('readiness: everything set up is all ok', () => {
        const checks = readinessChecks(facts());
        assert.ok(checks.length >= 10);
        assert.deepEqual(checks.filter((c) => c.status !== 'ok').map((c) => c.key), []);
    });

    it('readiness: names what is missing, with where to fix it', () => {
        const checks = readinessChecks(facts({ mail: { ready: false, reason: 'No sender address.' }, workersLive: 0, appPublicUrl: 'http://10.0.0.5:8007', backup: 'stale', migrationsPending: 2 }));
        const by = Object.fromEntries(checks.map((c) => [c.key, c]));
        assert.equal(by.mail.status, 'warning');
        assert.equal(by.mail.message, 'No sender address.');
        assert.equal(by.mail.href, '/admin/email?tab=outbound');
        assert.equal(by.morningSummary.status, 'warning', 'summary on without mail');
        assert.equal(by.workers.status, 'warning');
        assert.equal(by.appUrl.status, 'warning', 'not https in production');
        assert.equal(by.backups.status, 'warning');
        assert.match(by.migrations.message, /2 migration/);
        assert.equal(readinessChecks(facts({ production: false, appPublicUrl: 'http://localhost:3000' })).find((c) => c.key === 'appUrl')?.status, 'info');
        const files = (over: Partial<ReadinessFacts>) => readinessChecks(facts(over)).find((c) => c.key === 'filesKey');
        assert.equal(files({ filesKey: false })?.status, 'warning');
        assert.equal(files({ filesKey: false, production: false })?.status, 'info');
        assert.match(files({ unencryptedFiles: 3 })?.message ?? '', /3 file\(s\).*files:encrypt/);
        const db = (over: Partial<ReadinessFacts>) => readinessChecks(facts(over)).find((c) => c.key === 'dbConnection')?.status;
        assert.equal(db({ dbConnectionEncrypted: false }), 'warning');
        assert.equal(db({ dbConnectionEncrypted: null }), 'info');
        const virus = (v: Partial<ReadinessFacts['virusScan']>, over: Partial<ReadinessFacts> = {}) =>
            readinessChecks(facts({ ...over, virusScan: { ...facts().virusScan, ...v } })).find((c) => c.key === 'virusScan');
        assert.equal(virus({ configured: false })?.status, 'warning');
        assert.equal(virus({ configured: false }, { production: false })?.status, 'info');
        assert.match(virus({ scannerOk: false })?.message ?? '', /refused/);
        assert.match(virus({ scannerOk: false, whenDown: 'allow' })?.message ?? '', /unscanned/);
        assert.match(virus({ unscannedFiles: 4 })?.message ?? '', /4 older file\(s\).*files:scan/);
        assert.equal(virus({ infectedFiles: 1 })?.href, '/admin/audit-log?tab=alerts');
        const push = readinessChecks(facts({ push: 'no_keys' })).find((c) => c.key === 'push');
        assert.equal(push?.status, 'info');
        assert.equal(push?.href, '/admin/notifications');
    });

    it('redacts secrets and URL credentials, keeps the rest', () => {
        const out = redactConfig({
            PORT: 8008,
            JWT_SECRET: 'abc',
            DATABASE_URL: 'sqlserver://x;password=y',
            MAIL: { SMTP_HOST: 'smtp.example.in', SMTP_PASS: 'pw', SMTP_USER: 'u', FROM: 'CRM <crm@example.in>' },
            INTEGRATIONS: { KEY_CONFIGURED: true, ACTIVE_KEY_ID: 'k1', PUBLIC_API_URL: 'https://user:pw@api.example.in/x' },
            EMAIL_VERIFICATION: { QEV_API_KEY: undefined },
            list: ['redis://default:pw@host:6379'],
        }) as Record<string, Record<string, unknown>>;
        assert.equal(out.PORT, 8008);
        assert.equal(out.JWT_SECRET, 'set (hidden)');
        assert.equal(out.DATABASE_URL, 'set (hidden)');
        assert.equal(out.MAIL.SMTP_PASS, 'set (hidden)');
        assert.equal(out.MAIL.SMTP_HOST, 'smtp.example.in');
        assert.equal(out.INTEGRATIONS.KEY_CONFIGURED, true);
        assert.equal(out.INTEGRATIONS.ACTIVE_KEY_ID, 'set (hidden)');
        assert.equal(out.INTEGRATIONS.PUBLIC_API_URL, 'https://***@api.example.in/x');
        assert.equal(out.EMAIL_VERIFICATION.QEV_API_KEY, 'not set');
        assert.deepEqual(out.list, ['redis://***@host:6379']);
        assert.ok(!JSON.stringify(out).includes('pw'), 'no secret survives');
    });
});
