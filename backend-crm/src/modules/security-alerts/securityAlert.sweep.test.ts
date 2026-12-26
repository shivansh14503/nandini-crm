import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Prisma } from '../../generated/prisma/client.js';
import { defaultAlertRules, type AlertRules } from './alertRules.setting.js';
import type { RaiseAlertInput } from './securityAlert.service.js';
import { failedSignInSamplesSql, failedSignInsSql, massDeletesSql, sweepOnce, type SweepDeps } from './securityAlert.sweep.js';

const NOW = new Date('2026-12-04T10:05:00.000Z');

/** A queryRaw double answering by what the SQL asks for. */
function setup(opts: { rules?: AlertRules; claim?: boolean; failQuery?: boolean } = {}) {
    const queries: Prisma.Sql[] = [];
    const raised: RaiseAlertInput[] = [];
    const deps: SweepDeps = {
        queryRaw: async <T>(query: Prisma.Sql): Promise<T[]> => {
            if (opts.failQuery) throw new Error('db down');
            queries.push(query);
            const sql = query.sql;
            if (sql.includes('GROUP BY a.[ipAddress]')) return [{ subject: '203.0.113.5', count: 6, first: NOW, last: NOW }] as T[];
            if (sql.includes('GROUP BY a.[changedBy]')) return [{ subject: 'asha', count: BigInt(72), first: NOW, last: NOW }] as T[];
            if (sql.includes('GROUP BY a.[module]')) return [{ module: 'leads', count: 60 }, { module: 'contacts', count: 12 }] as T[];
            if (sql.includes('a.[id], a.[changedBy]')) return [{ id: BigInt(9), changedBy: 'asha' }, { id: BigInt(8), changedBy: 'ravi' }, { id: BigInt(7), changedBy: 'asha' }] as T[];
            if (sql.includes('TOP')) return [{ id: BigInt(42) }] as T[];
            return [];
        },
        loadRules: async () => opts.rules ?? defaultAlertRules(),
        raise: async (input) => {
            raised.push(input);
            return 1;
        },
        claim: async () => opts.claim ?? true,
        now: () => NOW,
    };
    return { deps, queries, raised };
}

