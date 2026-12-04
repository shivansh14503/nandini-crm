import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuditEntry } from '../../services/audit.service.js';
import { FULL_ADMIN_AREAS, NO_ADMIN_AREAS, type AdminAreaGrant } from '../roles/adminAreas.js';
import { defaultAlertRules, type AlertRules } from './alertRules.setting.js';
import type { RaiseAlertInput } from './securityAlert.service.js';
import { auditModuleKey, grantedUsers, noteAdminGrants, noteAuditLogExport, noteFailedSignIn, noteListExport, type SignalDeps } from './securityAlert.signals.js';

const NOW = new Date('2026-12-04T10:05:00.000Z');

function setup(opts: { rules?: AlertRules; redisDown?: boolean; failAudit?: boolean } = {}) {
    const raised: RaiseAlertInput[] = [];
    const audits: AuditEntry[] = [];
    const counters = new Map<string, number>();
    const names = new Map<string, Set<string>>();
    let ids = 0;
    const deps: SignalDeps = {
        loadRules: async () => opts.rules ?? defaultAlertRules(),
        raise: async (input) => {
            raised.push(input);
            return 1;
        },
        audit: async (entry) => {
            if (opts.failAudit) throw new Error('queue down');
            audits.push(entry);
        },
        counter: async (key, windowSeconds) => {
            if (opts.redisDown) return null;
            const count = (counters.get(key) ?? 0) + 1;
            counters.set(key, count);
            return { count, ttl: windowSeconds - 120 };
        },
        rememberName: async (key, username) => {
            const set = names.get(key) ?? new Set<string>();
            set.add(username);
            names.set(key, set);
            return [...set];
        },
        eventId: () => `event-${++ids}`,
        now: () => NOW,
    };
    return { deps, raised, audits, counters };
}

describe('failed sign-in counter', () => {
    it('counts every failure per IP (unknown usernames too) and raises at the threshold', async () => {
        const { deps, raised, counters } = setup();
        for (let i = 0; i < 4; i++) await noteFailedSignIn('::ffff:203.0.113.5', i % 2 ? 'asha' : null, deps);
        assert.equal(raised.length, 0);
        assert.equal(counters.get('secalert:login-failed:203.0.113.5'), 4);
        // The fifth (an unknown username) reaches the default threshold of 5 in 10 minutes.
        await noteFailedSignIn('::ffff:203.0.113.5', null, deps);
        assert.equal(raised.length, 1);
        const alert = raised[0];
        assert.equal(alert.rule, 'failed_sign_ins');
        assert.equal(alert.subjectKey, '203.0.113.5');
        assert.equal(alert.eventCount, 5);
        assert.equal(alert.title, '5 failed sign-ins from 203.0.113.5 in 10 minutes');
        // Only real accounts are named; what an attacker typed is never stored.
        assert.deepEqual(alert.details, { ip: '203.0.113.5', windowMinutes: 10, threshold: 5, usernames: [] });
        // The window started when the counter did (600 s window, 480 s left).
        assert.deepEqual(alert.windowStart, new Date(NOW.getTime() - 120_000));
        await noteFailedSignIn('203.0.113.5', 'asha', deps);
        assert.deepEqual(raised[1].details.usernames, ['asha']);
    });

    it('does nothing when the rule is off, the IP is unknown or Redis is down (the sweep covers it)', async () => {
        const off = defaultAlertRules();
        off.failedSignIns.enabled = false;
        const a = setup({ rules: off });
        for (let i = 0; i < 6; i++) await noteFailedSignIn('10.0.0.1', null, a.deps);
        assert.equal(a.counters.size, 0);
        const b = setup();
        await noteFailedSignIn(undefined, null, b.deps);
        assert.equal(b.counters.size, 0);
        const c = setup({ redisDown: true });
        for (let i = 0; i < 6; i++) await noteFailedSignIn('10.0.0.1', 'asha', c.deps);
        assert.equal(c.raised.length, 0);
    });
});

