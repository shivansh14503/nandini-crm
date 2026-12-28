import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SecurityAlert } from '../../generated/prisma/client.js';
import type { AuditEntry } from '../../services/audit.service.js';
import { HttpError } from '../../utils/httpError.js';
import type { NotificationInput } from '../notifications/notification.producer.js';
import { notificationHref } from '../notifications/notification.service.js';
import { defaultAlertRules, type AlertRules } from './alertRules.setting.js';
import { alertNotifications, createSecurityAlertService, type AlertRecipient, type RaiseAlertInput } from './securityAlert.service.js';
import type { TemplatedMailInput } from '../email/email.templateStore.js';

const NOW = new Date('2026-12-04T10:05:00.000Z');

/** An in-memory SecurityAlert table with the unique dedupeKey. */
function fakeTable() {
    const rows: SecurityAlert[] = [];
    const matches = (row: SecurityAlert, where: Record<string, unknown> = {}): boolean =>
        Object.entries(where).every(([key, value]): boolean => {
            if (key === 'NOT') return !matches(row, value as Record<string, unknown>);
            const actual = row[key as keyof SecurityAlert];
            // SQL Server compares text whatever the case.
            if (value && typeof value === 'object' && 'in' in value) return (value.in as unknown[]).some((one) => String(one).toLowerCase() === String(actual).toLowerCase());
            if (value && typeof value === 'object' && 'gt' in value) return actual instanceof Date && actual.getTime() > (value.gt as Date).getTime();
            return actual === value;
        });
    const table = {
        async create({ data }: { data: Partial<SecurityAlert> }) {
            if (rows.some((r) => r.dedupeKey.toLowerCase() === String(data.dedupeKey).toLowerCase())) throw Object.assign(new Error('unique'), { code: 'P2002' });
            const row = {
                acknowledgedBy: null,
                acknowledgedAt: null,
                resolvedBy: null,
                resolvedAt: null,
                note: null,
                ...data,
                id: rows.length + 1,
            } as SecurityAlert;
            rows.push(row);
            return row;
        },
        async findFirst({ where }: { where?: Record<string, unknown> }) {
            return rows.find((r) => matches(r, where)) ?? null;
        },
        async findUnique({ where }: { where: { id: number } }) {
            return rows.find((r) => r.id === where.id) ?? null;
        },
        async findMany({ where, skip = 0, take = 100 }: { where?: Record<string, unknown>; skip?: number; take?: number }) {
            return rows
                .filter((r) => matches(r, where))
                .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
                .slice(skip, skip + take);
        },
        async count({ where }: { where?: Record<string, unknown> }) {
            return rows.filter((r) => matches(r, where)).length;
        },
        async updateMany({ where, data }: { where: Record<string, unknown>; data: Partial<SecurityAlert> }) {
            const hit = rows.filter((r) => matches(r, where));
            for (const row of hit) Object.assign(row, data);
            return { count: hit.length };
        },
    };
    return { rows, table };
}

function setup(opts: { rules?: AlertRules; recipients?: AlertRecipient[]; above?: (username: string) => string[]; failNotify?: boolean } = {}) {
    const { rows, table } = fakeTable();
    /** Runs once before the next updateMany (another admin acting at the same moment). */
    let beforeUpdate: (() => void) | undefined;
    const updateMany = table.updateMany;
    table.updateMany = async (args) => {
        const hook = beforeUpdate;
        beforeUpdate = undefined;
        hook?.();
        return updateMany(args);
    };
    const enqueued: AuditEntry[] = [];
    const recorded: AuditEntry[] = [];
    const notified: NotificationInput[][] = [];
    const mails: TemplatedMailInput[] = [];
    let now = NOW;
    const recipients = opts.recipients ?? [
        { username: 'mona', role: 'Admin', email: 'mona@nandini.in', firstName: 'Mona', fullName: 'Mona Iyer' },
        { username: 'raj', role: 'Admin', email: null, firstName: 'Raj', fullName: 'Raj Shah' },
    ];
    const db = { securityAlert: table } as never;
    const service = createSecurityAlertService({
        db,
        loadRules: async () => opts.rules ?? defaultAlertRules(),
        recipients: async () => recipients,
        above: ({ username }) => opts.above?.(username) ?? [],
        notify: async (list) => {
            if (opts.failNotify) throw new Error('db down');
            notified.push(list);
        },
        sendMail: async (_key, input) => {
            mails.push(input);
            return { status: 'queued' };
        },
        enqueueAudit: async (entry) => {
            enqueued.push(entry);
        },
        transaction: async (fn) => fn(db),
        recordAudit: async (_tx, entry) => {
            recorded.push(entry);
        },
        appUrl: () => 'https://crm.example.in',
        now: () => now,
    });
    return {
        service,
        rows,
        enqueued,
        recorded,
        notified,
        mails,
        setNow: (d: Date) => (now = d),
        beforeNextUpdate: (fn: () => void) => (beforeUpdate = fn),
    };
}

