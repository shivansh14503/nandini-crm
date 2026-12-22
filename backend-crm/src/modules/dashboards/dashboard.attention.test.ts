import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { namedRows, slaAtRiskWhere } from './dashboard.attention.js';
import type { OwnedRow } from './dashboard.myDay.js';
import { renewalWindows } from './dashboard.renewals.js';

/** Needs attention (Jira CRM-672) and Contract renewals (CRM-674): the pure parts. */

const row = (key: string, owner: string, subtitle = 'OPP-1'): OwnedRow => ({ key, module: 'opportunities', recordId: key, title: key, subtitle, at: null, day: '2026-12-01', tone: 'warning', tag: null, owner });

describe('whose a row is', () => {
    it("names the owner on other people's rows only, and never sends the username", () => {
        const rows = namedRows([row('mine', 'Asha'), row('ravi', 'RAVI '), row('gone', 'left.user'), row('bare', 'ravi', '')], 'asha', new Map([['ravi', 'Ravi Kumar']]));
        assert.deepEqual(
            rows.map((r) => r.subtitle),
            ['OPP-1', 'OPP-1 · Ravi Kumar', 'OPP-1 · left.user', 'Ravi Kumar'],
        );
        assert.ok(rows.every((r) => !('owner' in r)));
    });
});

describe('tickets near their SLA limit', () => {
    it('looks at running clocks only: not paused, not answered, not resolved', () => {
        const now = new Date('2026-12-22T06:00:00.000Z');
        const where = slaAtRiskWhere(now);
        assert.equal(where.pausedAt, null);
        const [response, resolve] = where.OR ?? [];
        assert.deepEqual([response.respondedAt, resolve.resolvedAt], [null, null]);
        // A target too short for a warning point still counts once it is past due.
        assert.deepEqual(response.OR, [{ responseWarnAt: { lte: now } }, { responseDueAt: { lte: now } }]);
    });
});

describe('renewal windows', () => {
    it('cover today to 90 days ahead, no day twice and none left out', () => {
        assert.deepEqual(renewalWindows('2026-12-22'), [
            { from: '2026-12-22', to: '2027-01-21' },
            { from: '2027-01-22', to: '2027-02-20' },
            { from: '2027-02-21', to: '2027-03-22' },
        ]);
    });
});
