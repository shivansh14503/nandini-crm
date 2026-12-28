import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SystemHealthWarning } from '../../generated/prisma/client.js';
import type { AuditEntry } from '../../services/audit.service.js';
import type { TemplatedMailInput } from '../email/email.templateStore.js';
import type { NotificationInput } from '../notifications/notification.producer.js';
import { notificationHref } from '../notifications/notification.service.js';
import type { AlertRecipient } from '../security-alerts/securityAlert.service.js';
import { checkOnce, type CheckDeps } from './systemHealth.check.js';
import type { BackupHistory, DbFile, SectionRead, ServerInfo } from './systemHealth.queries.js';
import { defaultHealthWarningSettings, type HealthWarningSettings } from './systemHealth.setting.js';
import { createWarningRaiser, warningNotifications } from './systemHealth.warnings.js';

const GB = 1024 ** 3;
const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-04T10:00:00.000Z');

const SERVER: ServerInfo = {
    engineEdition: 4,
    edition: 'Express Edition (64-bit)',
    productVersion: '16.0',
    databaseName: 'CRM_DB',
    recoveryModel: 'SIMPLE',
    login: 'crm_app',
    databaseUser: 'crm_app',
    utcOffsetMinutes: 330,
};

const RECIPIENTS: AlertRecipient[] = [
    { username: 'mona', role: 'Admin', email: 'mona@nandini.in', firstName: 'Mona', fullName: 'Mona Iyer' },
    { username: 'ravi', role: 'Admin', email: null, firstName: 'Ravi', fullName: 'Ravi Rao' },
];

/** An in-memory SystemHealthWarning table with the unique dedupeKey. */
function warningTable() {
    const rows: SystemHealthWarning[] = [];
    return {
        rows,
        table: {
            async findMany({ where }: { where: { kind: string; createdAt: { gt: Date } } }) {
                return rows.filter((r) => r.kind === where.kind && r.createdAt.getTime() > where.createdAt.gt.getTime());
            },
            async create({ data }: { data: Omit<SystemHealthWarning, 'id'> }) {
                if (rows.some((r) => r.dedupeKey === data.dedupeKey)) throw Object.assign(new Error('unique'), { code: 'P2002' });
                const row = { ...data, id: rows.length + 1 } as SystemHealthWarning;
                rows.push(row);
                return row;
            },
        },
    };
}