describe('security alert sweep', () => {
    it('counts attack sign-in failures per IP and CRM deletes per person over a sliding window, parameterised', () => {
        const start = new Date(NOW.getTime() - 10 * 60_000);
        const failed = failedSignInsSql(start, NOW, 5);
        assert.match(failed.sql, /a\.\[action\] = \? AND a\.\[createdAt\] >= \? AND a\.\[createdAt\] < \?/);
        assert.match(failed.sql, /JSON_VALUE\(a\.\[changesJson\], '\$\.reason'\)/);
        assert.match(failed.sql, /GROUP BY a\.\[ipAddress\]\s+HAVING COUNT\(\*\) >= \?/);
        assert.deepEqual(failed.values, ['LOGIN_FAILED', start, NOW, 'Wrong password', 'Account locked', 5]);
        const deletes = massDeletesSql(start, NOW, 50);
        assert.match(deletes.sql, /a\.\[action\] = \? AND a\.\[category\] = \?/);
        assert.deepEqual(deletes.values, ['DELETE', 'DATA', start, NOW, 'Activity', 'ActivitySeries', 'DELETE', 'UPDATE', 50]);
    });

    it('leaves out the occurrences a recurring series delete or edit removed in the same request (the series entry counts)', () => {
        const start = new Date(NOW.getTime() - 10 * 60_000);
        const sql = massDeletesSql(start, NOW, 50).sql.replace(/\s+/g, ' ');
        assert.match(
            sql,
            /AND NOT \(a\.\[entityType\] = \? AND a\.\[requestId\] IS NOT NULL AND EXISTS \( SELECT 1 FROM \[dbo\]\.\[AuditLog\] s WHERE s\.\[requestId\] = a\.\[requestId\] AND s\.\[entityType\] = \? AND s\.\[action\] IN \(\?, \?\)\)\)/,
        );
    });

    it('the failed sign-in samples use the same attack reasons as the count, as bound parameters', () => {
        const start = new Date(NOW.getTime() - 10 * 60_000);
        const samples = failedSignInSamplesSql('203.0.113.5', start, NOW);
        assert.match(samples.sql, /JSON_VALUE\(a\.\[changesJson\], '\$\.reason'\)\s*END\) IN \(\?,\?\)/);
        assert.deepEqual(samples.values, [20, 'LOGIN_FAILED', '203.0.113.5', start, NOW, 'Wrong password', 'Account locked']);
        assert.ok(!samples.sql.includes('Wrong password'), 'never inlined');
    });

    it('raises one alert per subject over the threshold, with its counts, window and samples', async () => {
        const { deps, raised } = setup();
        assert.equal(await sweepOnce(deps), 2);
        const [signIns, deletes] = raised;
        assert.equal(signIns.rule, 'failed_sign_ins');
        assert.equal(signIns.subjectKey, '203.0.113.5');
        assert.equal(signIns.title, '6 failed sign-ins from 203.0.113.5 in 10 minutes');
        assert.deepEqual(signIns.details, { ip: '203.0.113.5', windowMinutes: 10, threshold: 5, usernames: ['asha', 'ravi'], sampleAuditIds: ['9', '8', '7'] });
        assert.deepEqual([signIns.windowStart, signIns.windowEnd], [new Date(NOW.getTime() - 10 * 60_000), NOW]);
        assert.equal(deletes.rule, 'mass_deletes');
        assert.equal(deletes.eventCount, 72);
        assert.equal(deletes.actor, 'asha');
        assert.equal(deletes.title, '72 records deleted by asha in 10 minutes');
        assert.deepEqual(deletes.details.modules, [
            { module: 'leads', label: 'Leads', count: 60 },
            { module: 'contacts', label: 'Contacts', count: 12 },
        ]);
        assert.deepEqual(deletes.details.sampleAuditIds, ['42']);
    });

    it('raises one alert a person and day for far more records opened than usual (CRM-712)', async () => {
        const { deps, raised } = setup();
        const opened = (username: string, count: number, pastCount: number, pastDays: number) => ({ userId: 7, username, count, pastCount, pastDays, first: NOW, last: NOW });
        await sweepOnce({
            ...deps,
            queryRaw: async <T>(query: Prisma.Sql): Promise<T[]> => {
                if (query.sql.includes('GROUP BY o.[module]')) return [{ module: 'organizations', count: 240 }] as T[];
                if (query.sql.includes('[RecordOpen]')) return [opened('asha', 240, 480, 10), opened('telecaller', 240, 1000, 10), opened('newcomer', 120, 0, 0)] as T[];
                return [];
            },
        });
        assert.deepEqual(raised.map((r) => r.title), ['240 records opened by asha in a day, usually 48']);
        assert.deepEqual(raised[0].onceSince, new Date('2026-12-03T18:30:00.000Z'), 'since midnight in India');
        assert.deepEqual(raised[0].details, {
            username: 'asha',
            threshold: 100,
            timesUsual: 3,
            usual: 48,
            day: '2026-12-04',
            modules: [{ module: 'organizations', label: 'Organizations', count: 240 }],
        });
    });

    it('the per-module breakdown and samples of deletes count the same entries as the total; sign-in samples filter by reason', async () => {
        const { deps, queries } = setup();
        await sweepOnce(deps);
        const flat = (q: Prisma.Sql) => q.sql.replace(/\s+/g, ' ');
        const signInSamples = queries.find((q) => q.sql.includes('a.[id], a.[changedBy]'));
        assert.ok(signInSamples && /JSON_VALUE/.test(signInSamples.sql), 'reason predicate in the sample query');
        assert.ok(signInSamples.values.includes('Wrong password') && signInSamples.values.includes('Account locked'));
        const deleteDetails = queries.filter((q) => q.sql.includes('GROUP BY a.[module]') || (q.sql.includes('TOP') && !q.sql.includes('a.[id], a.[changedBy]')));
        assert.equal(deleteDetails.length, 2);
        for (const q of deleteDetails) assert.match(flat(q), /a\.\[changedBy\] = \? AND a\.\[action\] = \? .* AND NOT \(a\.\[entityType\] = \?/);
    });

    it('uses each rule’s own threshold and window; rules switched off are not counted', async () => {
        const rules = defaultAlertRules();
        rules.failedSignIns.enabled = false;
        rules.deletes = { enabled: true, threshold: 80, windowMinutes: 30 };
        const { deps, queries, raised } = setup({ rules });
        await sweepOnce(deps);
        assert.ok(queries.every((q) => !q.sql.includes('LOGIN_FAILED') && !q.values.includes('LOGIN_FAILED')));
        assert.deepEqual(queries[0].values, ['DELETE', 'DATA', new Date(NOW.getTime() - 30 * 60_000), NOW, 'Activity', 'ActivitySeries', 'DELETE', 'UPDATE', 80]);
        assert.equal(raised.length, 1);
        assert.equal(raised[0].title, '72 records deleted by asha in 30 minutes');
    });

    it('skips while another process holds the sweep lock, and never throws', async () => {
        const locked = setup({ claim: false });
        assert.equal(await sweepOnce(locked.deps), 0);
        assert.equal(locked.queries.length, 0);
        const broken = setup({ failQuery: true });
        assert.equal(await sweepOnce(broken.deps), 0);
    });
});
