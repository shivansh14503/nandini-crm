import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FULL_ADMIN_AREAS, NO_ADMIN_AREAS } from '../roles/adminAreas.js';
import {
    eventDedupeKey,
    adminGrantedTitle,
    alertDedupeKey,
    alertDetailLines,
    alertSeverity,
    exportSubjectKey,
    failedSignInsTitle,
    gainedAdminAreas,
    gainedAreaLabels,
    gainsAny,
    largeExportTitle,
    massDeletesTitle,
    TITLE_MAX,
    windowText,
} from './rules.js';

describe('security alert dedupe keys', () => {
    const at = (iso: string) => new Date(iso);

    it('one key per rule, subject and cooldown bucket', () => {
        const a = alertDedupeKey('failed_sign_ins', '203.0.113.5', at('2026-12-04T10:05:00Z'), 60);
        const b = alertDedupeKey('failed_sign_ins', '203.0.113.5', at('2026-12-04T10:55:00Z'), 60);
        const c = alertDedupeKey('failed_sign_ins', '203.0.113.5', at('2026-12-04T11:00:00Z'), 60);
        assert.equal(a, b, 'same hour bucket');
        assert.notEqual(a, c, 'next bucket');
        assert.match(a, /^failed_sign_ins:203\.0\.113\.5:\d+$/);
        assert.equal(a.split(':').at(-1), String(Math.floor(at('2026-12-04T10:05:00Z').getTime() / 3_600_000)));
    });

    it('subjects compare case-insensitively and rules never share a key', () => {
        const now = at('2026-12-04T10:00:00Z');
        assert.equal(alertDedupeKey('mass_deletes', ' Asha ', now, 60), alertDedupeKey('mass_deletes', 'asha', now, 60));
        assert.notEqual(alertDedupeKey('mass_deletes', 'asha', now, 60), alertDedupeKey('large_export', 'asha', now, 60));
    });

    it('a shorter cooldown makes smaller buckets', () => {
        assert.notEqual(alertDedupeKey('mass_deletes', 'asha', at('2026-12-04T10:00:00Z'), 5), alertDedupeKey('mass_deletes', 'asha', at('2026-12-04T10:06:00Z'), 5));
    });

    it('admin access granted alerts once per grant (its own event id, no bucket); keys fit the column', () => {
        assert.equal(eventDedupeKey('admin_granted', 'e1'), 'admin_granted:e1');
        assert.notEqual(eventDedupeKey('admin_granted', 'e1'), eventDedupeKey('admin_granted', 'e2'));
        assert.equal(eventDedupeKey('virus_found', 'e1'), 'virus_found:e1');
        assert.ok(alertDedupeKey('large_export', 'x'.repeat(500), new Date(), 60).length <= 300);
        assert.equal(exportSubjectKey(' Ravi ', 'leads'), 'ravi:leads');
    });

    it('admin access granted is CRITICAL, the counted rules WARNING', () => {
        assert.equal(alertSeverity('admin_granted'), 'CRITICAL');
        for (const rule of ['failed_sign_ins', 'mass_deletes', 'large_export'] as const) assert.equal(alertSeverity(rule), 'WARNING');
    });
});

describe('security alert titles', () => {
    it('names the count, the subject and the window', () => {
        assert.equal(failedSignInsTitle(6, '203.0.113.5', 10), '6 failed sign-ins from 203.0.113.5 in 10 minutes');
        assert.equal(failedSignInsTitle(1, '::1', 1), '1 failed sign-in from ::1 in 1 minute');
        assert.equal(massDeletesTitle(72, 'asha', 10), '72 records deleted by asha in 10 minutes');
        assert.equal(massDeletesTitle(150000, 'asha', 120), '1,50,000 records deleted by asha in 2 hours');
        assert.equal(largeExportTitle('Leads', 4812, 'ravi'), 'Leads export of 4,812 rows by ravi');
        assert.equal(windowText(60), '1 hour');
        assert.equal(windowText(90), '90 minutes');
    });

    it('admin access granted: one person, a role edit, several people', () => {
        const ravi = { username: 'ravi', name: 'Ravi Kumar', role: 'Sales Admin', areas: ['Users and security', 'Data'] };
        assert.equal(adminGrantedTitle([ravi]), 'Admin access granted: Ravi Kumar is now Sales Admin (Users and security, Data)');
        assert.equal(adminGrantedTitle([ravi], { roleEdited: 'Sales Admin', userCount: 4 }), 'Admin access granted: Sales Admin now holds Users and security, Data (4 people)');
        assert.equal(adminGrantedTitle([ravi, { ...ravi, username: 'uma', name: 'Uma' }]), 'Admin access granted: 2 people are now Sales Admin (Users and security, Data)');
        assert.equal(adminGrantedTitle([ravi, { ...ravi, username: 'uma', name: 'Uma', role: 'Admin', areas: ['Full admin'] }]), 'Admin access granted to 2 people');
        assert.ok(adminGrantedTitle([{ ...ravi, name: 'N'.repeat(400) }]).length <= TITLE_MAX);
    });

    it('describes an alert in plain lines for the email', () => {
        assert.deepEqual(alertDetailLines('failed_sign_ins', { ip: '203.0.113.5', windowMinutes: 10, usernames: ['asha'] }, 6), [
            'IP address: 203.0.113.5',
            'Failed sign-ins: 6 in 10 minutes',
            'Accounts tried: asha',
        ]);
        assert.deepEqual(alertDetailLines('mass_deletes', { username: 'asha', windowMinutes: 10, modules: [{ module: 'leads', label: 'Leads', count: 60 }] }, 60), [
            'Deleted by: asha',
            'Records deleted: 60 in 10 minutes',
            'By module: Leads 60',
        ]);
        assert.deepEqual(alertDetailLines('large_export', { username: 'ravi', moduleLabel: 'Leads', rows: 10000, truncated: true }, 10000), [
            'Exported by: ravi',
            'From: Leads',
            'Rows: 10,000 (cut at the export limit)',
        ]);
        assert.deepEqual(alertDetailLines('admin_granted', { actor: 'admin', users: [{ username: 'ravi', name: 'Ravi Kumar', role: 'Sales Admin', areas: ['Data'] }], userCount: 3 }, 3), [
            'Changed by: admin',
            'Ravi Kumar (ravi): Sales Admin, Data',
            'and 2 more',
        ]);
    });
});

describe('admin areas gained', () => {
    const grant = (areas: string[]) => ({ fullAdmin: false, areas }) as never;

    it('a new area or full admin is a gain; the same, fewer or none is not', () => {
        assert.deepEqual(gainedAdminAreas(NO_ADMIN_AREAS, grant(['users', 'data'])), ['users', 'data']);
        assert.deepEqual(gainedAdminAreas(grant(['data']), grant(['users', 'data'])), ['users']);
        assert.equal(gainedAdminAreas(grant(['data']), FULL_ADMIN_AREAS), 'full');
        assert.deepEqual(gainedAdminAreas(grant(['users', 'data']), grant(['data'])), []);
        assert.deepEqual(gainedAdminAreas(grant(['data']), grant(['data'])), []);
        assert.deepEqual(gainedAdminAreas(FULL_ADMIN_AREAS, grant(['data'])), []);
        assert.deepEqual(gainedAdminAreas(NO_ADMIN_AREAS, NO_ADMIN_AREAS), []);
        assert.equal(gainsAny([]), false);
        assert.equal(gainsAny('full'), true);
        assert.deepEqual(gainedAreaLabels('full'), ['Full admin']);
        assert.deepEqual(gainedAreaLabels(['users', 'monitoring']), ['Users and security', 'Monitoring']);
    });
});