describe('export signals', () => {
    it('audits every list export and raises a large export at the threshold', async () => {
        const { deps, raised, audits } = setup();
        await noteListExport({ username: 'ravi', module: 'leads', rows: 999, total: 999, truncated: false, selection: 'view' }, deps);
        assert.deepEqual(audits, [
            { entityType: 'ListExport', entityId: 'leads', action: 'EXPORT', changedBy: 'ravi', changes: { module: 'leads', rows: 999, total: 999, truncated: false, selection: 'view' } },
        ]);
        assert.equal(raised.length, 0);
        // The route passes the permission module key (`partnerCompanies`); the Audit Log files it under `partner-companies`.
        await noteListExport({ username: 'ravi', module: 'partnerCompanies', rows: 10000, total: 12500, truncated: true, selection: 'view' }, deps);
        assert.deepEqual(
            [audits[1].entityId, (audits[1].changes as { module: string }).module],
            ['partner-companies', 'partner-companies'],
        );
        assert.equal(raised.length, 1);
        assert.equal(raised[0].rule, 'large_export');
        assert.equal(raised[0].subjectKey, 'ravi:partner-companies');
        assert.equal(raised[0].title, 'Partner Companies export of 10,000 rows by ravi');
        assert.equal(raised[0].actor, 'ravi');
        assert.deepEqual(raised[0].details, {
            username: 'ravi',
            module: 'partner-companies',
            moduleLabel: 'Partner Companies',
            rows: 10000,
            total: 12500,
            truncated: true,
            threshold: 1000,
            source: 'list',
        });
    });

    it('list permission module keys map to their Audit Log module keys', () => {
        assert.equal(auditModuleKey('partnerCompanies'), 'partner-companies');
        for (const key of ['leads', 'contacts', 'opportunities', 'quotations', 'organizations', 'tickets', 'contracts', 'products', 'referrals', 'documents', 'activities']) {
            assert.equal(auditModuleKey(key), key);
        }
    });

    it('a failing audit write still checks the export; the rule switched off raises nothing', async () => {
        const a = setup({ failAudit: true });
        await noteListExport({ username: 'ravi', module: 'leads', rows: 5000, total: 5000, truncated: false, selection: 'ids' }, a.deps);
        assert.equal(a.raised.length, 1);
        const off = defaultAlertRules();
        off.largeExport.enabled = false;
        const b = setup({ rules: off });
        await noteListExport({ username: 'ravi', module: 'leads', rows: 5000, total: 5000, truncated: false, selection: 'ids' }, b.deps);
        assert.equal(b.raised.length, 0);
        assert.equal(b.audits.length, 1, 'still audited');
    });

    it('a large Audit Log export alerts too', async () => {
        const { deps, raised } = setup();
        await noteAuditLogExport({ username: 'mona', exportId: 'x1', rows: 120000, truncated: false }, deps);
        assert.equal(raised[0].title, 'Audit Log export of 1,20,000 rows by mona');
        assert.equal(raised[0].subjectKey, 'mona:audit-log');
        assert.equal(raised[0].details.source, 'audit-log');
    });
});

describe('admin access granted', () => {
    const areas = (...list: string[]) => ({ fullAdmin: false, areas: list }) as AdminAreaGrant;
    const change = (username: string, before: AdminAreaGrant, after: AdminAreaGrant, role = 'Sales Admin') => ({ username, name: username.toUpperCase(), role, before, after });

    it('a role change gaining areas alerts; one that keeps or loses areas does not', async () => {
        const { deps, raised } = setup();
        await noteAdminGrants('boss', [change('ravi', NO_ADMIN_AREAS, areas('users', 'data'))], { via: 'user_role' }, deps);
        assert.equal(raised.length, 1);
        assert.equal(raised[0].rule, 'admin_granted');
        assert.equal(raised[0].eventId, 'event-1');
        assert.equal(raised[0].actor, 'boss');
        assert.equal(raised[0].title, 'Admin access granted: RAVI is now Sales Admin (Users and security, Data)');
        assert.deepEqual(raised[0].details.users, [{ username: 'ravi', name: 'RAVI', role: 'Sales Admin', areas: ['Users and security', 'Data'] }]);

        await noteAdminGrants('boss', [change('ravi', areas('users', 'data'), areas('data'))], { via: 'user_role' }, deps);
        await noteAdminGrants('boss', [change('ravi', areas('data'), areas('data'))], { via: 'user_role' }, deps);
        await noteAdminGrants('boss', [change('ravi', FULL_ADMIN_AREAS, areas('data'))], { via: 'user_role' }, deps);
        assert.equal(raised.length, 1);
    });

    it('a role edit giving areas to its people is one alert listing them (at most 20 named)', async () => {
        const { deps, raised } = setup();
        const people = Array.from({ length: 25 }, (_, i) => change(`user${i}`, areas('data'), FULL_ADMIN_AREAS, 'Ops'));
        await noteAdminGrants('boss', people, { via: 'role_updated', roleEdited: 'Ops' }, deps);
        assert.equal(raised.length, 1);
        assert.equal(raised[0].title, 'Admin access granted: Ops now holds Full admin (25 people)');
        assert.equal((raised[0].details.users as unknown[]).length, 20);
        assert.equal(raised[0].details.userCount, 25);
        assert.equal(raised[0].eventCount, 25);
    });

    it('the rule switched off raises nothing; only the people who gained are listed', async () => {
        const off = defaultAlertRules();
        off.adminGranted.enabled = false;
        const a = setup({ rules: off });
        await noteAdminGrants('boss', [change('ravi', NO_ADMIN_AREAS, FULL_ADMIN_AREAS)], { via: 'user_created' }, a.deps);
        assert.equal(a.raised.length, 0);
        assert.deepEqual(
            grantedUsers([change('a', NO_ADMIN_AREAS, areas('data')), change('b', areas('data'), areas('data'))]).map((u) => u.username),
            ['a'],
        );
    });
});
