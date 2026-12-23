import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { zonedStartOfDay } from '../../utils/zonedTime.js';
import type { ReportDefinition } from '../reports/report.definition.js';
import { standardReports } from '../reports/report.standard.js';
import { assignedToAny, autoPeriodField, ownerRule, ownersOf, periodFieldOf, periodRule, periodSchema, resolvePeriod, splitOwners, usesFinancialYear, type Period } from './dashboard.filters.js';

/** The Dashboard page's people and period (Jira CRM-595): the days a period covers, who a choice means, what a widget goes by. */

/** Thursday 17 December 2026; the financial year starts in April. */
const TODAY = '2026-12-17';
const period = (preset: Period['preset'], today = TODAY, fy = 4) => resolvePeriod({ preset }, today, fy);

describe('dashboard period', () => {
    it('shows every date for "all time"', () => {
        assert.equal(period('all'), null);
    });

    it('covers a whole calendar period and compares a running one with as many days of the one before', () => {
        assert.deepEqual(period('this_month'), { range: { from: '2026-12-01', to: '2026-12-31' }, previous: { from: '2026-11-01', to: '2026-11-17' } });
        assert.deepEqual(period('this_week'), { range: { from: '2026-12-14', to: '2026-12-20' }, previous: { from: '2026-12-07', to: '2026-12-10' } });
        assert.deepEqual(period('this_quarter'), { range: { from: '2026-10-01', to: '2026-12-31' }, previous: { from: '2026-07-01', to: '2026-09-16' } });
        assert.deepEqual(period('this_year'), { range: { from: '2026-04-01', to: '2027-03-31' }, previous: { from: '2025-04-01', to: '2025-12-17' } });
    });

    it('compares a finished period with the whole one before', () => {
        assert.deepEqual(period('last_month'), { range: { from: '2026-11-01', to: '2026-11-30' }, previous: { from: '2026-10-01', to: '2026-10-31' } });
        assert.deepEqual(period('last_quarter'), { range: { from: '2026-07-01', to: '2026-09-30' }, previous: { from: '2026-04-01', to: '2026-06-30' } });
        // On its last day a period is whole.
        assert.deepEqual(period('this_month', '2026-12-31')?.previous, { from: '2026-11-01', to: '2026-11-30' });
        assert.deepEqual(period('this_week', '2026-12-20')?.previous, { from: '2026-12-07', to: '2026-12-13' });
    });

    it('never compares with more of a shorter month than it has', () => {
        assert.deepEqual(period('this_month', '2026-03-30')?.previous, { from: '2026-02-01', to: '2026-02-28' });
    });

    it('follows the financial year for quarters and the year', () => {
        assert.deepEqual(period('this_quarter', '2026-05-10', 4)?.range, { from: '2026-04-01', to: '2026-06-30' });
        assert.deepEqual(period('this_quarter', '2026-05-10', 1)?.range, { from: '2026-04-01', to: '2026-06-30' });
        assert.deepEqual(period('this_quarter', '2026-05-10', 2)?.range, { from: '2026-05-01', to: '2026-07-31' });
        assert.deepEqual(period('this_year', '2026-02-10', 4)?.range, { from: '2025-04-01', to: '2026-03-31' });
        assert.deepEqual(period('this_year', '2026-02-10', 1)?.range, { from: '2026-01-01', to: '2026-12-31' });
        assert.deepEqual(period('last_quarter', '2026-05-10', 4)?.range, { from: '2026-01-01', to: '2026-03-31' });
        assert.equal(usesFinancialYear('this_quarter'), true);
        assert.equal(usesFinancialYear('this_month'), false);
    });

    it('compares a run of days with as many days just before it', () => {
        assert.deepEqual(period('today'), { range: { from: TODAY, to: TODAY }, previous: { from: '2026-12-16', to: '2026-12-16' } });
        assert.deepEqual(period('last_7_days'), { range: { from: '2026-12-11', to: TODAY }, previous: { from: '2026-12-04', to: '2026-12-10' } });
        assert.deepEqual(period('last_30_days'), { range: { from: '2026-11-18', to: TODAY }, previous: { from: '2026-10-19', to: '2026-11-17' } });
        assert.deepEqual(period('last_90_days')?.range, { from: '2026-09-19', to: TODAY });
        assert.deepEqual(resolvePeriod({ preset: 'custom', from: '2026-12-10', to: '2026-12-01' }, TODAY, 4), {
            range: { from: '2026-12-01', to: '2026-12-10' },
            previous: { from: '2026-11-21', to: '2026-11-30' },
        });
    });

    it('needs both dates of a custom period, and real ones', () => {
        assert.equal(periodSchema.safeParse({ preset: 'custom', from: '2026-12-01', to: '2026-12-10' }).success, true);
        assert.equal(periodSchema.safeParse({ preset: 'custom', from: '2026-12-01' }).success, false);
        assert.equal(periodSchema.safeParse({ preset: 'custom', from: '2026-13-01', to: '2026-12-10' }).success, false);
        assert.equal(periodSchema.safeParse({ preset: 'this_month' }).success, true);
        assert.equal(periodSchema.safeParse({ preset: 'next_year' }).success, false);
        assert.equal(periodSchema.safeParse({ preset: 'custom', from: '2026-02-30', to: '2026-12-10' }).success, false);
    });

    it('takes no day so far out that the period before it can’t be counted', () => {
        const custom = (from: string, to: string) => periodSchema.safeParse({ preset: 'custom', from, to });
        for (const [from, to] of [['0202-01-01', '2026-12-23'], ['1899-12-31', '2026-12-23'], ['2026-01-01', '3000-01-01'], ['9999-12-31', '9999-12-31']]) assert.equal(custom(from, to).success, false, `${from} to ${to}`);
        // The longest one there is.
        const longest = custom('1900-01-01', '2999-12-31');
        assert.equal(longest.success, true);
        const { range, previous } = resolvePeriod(longest.data!, TODAY, 4)!;
        for (const day of [range.from, range.to, previous.from, previous.to]) assert.ok(!Number.isNaN(zonedStartOfDay(day, 'Asia/Kolkata').getTime()), day);
    });
});