const failed = (over: Partial<RaiseAlertInput> = {}): RaiseAlertInput => ({
    rule: 'failed_sign_ins',
    subjectKey: '203.0.113.5',
    title: '6 failed sign-ins from 203.0.113.5 in 10 minutes',
    details: { ip: '203.0.113.5', windowMinutes: 10, threshold: 5, usernames: ['asha'] },
    eventCount: 6,
    windowStart: new Date(NOW.getTime() - 600_000),
    windowEnd: NOW,
    ...over,
});

describe('securityAlertService.raise', () => {
    it('stores the alert, audits it, rings every Monitoring admin and emails those with an address', async () => {
        const { service, rows, enqueued, notified, mails } = setup();
        const id = await service.raise(failed());
        assert.equal(id, 1);
        assert.equal(rows[0].status, 'open');
        assert.equal(rows[0].severity, 'WARNING');
        assert.match(rows[0].dedupeKey, /^failed_sign_ins:203\.0\.113\.5:\d+$/);
        assert.deepEqual(JSON.parse(rows[0].detailsJson), failed().details);
        assert.deepEqual(enqueued, [
            {
                entityType: 'SecurityAlert',
                entityId: '1',
                action: 'SECURITY_ALERT',
                changedBy: 'system',
                changes: { rule: 'failed_sign_ins', title: failed().title, subjectKey: '203.0.113.5', eventCount: 6 },
                severity: 'WARNING',
            },
        ]);
        assert.deepEqual(
            notified[0].map((n) => [n.username, n.kind, n.entityModule, n.entityId, n.dedupeKey]),
            [
                ['mona', 'security_alert', 'audit-log', '1', 'security_alert:1:mona'],
                ['raj', 'security_alert', 'audit-log', '1', 'security_alert:1:raj'],
            ],
        );
        assert.equal(mails.length, 1, 'only admins with an email address');
        assert.equal(mails[0].to, 'mona@nandini.in');
        assert.equal(mails[0].essential, true, 'past the daily limit');
        assert.equal(mails[0].deliver, 'queue');
        assert.equal(mails[0].dedupeKey, 'security_alert:1:mona');
        assert.equal(mails[0].vars.alertUrl, 'https://crm.example.in/admin/audit-log?tab=alerts&alert=1');
        assert.match(String(mails[0].vars.details), /Accounts tried: asha/);
    });

    it('the same rule and subject alert once per cooldown; once the cooldown has passed they alert again', async () => {
        const { service, rows, notified, setNow } = setup();
        assert.equal(await service.raise(failed()), 1);
        assert.equal(await service.raise(failed({ eventCount: 7 })), null);
        assert.equal(rows.length, 1);
        assert.equal(notified.length, 1);
        assert.equal(await service.raise(failed({ subjectKey: '198.51.100.7' })), 2, 'another subject alerts on its own');
        setNow(new Date(NOW.getTime() + 60 * 60_000));
        assert.equal(await service.raise(failed()), 3);
    });

    it('the cooldown slides: a burst seen on both sides of a clock-aligned bucket edge alerts once', async () => {
        const { service, rows, notified, setNow } = setup();
        // The 60-minute buckets roll over at 11:00 UTC: the 10:56 and 11:01 sweeps compute different dedupe keys.
        setNow(new Date('2026-12-04T10:56:00.000Z'));
        assert.equal(await service.raise(failed()), 1);
        setNow(new Date('2026-12-04T11:00:00.000Z'));
        assert.equal(await service.raise(failed()), null);
        setNow(new Date('2026-12-04T11:01:00.000Z'));
        assert.equal(await service.raise(failed()), null);
        assert.equal(rows.length, 1);
        assert.equal(notified.length, 1, 'no second bell');
        setNow(new Date('2026-12-04T11:56:30.000Z'));
        assert.equal(await service.raise(failed()), 2);
    });

    it('a window longer than the cooldown keeps the subject quiet for the window: the same events never alert twice', async () => {
        const rules = defaultAlertRules();
        rules.cooldownMinutes = 5;
        rules.deletes.windowMinutes = 60;
        const { service, rows, setNow } = setup({ rules });
        const deletes = (over: Partial<RaiseAlertInput> = {}): RaiseAlertInput => ({
            rule: 'mass_deletes',
            subjectKey: 'asha',
            title: '60 records deleted by asha in 1 hour',
            details: { username: 'asha', windowMinutes: 60, threshold: 50 },
            eventCount: 60,
            windowStart: new Date(NOW.getTime() - 3_600_000),
            windowEnd: NOW,
            actor: 'asha',
            ...over,
        });
        const start = NOW.getTime();
        const results: (number | null)[] = [];
        // A sweep each minute for two hours.
        for (let minute = 0; minute < 120; minute++) {
            setNow(new Date(start + minute * 60_000));
            results.push(await service.raise(deletes()));
        }
        assert.deepEqual(
            results.flatMap((id, minute) => (id === null ? [] : [minute])),
            [0, 60],
            'one alert per 60 minutes, not one per 5',
        );
        assert.equal(rows.length, 2);
        // The cooldown alone applies to a rule without a window (a large export).
        const exports = setup({ rules });
        const big = (): RaiseAlertInput => ({
            rule: 'large_export',
            subjectKey: 'ravi:leads',
            title: 'Leads export of 4,812 rows by ravi',
            details: {},
            eventCount: 4812,
            windowStart: NOW,
            windowEnd: NOW,
            actor: 'ravi',
        });
        assert.equal(await exports.service.raise(big()), 1);
        exports.setNow(new Date(start + 4 * 60_000));
        assert.equal(await exports.service.raise(big()), null);
        exports.setNow(new Date(start + 6 * 60_000));
        assert.equal(await exports.service.raise(big()), 2);
    });

    it('a rule switched off raises nothing; email admins off sends only the bell', async () => {
        const off = defaultAlertRules();
        off.failedSignIns.enabled = false;
        const a = setup({ rules: off });
        assert.equal(await a.service.raise(failed()), null);
        assert.equal(a.rows.length, 0);

        const quiet = defaultAlertRules();
        quiet.emailAdmins = false;
        const b = setup({ rules: quiet });
        assert.equal(await b.service.raise(failed()), 1);
        assert.equal(b.notified.length, 1);
        assert.equal(b.mails.length, 0);
    });

    it('admin access granted is CRITICAL, keyed by its event (each grant alerts), audited as the admin who granted it', async () => {
        const { service, rows, enqueued } = setup();
        const grant = (eventId: string): RaiseAlertInput => ({
            rule: 'admin_granted',
            subjectKey: 'ravi',
            eventId,
            title: 'Admin access granted: Ravi is now Admin (Full admin)',
            details: { actor: 'boss' },
            eventCount: 1,
            windowStart: NOW,
            windowEnd: NOW,
            actor: 'boss',
        });
        assert.equal(await service.raise(grant('e1')), 1);
        assert.equal(await service.raise(grant('e2')), 2);
        assert.equal(await service.raise(grant('e2')), null);
        assert.equal(rows[0].severity, 'CRITICAL');
        assert.equal(rows[0].dedupeKey, 'admin_granted:e1');
        assert.equal(enqueued[0].changedBy, 'boss');
        assert.equal(enqueued[0].severity, 'CRITICAL');
    });

    it('never throws: a failing bell still keeps the alert', async () => {
        const { service, rows } = setup({ failNotify: true });
        assert.equal(await service.raise(failed()), 1);
        assert.equal(rows.length, 1);
    });

    it('bell rows open the Alerts tab with the alert (a system kind)', () => {
        const rows = alertNotifications({ id: 7, rule: 'large_export', title: 'Leads export of 4,812 rows by ravi', eventCount: 4812 }, [{ username: 'Mona', role: 'Admin', email: null, firstName: null, fullName: 'Mona' }], 'ravi');
        assert.equal(rows[0].title, 'Security alert: Leads export of 4,812 rows by ravi');
        assert.equal(rows[0].dedupeKey, 'security_alert:7:mona');
        assert.equal(notificationHref(rows[0].entityModule ?? null, rows[0].entityId ?? null), '/admin/audit-log?tab=alerts&alert=7');
        assert.equal(notificationHref('audit-log', null), '/admin/audit-log?tab=alerts');
    });
});