function setup(opts: { used?: number; engineEdition?: number; productVersion?: string; backups?: SectionRead<BackupHistory>; settings?: HealthWarningSettings; claim?: boolean; failFiles?: boolean } = {}) {
    let now = NOW;
    const settings = opts.settings ?? defaultHealthWarningSettings();
    const warnings = warningTable();
    const audits: AuditEntry[] = [];
    const notified: NotificationInput[][] = [];
    const mails: TemplatedMailInput[] = [];
    const raiser = createWarningRaiser({
        db: { systemHealthWarning: warnings.table } as never,
        loadSettings: async () => settings,
        recipients: async () => RECIPIENTS,
        notify: async (rows) => notified.push(rows),
        sendMail: async (_key, input) => {
            mails.push(input);
            return { status: 'queued' } as never;
        },
        enqueueAudit: async (entry) => {
            audits.push(entry);
        },
        appUrl: () => 'https://crm.example.in/',
        now: () => now,
    });
    const upserts: { where: unknown; create: Record<string, unknown>; update: Record<string, unknown> }[] = [];
    const prunes: unknown[] = [];
    const files: DbFile[] = [
        { name: 'CRM_DB', type: 'data', physicalName: 'a.mdf', allocatedBytes: 9 * GB, usedBytes: opts.used ?? 7.2 * GB, maxSizeBytes: null, growth: '64 MB' },
        { name: 'CRM_DB_log', type: 'log', physicalName: 'a.ldf', allocatedBytes: GB, usedBytes: GB / 4, maxSizeBytes: null, growth: '10%' },
    ];
    let backupReads = 0;
    const deps: CheckDeps = {
        readers: {
            server: async () => ({ ...SERVER, engineEdition: opts.engineEdition ?? 4, productVersion: opts.productVersion ?? SERVER.productVersion }),
            files: async () => {
                if (opts.failFiles) throw new Error('db down');
                return files;
            },
            auditLogSize: async () => ({ rows: 1234, reservedBytes: null }),
            backups: async () => {
                backupReads++;
                return opts.backups ?? { available: true, value: { lastFull: null, lastDifferential: null, lastLog: null, recent: [], recentFull: [] } };
            },
        },
        db: {
            dbSizeSnapshot: {
                upsert: async (args: (typeof upserts)[number]) => {
                    upserts.push(args);
                    return args.create;
                },
                deleteMany: async (args: unknown) => {
                    prunes.push(args);
                    return { count: 0 };
                },
            },
        } as never,
        loadSettings: async () => settings,
        raise: (input) => raiser.raise(input),
        claim: async () => opts.claim ?? true,
        now: () => now,
    };
    return { deps, warnings, audits, notified, mails, upserts, prunes, backupReads: () => backupReads, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

const fullBackup = (hoursAgo: number) => {
    const finishedAt = new Date(NOW.getTime() - hoursAgo * HOUR);
    return { type: 'full' as const, startedAt: finishedAt, finishedAt, sizeBytes: GB, compressedBytes: null, copyOnly: false, device: null, damaged: false };
};

describe('system health check', () => {
    it('does nothing while another process holds the lock', async () => {
        const s = setup({ claim: false });
        const result = await checkOnce(s.deps);
        assert.deepEqual(result, { claimed: false, snapshot: false, storageWarning: false, backupWarning: false });
        assert.equal(s.upserts.length, 0);
        assert.equal(s.backupReads(), 0);
    });

    it('upserts today’s size snapshot (UTC day) and prunes those older than 400 days', async () => {
        const s = setup({ used: 3 * GB });
        const result = await checkOnce(s.deps);
        assert.equal(result.snapshot, true);
        assert.equal(result.storageWarning, false, '30% full');
        const [upsert] = s.upserts;
        assert.deepEqual(upsert.where, { day: new Date('2026-12-04T00:00:00.000Z') });
        assert.deepEqual(upsert.update, { dataAllocatedBytes: BigInt(9 * GB), dataUsedBytes: BigInt(3 * GB), logAllocatedBytes: BigInt(GB), auditRows: BigInt(1234) });
        assert.deepEqual(s.prunes[0], { where: { day: { lt: new Date('2025-10-30T00:00:00.000Z') } } });
    });

    it('raises a storage warning once across runs, then critical at once when the level rises', async () => {
        const s = setup({ backups: { available: true, value: { lastFull: fullBackup(2), lastDifferential: null, lastLog: null, recent: [], recentFull: [] } } });
        await checkOnce(s.deps);
        s.advance(HOUR);
        await checkOnce(s.deps);
        assert.equal(s.warnings.rows.length, 1, 'the second hourly run stays quiet');
        const [warning] = s.warnings.rows;
        assert.deepEqual([warning.kind, warning.level, warning.title, warning.recipients], ['storage', 'warning', 'Database is 72% full (7.2 GB of 10 GB)', 2]);
        assert.equal(s.notified.length, 1);
        assert.deepEqual(
            s.notified[0].map((n) => [n.username, n.kind, n.entityModule, n.entityId, n.dedupeKey]),
            [
                ['mona', 'system_health', 'system-health', 'storage', 'system_health:1:mona'],
                ['ravi', 'system_health', 'system-health', 'storage', 'system_health:1:ravi'],
            ],
        );
        assert.equal(s.mails.length, 1, 'only admins with an address');
        assert.equal(s.mails[0].vars.pageUrl, 'https://crm.example.in/admin/system-health?tab=storage');
        assert.equal(s.mails[0].essential, true);
        assert.equal(s.audits.length, 1);
        assert.deepEqual([s.audits[0].entityType, s.audits[0].action, s.audits[0].changedBy, s.audits[0].severity], ['SystemHealthWarning', 'CREATE', 'system', 'WARNING']);

        // 86% two days later: critical goes out at once, inside the warning's quiet week.
        const files = await s.deps.readers.files();
        files[0].usedBytes = 8.6 * GB;
        s.deps.readers.files = async () => files;
        s.advance(2 * 24 * HOUR);
        await checkOnce(s.deps);
        const storage = s.warnings.rows.filter((w) => w.kind === 'storage');
        assert.deepEqual(
            storage.map((w) => w.level),
            ['warning', 'critical'],
        );
        assert.equal(s.audits.find((a) => (a.changes as { level?: string }).level === 'critical')?.severity, 'CRITICAL');
    });

    it('measures against the same limit as the page: 50 GB on SQL Server 2025 Express, or an admin’s own limit on any edition', async () => {
        const fresh = { available: true as const, value: { lastFull: fullBackup(2), lastDifferential: null, lastLog: null, recent: [], recentFull: [] } };
        const roomy = setup({ productVersion: '17.0.1000.7', backups: fresh });
        assert.equal((await checkOnce(roomy.deps)).storageWarning, false, '7.2 GB of 50 GB is 14%');

        const filling = setup({ productVersion: '17.0.1000.7', used: 36 * GB, backups: fresh });
        await checkOnce(filling.deps);
        const [express] = filling.warnings.rows;
        assert.equal(express.title, 'Database is 72% full (36 GB of 50 GB)');
        assert.deepEqual(JSON.parse(express.detailsJson), { percentUsed: 72, usedBytes: 36 * GB, allocatedBytes: 9 * GB, limitBytes: 50 * GB, limitSource: 'express_2025', database: 'CRM_DB' });
        assert.match(filling.notified[0][0].body ?? '', /SQL Server Express limit of 50 GB of data/);
        assert.match(String(filling.mails[0].vars.meaning), /50 GB/);

        const settings = defaultHealthWarningSettings();
        settings.storage.limitGb = 40;
        const budget = setup({ engineEdition: 3, used: 30 * GB, settings, backups: fresh });
        await checkOnce(budget.deps);
        const [own] = budget.warnings.rows;
        assert.equal(own.title, 'Database is 75% full (30 GB of 40 GB)');
        assert.equal(JSON.parse(own.detailsJson).limitSource, 'override');
        assert.match(budget.notified[0][0].body ?? '', /the 40 GB size limit an admin set/);
    });

    it('raises a backup warning when the last full backup is too old (once a day), or there is none', async () => {
        const s = setup({ used: GB, backups: { available: true, value: { lastFull: fullBackup(31), lastDifferential: null, lastLog: null, recent: [], recentFull: [] } } });
        await checkOnce(s.deps);
        s.advance(HOUR);
        await checkOnce(s.deps);
        assert.equal(s.warnings.rows.length, 1);
        assert.deepEqual([s.warnings.rows[0].kind, s.warnings.rows[0].level, s.warnings.rows[0].title], ['backup', 'stale', 'No full backup for 31 hours']);
        assert.equal(s.notified[0][0].entityId, 'backups');
        assert.equal(s.mails[0].vars.pageUrl, 'https://crm.example.in/admin/system-health?tab=backups');
        s.advance(24 * HOUR);
        await checkOnce(s.deps);
        assert.equal(s.warnings.rows.length, 2, 'a day later it warns again');

        const never = setup({ used: GB });
        await checkOnce(never.deps);
        assert.equal(never.warnings.rows[0].title, 'No full backup on record');
        assert.match(never.notified[0][0].body ?? '', /no full backup of the CRM database on record/);
    });

    it('raises nothing for a fresh backup, unreadable history, an edition without the cap or warnings switched off', async () => {
        const fresh = setup({ used: GB, backups: { available: true, value: { lastFull: fullBackup(3), lastDifferential: null, lastLog: null, recent: [], recentFull: [] } } });
        assert.equal((await checkOnce(fresh.deps)).backupWarning, false);
        const unreadable = setup({ used: GB, backups: { available: false, reason: 'permission', hint: 'GRANT …' } });
        await checkOnce(unreadable.deps);
        assert.equal(unreadable.warnings.rows.length, 0);
        const standard = setup({ used: 50 * GB, engineEdition: 3, backups: { available: true, value: { lastFull: fullBackup(1), lastDifferential: null, lastLog: null, recent: [], recentFull: [] } } });
        await checkOnce(standard.deps);
        assert.equal(standard.warnings.rows.length, 0);
        assert.equal(standard.upserts.length, 1, 'the snapshot is still taken');

        const off = defaultHealthWarningSettings();
        off.storage.enabled = false;
        off.backups.enabled = false;
        const disabled = setup({ settings: off });
        await checkOnce(disabled.deps);
        assert.equal(disabled.warnings.rows.length, 0);
        assert.equal(disabled.backupReads(), 0, 'msdb is not read with backup warnings off');
        assert.equal(disabled.upserts.length, 1);
    });

    it('rings the bell but sends no email with Email admins off', async () => {
        const settings = defaultHealthWarningSettings();
        settings.emailAdmins = false;
        const s = setup({ settings });
        await checkOnce(s.deps);
        assert.ok(s.notified.length > 0);
        assert.equal(s.mails.length, 0);
    });

    it('keeps checking backups when the storage read fails, and never throws', async () => {
        const s = setup({ failFiles: true });
        const result = await checkOnce(s.deps);
        assert.equal(result.snapshot, false);
        assert.equal(result.backupWarning, true);
    });

    it('opens the page on the warning’s tab from the bell', () => {
        assert.equal(notificationHref('system-health', 'storage'), '/admin/system-health?tab=storage');
        assert.equal(notificationHref('system-health', 'backups'), '/admin/system-health?tab=backups');
        assert.equal(notificationHref('system-health', null), '/admin/system-health?tab=storage');
        const rows = warningNotifications({ id: 7, kind: 'backup', level: 'stale', title: 'No full backup for 30 hours' }, RECIPIENTS.slice(0, 1));
        assert.equal(rows[0].title, 'No full backup for 30 hours');
        assert.equal(rows[0].actor, 'system');
    });
});