describe('dashboard people', () => {
    const reports = ['ravi', 'Meena'];

    it('narrows to nobody for everyone, to the viewer, or to the viewer and everyone below them', () => {
        assert.equal(ownersOf({ kind: 'everyone' }, 'asha', reports, false), null);
        assert.deepEqual(ownersOf({ kind: 'me' }, 'asha', reports, false), ['asha']);
        assert.deepEqual(ownersOf({ kind: 'team' }, 'asha', reports, false), ['asha', 'ravi', 'Meena']);
        assert.deepEqual(ownersOf({ kind: 'team' }, 'asha', [], false), ['asha']);
    });

    it('lets a manager pick their reports, and an admin anyone', () => {
        assert.deepEqual(ownersOf({ kind: 'user', username: 'MEENA' }, 'asha', reports, false), ['MEENA']);
        assert.deepEqual(ownersOf({ kind: 'user', username: 'Asha' }, 'asha', [], false), ['asha']);
        assert.deepEqual(ownersOf({ kind: 'user', username: 'kiran' }, 'asha', reports, true), ['kiran']);
        assert.throws(
            () => ownersOf({ kind: 'user', username: 'kiran' }, 'asha', reports, false),
            (err: unknown) => err instanceof HttpError && err.statusCode === 403,
        );
    });

    it('writes its tests as the report conditions do', () => {
        assert.deepEqual(ownerRule(['asha', 'ravi']), { field: 'assignedTo', op: 'in', values: ['asha', 'ravi'] });
        assert.deepEqual(periodRule('closeDate', { from: '2026-12-01', to: '2026-12-31' }), { field: 'closeDate', op: 'between', value: '2026-12-01', value2: '2026-12-31' });
    });
});

