import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { AuthUser } from '../../../types/user.types.js';
import { REPORT_QUERIES } from '../../reports/report.queries.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { askedBy, clockAt, countedOf, daysOfOwn, lookedUp, mostRows, narrowedSql, recordsAsksSchema, screenCacheKey, screenSchema, seenSql, seesWorkOf, unnarrowed, type Asked } from './screen.context.js';

/** What every screen starts from: whose records, which of them, whose figures a viewer is shown, and what an answer is kept under. */

const user: AuthUser = { id: 1, username: 'neha', role: 'Support' };
/** Neha leads a helpdesk team Imran is in; Lata leads another. */
const teams: Parameters<typeof setSnapshotForTests>[4] = [
    ['neha', { member: [], lead: [1] }],
    ['imran', { member: [1], lead: [] }],
    ['lata', { member: [2], lead: [2] }],
];
const seenBy = (view: string) => {
    setSnapshotForTests([{ name: 'Support', adminPanel: false, permissions: { tickets: { view }, leads: { view } } }], [[1, 'Support']], [['neha', ['neha', 'asha']]], [], teams);
    return (module: 'tickets' | 'leads') => ['neha', 'asha', ' Imran ', 'lata'].filter(seesWorkOf(user, module));
};

describe('whose work a viewer sees in full', () => {
    afterEach(() => setSnapshotForTests(null));

    it('is everyone’s with View All, and their group’s with View Group', () => {
        assert.deepEqual(seenBy('all')('leads'), ['neha', 'asha', ' Imran ', 'lata']);
        assert.deepEqual(seenBy('group')('leads'), ['neha', 'asha']);
    });

    it('takes in the members of a helpdesk team they lead, for tickets only', () => {
        const seen = seenBy('own');
        assert.deepEqual(seen('tickets'), ['neha', ' Imran ']);
        assert.deepEqual(seen('leads'), ['neha']);
    });
});

/** Tuesday 22 December 2026, noon in India. */
const NOW = new Date('2026-12-22T06:30:00Z');
const TODAY = { from: '2026-12-22', to: '2026-12-22' };
const website = { match: 'all' as const, conditions: [{ field: 'leadSource', op: 'in' as const, values: ['Website'] }] };
const asked = (extra: Partial<Asked> = {}): Asked => ({ user, clock: clockAt(NOW), owners: null, records: {}, fresh: false, ...extra });
const narrowed = (kept: string[] | null): Asked['records'] => ({ leads: { tests: { conditions: website, narrow: [] }, within: null, kept, columns: [] } });

