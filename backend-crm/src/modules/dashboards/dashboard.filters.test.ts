import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { addDays, daysBetween, zonedStartOfDay } from '../../utils/zonedTime.js';
import type { ConditionGroup } from '../conditions/core/conditions.js';
import type { ReportDefinition } from '../reports/report.definition.js';
import { standardReports } from '../reports/report.standard.js';
import {
    assignedToAny,
    autoPeriodField,
    DEFAULT_PERIOD_PRESETS,
    ownerRule,
    ownersOf,
    PERIOD_PRESETS,
    periodFieldOf,
    periodRule,
    periodSchema,
    resolvePeriod,
    splitOwners,
    usesFinancialYear,
    withoutDaysOf,
    type Period,
} from './dashboard.filters.js';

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
        for (const day of [range.from, range.to, previous!.from, previous!.to]) assert.ok(!Number.isNaN(zonedStartOfDay(day, 'Asia/Kolkata').getTime()), day);
    });
});

/** A dashlet's own time can lie behind or ahead of today too (dashlets, 2026-12-23). */
describe('the periods around today', () => {
    const days = (preset: Period['preset'], today = TODAY, fy = 4) => {
        const { range, previous } = period(preset, today, fy)!;
        return [range.from, range.to, previous && [previous.from, previous.to]];
    };

    it('are whole weeks, months and quarters, the finished ones compared with the one before', () => {
        assert.deepEqual(days('yesterday'), ['2026-12-16', '2026-12-16', ['2026-12-15', '2026-12-15']]);
        assert.deepEqual(days('last_week'), ['2026-12-07', '2026-12-13', ['2026-11-30', '2026-12-06']]);
        assert.deepEqual(days('tomorrow'), ['2026-12-18', '2026-12-18', null]);
        assert.deepEqual(days('next_week'), ['2026-12-21', '2026-12-27', null]);
        assert.deepEqual(days('next_month'), ['2027-01-01', '2027-01-31', null]);
        assert.deepEqual(days('next_quarter'), ['2027-01-01', '2027-03-31', null]);
    });

    it('count the next days from today on, as the Filter dialog does', () => {
        assert.deepEqual(days('next_7_days'), [TODAY, '2026-12-23', null]);
        assert.deepEqual(days('next_30_days'), [TODAY, '2027-01-15', null]);
        assert.deepEqual(days('next_90_days'), [TODAY, '2027-03-16', null]);
    });

    it('turn over with the week: Monday begins one, Sunday ends it', () => {
        assert.deepEqual(days('yesterday', '2026-12-14'), ['2026-12-13', '2026-12-13', ['2026-12-12', '2026-12-12']]);
        for (const today of ['2026-12-14', '2026-12-20']) {
            assert.deepEqual(days('last_week', today).slice(0, 2), ['2026-12-07', '2026-12-13'], today);
            assert.deepEqual(days('next_week', today).slice(0, 2), ['2026-12-21', '2026-12-27'], today);
        }
        assert.deepEqual(days('next_week', '2026-12-21').slice(0, 2), ['2026-12-28', '2027-01-03']);
    });

    it('turn over with the month, however long the next one is', () => {
        assert.deepEqual(days('tomorrow', '2026-12-31')[0], '2027-01-01');
        assert.deepEqual(days('next_month', '2027-01-31').slice(0, 2), ['2027-02-01', '2027-02-28']);
        assert.deepEqual(days('next_month', '2028-01-31').slice(0, 2), ['2028-02-01', '2028-02-29']);
        assert.deepEqual(days('last_month', '2027-03-31'), ['2027-02-01', '2027-02-28', ['2027-01-01', '2027-01-31']]);
        assert.deepEqual(days('yesterday', '2027-03-01')[0], '2027-02-28');
    });

    it('turn over with the quarter and the financial year', () => {
        // The last day of the year that began in April, and the first of the next.
        assert.deepEqual(days('this_year', '2027-03-31'), ['2026-04-01', '2027-03-31', ['2025-04-01', '2026-03-31']]);
        assert.deepEqual(days('next_quarter', '2027-03-31'), ['2027-04-01', '2027-06-30', null]);
        assert.deepEqual(days('this_year', '2027-04-01'), ['2027-04-01', '2028-03-31', ['2026-04-01', '2026-04-01']]);
        assert.deepEqual(days('last_quarter', '2027-04-01').slice(0, 2), ['2027-01-01', '2027-03-31']);
        // A company whose year begins in February has a quarter from November to January.
        assert.deepEqual(days('next_quarter', TODAY, 2).slice(0, 2), ['2027-02-01', '2027-04-30']);
        assert.deepEqual(days('next_quarter', '2027-01-31', 2).slice(0, 2), ['2027-02-01', '2027-04-30']);
        for (const preset of ['last_quarter', 'this_quarter', 'next_quarter', 'this_year'] as const) assert.equal(usesFinancialYear(preset), true, preset);
        for (const preset of ['last_month', 'next_month', 'next_week', 'next_90_days'] as const) assert.equal(usesFinancialYear(preset), false, preset);
    });

    it('fit together on every day of two years, wherever the financial year begins', () => {
        const chains = [['yesterday', 'today', 'tomorrow'], ['last_week', 'this_week', 'next_week'], ['last_month', 'this_month', 'next_month'], ['last_quarter', 'this_quarter', 'next_quarter']] as const;
        const ahead = new Set<string>(['tomorrow', 'next_week', 'next_month', 'next_quarter', 'next_7_days', 'next_30_days', 'next_90_days']);
        for (let today = '2026-12-25'; today < '2029-01-05'; today = addDays(today, 1)) {
            const fy = 1 + (Number(today.slice(8, 10)) % 12);
            for (const [before, now, after] of chains) {
                const [a, b, c] = [before, now, after].map((preset) => period(preset, today, fy)!.range);
                assert.equal(addDays(a.to, 1), b.from, `${before} and ${now} on ${today}`);
                assert.equal(addDays(b.to, 1), c.from, `${now} and ${after} on ${today}`);
                assert.ok(b.from <= today && today <= b.to, `${now} holds ${today}`);
            }
            for (const preset of PERIOD_PRESETS) {
                if (preset === 'all' || preset === 'custom') continue;
                const { range, previous } = period(preset, today, fy)!;
                assert.ok(range.from <= range.to, `${preset} on ${today}`);
                // What is ahead is held against nothing; anything else against days that end before it, and while it runs, no more of them than it has had.
                assert.equal(previous === null, ahead.has(preset), `${preset} on ${today}`);
                if (!previous) continue;
                assert.ok(previous.from <= previous.to && previous.to < range.from, `${preset} on ${today}`);
                if (range.to > today) assert.ok(daysBetween(previous.from, previous.to) <= daysBetween(range.from, today), `${preset} on ${today}`);
            }
        }
    });

    it('compare dates of the viewer’s own with as many before them, unless they are still to come', () => {
        const custom = (from: string, to: string) => resolvePeriod({ preset: 'custom', from, to }, TODAY, 4)!.previous;
        assert.equal(custom('2026-12-18', '2026-12-31'), null);
        // One that goes on after today: as many of the days before as have passed.
        assert.deepEqual(custom(TODAY, '2026-12-18'), { from: '2026-12-15', to: '2026-12-15' });
        assert.deepEqual(custom('2026-12-11', '2026-12-31'), { from: '2026-11-20', to: '2026-11-26' });
        assert.deepEqual(custom('2026-12-11', TODAY), { from: '2026-12-04', to: '2026-12-10' });
        assert.deepEqual(custom('2026-12-16', '2026-12-16'), { from: '2026-12-15', to: '2026-12-15' });
    });

    it('are a dashlet’s: a whole page opens on none that lies ahead', () => {
        for (const preset of PERIOD_PRESETS) assert.equal(periodSchema.safeParse({ preset }).success, preset !== 'custom', preset);
        for (const preset of DEFAULT_PERIOD_PRESETS) assert.notEqual(period(preset)!.previous, null, preset);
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

    it('is there for a period somebody picked for this very report, also where the page’s leaves its dates alone', () => {
        const fields = ['createdAt', 'updatedAt', 'closeDate', 'startAt', 'endDate'].map((key) => ({ key, label: key }));
        const own = (definition: ReportDefinition, named: string | null = null) => periodFieldOf(definition, fields, named, true)?.key;
        // Follow-ups against today go by their start, contracts of the next 90 days by their end.
        assert.equal(own(standard('follow-ups-due')), 'startAt');
        assert.equal(own(standard('contract-renewals')), 'endDate');
        assert.equal(own(standard('activities-by-person')), 'startAt');
        assert.equal(own(standard('contract-renewals'), 'closeDate'), 'closeDate');
        const nested = { match: 'all' as const, conditions: [{ field: 'stage', op: 'in' as const, values: ['Won'] }, { match: 'any' as const, conditions: [{ field: 'closeDate', op: 'this_month' as const }] }] };
        assert.equal(own(summary({ conditions: nested })), 'closeDate');
        assert.equal(own(summary({ conditions: { match: 'all', conditions: [{ field: 'ageDays', op: 'gte', value: '30' }] } })), 'createdAt');
        // Where the page's period has a date, a period of its own goes by the same one: the figure doesn't move.
        for (const id of ['pipeline-by-stage', 'tickets-by-status', 'lost-reasons', 'quotation-win-rate']) assert.equal(own(standard(id)), periodFieldOf(standard(id), fields, null)?.key, id);
        assert.equal(periodFieldOf(standard('follow-ups-due'), [], null, true), null);
    });

    it('takes the place of the days the report keeps for the same date, and leaves every other test', () => {
        const won = { field: 'stage', op: 'in' as const, values: ['Won'] };
        const soon = { field: 'closeDate', op: 'within_next_days' as const, value: '90' };
        const all = (...conditions: ConditionGroup['conditions']): ConditionGroup => ({ match: 'all', conditions });
        const without = (conditions: ConditionGroup, date = 'closeDate') => withoutDaysOf(summary({ conditions }), date).conditions;
        assert.deepEqual(without(all(won, soon)), all(won));
        assert.deepEqual(without(all(won, all(soon, won))), all(won, all(won)));
        assert.deepEqual(without(all({ match: 'any', conditions: [soon] })), all({ match: 'any', conditions: [] }));
        // One of several ways to count says something else than a time does; so does a date that has to be there.
        const either = all({ match: 'any', conditions: [soon, won] }, { field: 'closeDate', op: 'not_empty' });
        assert.deepEqual(without(either), either);
        assert.deepEqual(without(all({ field: 'ageDays', op: 'gte', value: '30' }), 'createdAt'), all());
        assert.deepEqual(without(all({ field: 'ageDays', op: 'gte', value: '30' })), all({ field: 'ageDays', op: 'gte', value: '30' }));
        // The very same definition when there is nothing to leave out.
        const plain = summary({ conditions: all(won) });
        assert.equal(withoutDaysOf(plain, 'closeDate'), plain);
        assert.equal(withoutDaysOf(summary(), 'closeDate').conditions ?? null, null);
    });
});