describe('securityAlertService: list, acknowledge, resolve', () => {
    const actor = { username: 'mona', role: 'Admin' };

    it('lists newest first by status with paging, and sums the open and acknowledged alerts', async () => {
        const { service, setNow } = setup();
        for (let i = 0; i < 3; i++) {
            setNow(new Date(NOW.getTime() + i * 3_600_000));
            await service.raise(failed({ subjectKey: `10.0.0.${i}` }));
        }
        await service.acknowledge({ id: '1' }, actor);
        const open = await service.list({ status: 'open' }, actor);
        assert.deepEqual(
            open.items.map((a) => a.id),
            [3, 2],
        );
        assert.equal(open.total, 2);
        const all = await service.list({ status: 'all', page: '2', pageSize: '2' }, actor);
        assert.deepEqual(
            all.items.map((a) => a.id),
            [1],
        );
        assert.deepEqual({ total: all.total, page: all.page, pageSize: all.pageSize }, { total: 3, page: 2, pageSize: 2 });
        assert.deepEqual(await service.summary(actor), { open: 2, acknowledged: 1 });
        await assert.rejects(service.list({ status: 'closed' }, actor));
    });

    it('open → acknowledged → resolved, each audited once; a resolved alert can’t change again (409)', async () => {
        const { service, recorded } = setup();
        await service.raise(failed());
        const acked = await service.acknowledge({ id: '1' }, actor);
        assert.equal(acked.status, 'acknowledged');
        assert.equal(acked.acknowledgedBy, 'mona');
        assert.equal(acked.acknowledgedAt, NOW.toISOString());
        // Again: no change, no second audit entry.
        await service.acknowledge({ id: '1' }, actor);
        const resolved = await service.resolve({ id: '1' }, { note: 'Blocked the IP at the firewall.' }, { username: 'raj', role: 'Admin' });
        assert.equal(resolved.status, 'resolved');
        assert.equal(resolved.resolvedBy, 'raj');
        assert.equal(resolved.note, 'Blocked the IP at the firewall.');
        assert.deepEqual(resolved.details.ip, '203.0.113.5');
        assert.deepEqual(
            recorded.map((e) => [e.action, e.changedBy, (e.changes as { status: unknown }).status]),
            [
                ['SECURITY_ALERT_ACK', 'mona', { from: 'open', to: 'acknowledged' }],
                ['SECURITY_ALERT_RESOLVE', 'raj', { from: 'acknowledged', to: 'resolved' }],
            ],
        );
        const conflict = (err: unknown) => err instanceof HttpError && err.statusCode === 409 && err.code === 'ALERT_STATE_CHANGED';
        await assert.rejects(service.resolve({ id: '1' }, {}, actor), conflict);
        await assert.rejects(service.acknowledge({ id: '1' }, actor), conflict);
        assert.equal(recorded.length, 2);
    });

    it('resolve audits the status it really moved from when another admin acknowledged it meanwhile', async () => {
        const { service, rows, recorded, beforeNextUpdate } = setup();
        await service.raise(failed());
        // Loaded as open; another admin acknowledges it before this resolve's update runs.
        beforeNextUpdate(() => Object.assign(rows[0], { status: 'acknowledged', acknowledgedBy: 'raj', acknowledgedAt: NOW }));
        const resolved = await service.resolve({ id: '1' }, { note: 'Checked.' }, actor);
        assert.equal(resolved.status, 'resolved');
        assert.equal(resolved.acknowledgedBy, 'raj');
        assert.deepEqual(
            recorded.map((e) => [e.action, (e.changes as { status: unknown }).status]),
            [['SECURITY_ALERT_RESOLVE', { from: 'acknowledged', to: 'resolved' }]],
        );
        // Resolved by someone else meanwhile: 409, nothing audited.
        const other = setup();
        await other.service.raise(failed());
        other.beforeNextUpdate(() => Object.assign(other.rows[0], { status: 'resolved', resolvedBy: 'raj' }));
        await assert.rejects(other.service.resolve({ id: '1' }, {}, actor), (err: unknown) => err instanceof HttpError && err.statusCode === 409);
        assert.equal(other.recorded.length, 0);
    });

    it('an open alert resolves directly; a long note has no limit; unknown ids are 404', async () => {
        const { service } = setup();
        await service.raise(failed());
        const note = 'x'.repeat(20_000);
        const resolved = await service.resolve({ id: '1' }, { note }, actor);
        assert.equal(resolved.note, note);
        await assert.rejects(service.get({ id: '99' }, actor), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
        await assert.rejects(service.get({ id: 'abc' }, actor));
    });

    it('keeps an alert about what somebody did from the admins they are above', async () => {
        const root = { username: 'root', role: 'Super Admin' };
        const { service, notified, mails } = setup({
            recipients: [
                { ...root, email: 'root@nandini.in', firstName: 'Root', fullName: 'Root' },
                { ...actor, email: 'mona@nandini.in', firstName: 'Mona', fullName: 'Mona Iyer' },
            ],
            above: (username) => (username === 'mona' ? ['Root'] : []),
        });
        const opened = (subjectKey: string) => failed({ rule: 'many_records', subjectKey, title: `${subjectKey} opened 240 records`, details: { username: subjectKey }, actor: subjectKey });
        await service.raise(opened('root'));
        await service.raise(opened('ravi'));
        // An alert of the CRM itself is for everybody, whoever it names.
        await service.raise(failed({ subjectKey: 'root' }));
        assert.deepEqual(notified.map((rows) => rows.map(({ username }) => username)), [['root'], ['root', 'mona'], ['root', 'mona']]);
        assert.deepEqual(mails.map(({ toUsername }) => toUsername), ['root', 'root', 'mona', 'root', 'mona']);

        assert.deepEqual((await service.list({}, root)).items.map(({ id }) => id).sort(), [1, 2, 3]);
        assert.deepEqual((await service.list({}, actor)).items.map(({ id }) => id).sort(), [2, 3]);
        assert.deepEqual([await service.summary(root), await service.summary(actor)], [{ open: 3, acknowledged: 0 }, { open: 2, acknowledged: 0 }]);
        const missing = { statusCode: 404 };
        await assert.rejects(service.get({ id: '1' }, actor), missing);
        await assert.rejects(service.acknowledge({ id: '1' }, actor), missing);
        await assert.rejects(service.resolve({ id: '1' }, {}, actor), missing);
        assert.equal((await service.get({ id: '1' }, root)).id, 1);
    });
});