describe('the records a screen counts', () => {
    afterEach(() => setSnapshotForTests(null));

    const sqlFor = (view: string, extra: Partial<Asked> = {}) => {
        seenBy(view);
        const { sql, values } = seenSql(asked(extra), 'leads', 'l');
        return { sql: sql.replace(/\s+/g, ' '), values };
    };

    it('are those the viewer lists', () => {
        const [own, group, all, none] = ['own', 'group', 'all', 'none'].map((view) => sqlFor(view));
        assert.match(own.sql, /^\(\[l\]\.\[assignedTo\] IN \(\?\) OR \[l\]\.\[createdBy\] IN \(\?\)\) AND /);
        assert.deepEqual(own.values, ['neha', 'neha']);
        assert.deepEqual(group.values, ['neha', 'asha', 'neha', 'asha']);
        assert.deepEqual([all.sql, all.values], ['1 = 1 AND 1 = 1', []]);
        assert.match(none.sql, /^1 = 0 AND /);
    });

    it('of the people the page is narrowed to', () => {
        const { sql, values } = sqlFor('own', { owners: ['ravi', 'asha, ravi'] });
        assert.match(sql, / AND \[l\]\.\[assignedTo\] COLLATE DATABASE_DEFAULT IN \(SELECT .+ FROM OPENJSON\(\?\)/);
        assert.deepEqual(values, ['neha', 'neha', '["ravi","asha, ravi"]']);
    });

    it('and that meet what a dashlet asks of the module', () => {
        const { sql, values } = sqlFor('own', { owners: ['ravi'], records: narrowed(['l1', 'l2']) });
        assert.match(sql, / AND \[l\]\.\[id\] COLLATE DATABASE_DEFAULT IN \(SELECT .+ FROM OPENJSON\(\?\)/);
        assert.deepEqual(values, ['neha', 'neha', '["ravi"]', '["l1","l2"]']);
        // Nothing meets it: no record, not every one.
        assert.deepEqual(sqlFor('all', { records: narrowed([]) }).values, ['[]']);
        // Another module is taken as it is.
        assert.equal(narrowedSql(asked({ records: narrowed(['l1']) }), 'opportunities', 'o').sql, '1 = 1');
    });

    it('are never counted before it is known which those are', () => {
        assert.throws(() => sqlFor('all', { records: narrowed(null) }), /leads/);
    });

    it('are all the viewer lists, for whether there is any at all', () => {
        const everything = unnarrowed(asked({ owners: ['ravi'], records: narrowed(null) }));
        assert.deepEqual([everything.owners, everything.records, everything.user], [null, {}, user]);
    });
});

describe('what was asked of the records', () => {
    afterEach(() => {
        mock.restoreAll();
        setSnapshotForTests(null);
    });

    const asks = (body: unknown) => recordsAsksSchema.parse(body);
    const ask = async (body: unknown, modules: ('leads' | 'tickets')[] = ['leads', 'tickets']) => (await askedBy(user, { kind: 'everyone' }, NOW, { records: asks(body), modules })).records;

    it('is its conditions, and the days of a date', async () => {
        assert.deepEqual(await ask({ leads: { conditions: website, within: { field: 'createdAt', period: { preset: 'tomorrow' } }, columns: ['mobile'] } }), {
            leads: {
                tests: { conditions: website, narrow: [{ field: 'createdAt', op: 'between', value: '2026-12-23', value2: '2026-12-23' }] },
                within: { field: 'createdAt', from: '2026-12-23', to: '2026-12-23' },
                kept: null,
                columns: ['mobile'],
            },
        });
    });

    it('is nothing for a module the screen doesn’t count, an empty group, and every date', async () => {
        assert.deepEqual(await ask({ leads: { conditions: website }, tickets: { conditions: website } }, ['tickets']), { tickets: { tests: { conditions: website, narrow: [] }, within: null, kept: null, columns: [] } });
        assert.deepEqual(await ask({ leads: { conditions: { match: 'all', conditions: [] }, within: { field: 'createdAt', period: { preset: 'all' } } }, tickets: {} }), {});
        assert.deepEqual(await ask({}), {});
        // Fields alone narrow nothing.
        assert.deepEqual(await ask({ leads: { columns: ['mobile'] } }), { leads: { tests: null, within: null, kept: null, columns: ['mobile'] } });
    });

    it('is looked up by the module itself, once', async () => {
        const calls: unknown[] = [];
        mock.method(REPORT_QUERIES.leads, 'conditionIds', async (scope: unknown, viewer: unknown) => (calls.push([scope, viewer]), ['L1', 'l2']));
        const question = asked({ records: { ...narrowed(null), tickets: { tests: null, within: null, kept: null, columns: ['dueDate'] } } });
        const answer = await lookedUp(question);
        assert.deepEqual(answer.records, { ...narrowed(['L1', 'l2']), tickets: { tests: null, within: null, kept: null, columns: ['dueDate'] } });
        assert.deepEqual(calls, [[{ conditions: website, narrow: [] }, user]]);

        // Records that were found otherwise are held against the same ids, or asked about when they weren't looked up.
        const counts = await countedOf(answer, 'leads', ['l1', 'l3']);
        assert.deepEqual([counts('l1'), counts('L2'), counts('l3'), calls.length], [true, true, false, 1]);
        await countedOf(question, 'leads', ['l1', 'l3']);
        assert.deepEqual(calls[1], [{ conditions: website, narrow: [], ids: ['l1', 'l3'] }, user]);
        assert.equal((await countedOf(question, 'leads', []))('l1'), false);
        assert.equal((await countedOf(question, 'tickets', ['t1']))('t1'), true);
        assert.equal(calls.length, 2);
    });

    it('takes the modules of reports, eight more fields and fifty conditions', () => {
        const refused = (body: unknown) => !recordsAsksSchema.safeParse(body).success;
        const many = (count: number) => ({ match: 'any', conditions: Array.from({ length: count }, () => website.conditions[0]) });
        assert.ok(refused({ documents: {} }));
        assert.ok(refused({ leads: { columns: Array.from({ length: 9 }, (_, i) => `c${i}`) } }));
        assert.ok(!refused({ leads: { columns: Array.from({ length: 8 }, (_, i) => `c${i}`), conditions: many(50) } }));
        assert.ok(refused({ leads: { conditions: { match: 'all', conditions: [many(30), many(21)] } } }));
        assert.ok(refused({ leads: { within: { field: 'createdAt' } } }));
        assert.deepEqual(asks(undefined), {});
    });
});

describe('the days a dashlet asks for', () => {
    const leads = { tests: null, within: { field: 'createdAt', from: '2026-12-01', to: '2026-12-31' }, kept: null, columns: [] };

    it('are those of a list that is about that very date', () => {
        assert.deepEqual(daysOfOwn({ records: { leads } }, 'leads', 'createdAt'), { from: '2026-12-01', to: '2026-12-31' });
        assert.equal(daysOfOwn({ records: { leads } }, 'leads', 'nextFollowupDate'), null);
        assert.equal(daysOfOwn({ records: { leads } }, 'contracts', 'createdAt'), null);
    });
});

describe('the rows an answer holds', () => {
    it('are the usual ones, or as many as a dashlet lists', () => {
        assert.deepEqual([undefined, null, 5, 8, 20].map((rows) => mostRows(8, rows)), [8, 8, 8, 8, 20]);
        const refused = (rows: unknown) => !screenSchema.safeParse({ rows }).success;
        assert.deepEqual([0, 1, 50, 51, 2.5].map(refused), [true, false, false, true, true]);
    });
});

describe('the key an answer is kept under', () => {
    const key = (extra: Partial<Asked> = {}, rest: unknown = TODAY, screen: 'sales' | 'support' = 'sales') => screenCacheKey(screen, asked(extra), rest);
    const usual = key();

    it('is under the dashboard keys every record write drops, and the same for the same question', () => {
        assert.ok(usual.startsWith('cache:dashboard:screen:sales:neha:Support:'));
        assert.equal(key({ clock: clockAt(new Date('2026-12-22T09:00:00Z')) }), usual);
        // Refresh reads the same answer again, it isn't another one. Nor is it another once the ids are looked up.
        assert.equal(key({ fresh: true }), usual);
        assert.equal(key({ records: narrowed(['l1']) }), key({ records: narrowed(null) }));
    });

    it('is another one for everything that makes another answer', () => {
        const days = { ...narrowed(null).leads!, tests: { conditions: website, narrow: [{ field: 'createdAt', op: 'between' as const, value: '2026-12-01', value2: '2026-12-31' }] } };
        const others = {
            screen: key({}, TODAY, 'support'),
            viewer: key({ user: { ...user, username: 'asha' } }),
            role: key({ user: { ...user, role: 'Sales' } }),
            day: key({ clock: clockAt(new Date('2026-12-23T06:30:00Z')) }),
            people: key({ owners: ['neha'] }),
            'other people': key({ owners: ['asha'] }),
            days: key({}, { from: '2026-12-01', to: '2026-12-22' }),
            conditions: key({ records: narrowed(null) }),
            'the same on another module': key({ records: { tickets: narrowed(null).leads } }),
            'the days of a date': key({ records: { leads: days } }),
            fields: key({ records: { leads: { tests: null, within: null, kept: null, columns: ['mobile'] } } }),
            'other fields': key({ records: { leads: { tests: null, within: null, kept: null, columns: ['email'] } } }),
        };
        assert.equal(new Set([usual, ...Object.values(others)]).size, Object.keys(others).length + 1);
    });
});