describe('people who share a record', () => {
    it('are each named in its Assigned To', () => {
        assert.deepEqual(splitOwners('asha.rao'), ['asha.rao']);
        assert.deepEqual(splitOwners(' Asha.Rao, vikram.shah ,asha.rao,'), ['asha.rao', 'vikram.shah']);
        assert.deepEqual([splitOwners(''), splitOwners(null)], [[], []]);
    });

    it('each have it among their records', () => {
        const shared = ['Asha.Rao, vikram.shah', 'vikram.shah,farhan', 'asha.raoson, farhan'];
        assert.deepEqual(assignedToAny(['asha.rao'], shared), ['asha.rao', 'Asha.Rao, vikram.shah']);
        assert.deepEqual(assignedToAny(['asha.rao', 'Vikram.Shah'], shared), ['asha.rao', 'Vikram.Shah', 'Asha.Rao, vikram.shah', 'vikram.shah,farhan']);
        assert.deepEqual(assignedToAny(['meera'], shared), ['meera']);
    });
});

describe('the date a widget goes by', () => {
    const DATES = new Set(['createdAt', 'updatedAt', 'closeDate', 'startAt', 'endDate']);
    const summary = (extra: Partial<Extract<ReportDefinition, { kind: 'summary' }>> = {}): ReportDefinition => ({
        kind: 'summary',
        groups: [{ fieldKey: 'salesStage' }],
        measures: [],
        conditions: null,
        childTotals: [],
        view: 'both',
        chart: 'bar',
        ...extra,
    });
    const standard = (id: string) => standardReports(TODAY).find((r) => r.id === id)!.definition;

    it('is the created date unless the report groups by a date', () => {
        assert.equal(autoPeriodField(summary(), DATES), 'createdAt');
        assert.equal(autoPeriodField(summary({ groups: [{ fieldKey: 'salesStage' }, { fieldKey: 'closeDate', bucket: 'month' }] }), DATES), 'closeDate');
        assert.equal(autoPeriodField(standard('pipeline-by-stage'), DATES), 'createdAt');
        assert.equal(autoPeriodField(standard('tickets-by-status'), DATES), 'createdAt');
        // A condition that tests no date doesn't keep the period away.
        assert.equal(autoPeriodField(standard('lost-reasons'), DATES), 'createdAt');
    });

    it('leaves a report that keeps its own dates alone', () => {
        assert.equal(autoPeriodField(standard('contract-renewals'), DATES), null);
        assert.equal(autoPeriodField(standard('activities-by-person'), DATES), null);
        assert.equal(autoPeriodField(standard('follow-ups-due'), DATES), null);
        const nested = { match: 'all' as const, conditions: [{ match: 'any' as const, conditions: [{ field: 'stage', op: 'in' as const, values: ['Won'] }, { field: 'x', op: 'this_month' as const }] }] };
        assert.equal(autoPeriodField(summary({ conditions: nested }), DATES), null);
        assert.equal(autoPeriodField(summary({ conditions: { match: 'all', conditions: [{ field: 'ageDays', op: 'gte', value: '30' }] } }), DATES), null);
    });

    it('goes by the field its dashboard names while the module has it', () => {
        const fields = [
            { key: 'createdAt', label: 'Created On' },
            { key: 'closeDate', label: 'Close Date' },
            { key: 'endDate', label: 'End Date' },
        ];
        assert.deepEqual(periodFieldOf(summary(), fields, 'closeDate'), fields[1]);
        assert.deepEqual(periodFieldOf(summary(), fields, null), fields[0]);
        assert.deepEqual(periodFieldOf(summary(), fields, 'removedField'), fields[0]);
        // Named on a report that keeps its own dates: the dashboard's word wins.
        assert.deepEqual(periodFieldOf(standard('contract-renewals'), fields, 'closeDate'), fields[1]);
        assert.equal(periodFieldOf(standard('contract-renewals'), fields, null), null);
        assert.equal(periodFieldOf(summary(), [], null), null);
    });
});
