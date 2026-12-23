import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultBusinessHours, type BusinessHoursSettings } from '../../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../../business-hours/businessTime.js';
import type { PersonGoal } from './screen.goals.js';
import type { SetAsked } from './screen.sets.js';
import type { GoalKey, PersonDto, TeamRowDto } from './screen.types.js';
import { countUp, lastWorkdays, TEAM_SETS, teamFigures, ticketLoad, type OwnerMonth, type TeamFacts } from './team.screen.js';

/** The Team screen from what was counted: whose record counts where, who is listed, in which order, and with which problems. */

/** A Tuesday. The two working days before it are Saturday the 19th and Monday the 21st. */
const TODAY = '2026-12-22';
const WORKDAYS = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-21', '2026-12-22'];

const person = (username: string, more: Partial<PersonDto> = {}): PersonDto => ({ username, name: username, photoUrl: null, away: false, ...more });
/** `count` records of `owner` in December, worth `amount` together. */
const records = (owner: string, count: number, amount = 0, more: Partial<OwnerMonth> = {}): OwnerMonth => ({ owner, part: 'now', month: '2026-12', count, amount, ...more });
const goal = (username: string, key: GoalKey, target: number, month = '2026-12'): PersonGoal => ({ username, key, month, target });
const doneOn = (...days: string[]) => new Map(days.map((day) => [day, 1]));
const everyone = () => true;
const only =
    (...usernames: string[]) =>
    (username: string) =>
        usernames.includes(username);

const facts = (more: Partial<TeamFacts> = {}): TeamFacts => ({
    day: TODAY,
    compared: true,
    people: [person('asha')],
    picked: false,
    sees: { opportunities: everyone, leads: everyone, activities: everyone, tickets: everyone },
    figures: { won: countUp([]), leads: countUp([]), activities: countUp([]) },
    goals: [],
    activityGoals: new Set(),
    workdays: WORKDAYS,
    done: new Map(),
    overdue: { total: 0, byOwner: new Map() },
    openDeals: new Map(),
    tickets: new Map(),
    ...more,
});
const figures = (more: Partial<Record<GoalKey, OwnerMonth[]>>): TeamFacts['figures'] => ({ won: countUp(more.won ?? []), leads: countUp(more.leads ?? []), activities: countUp(more.activities ?? []) });
const names = (rows: readonly TeamRowDto[]) => rows.map((row) => row.person.username);
const flagsOf = (more: Partial<TeamFacts>) => teamFigures(facts({ picked: true, ...more })).people[0].flags;

describe('counting for a team', () => {
    it('counts a shared record for each of its people, and once for everyone', () => {
        const figure = countUp([records('asha', 2, 100.1), records('Asha, ravi', 1, 50.2), records('ravi', 4, 10, { part: 'before', month: '2026-11' })]);
        assert.deepEqual(figure.all, { now: { count: 3, amount: 150.3 }, before: { count: 4, amount: 10 } });
        assert.deepEqual(figure.people.get('asha'), { now: { count: 3, amount: 150.3 }, before: { count: 0, amount: 0 } });
        assert.deepEqual(figure.people.get('ravi'), { now: { count: 1, amount: 50.2 }, before: { count: 4, amount: 10 } });
        // A goal is held against the period's own months, not against the days before.
        assert.deepEqual([...figure.months.keys()], ['asha 2026-12', 'ravi 2026-12']);
    });

    it('counts a record nobody has for everyone only', () => {
        const figure = countUp([records('', 3, 7), records(' , ', 1)]);
        assert.deepEqual(figure.all.now, { count: 4, amount: 7 });
        assert.equal(figure.people.size, 0);
    });

    it('reads a due date as the wall clock it is', () => {
        const ticket = (assignedTo: string, dueDate: string) => ({ id: dueDate, ticketNumber: 'T', ticketSubject: null, organizationName: 'Acme', dueDate: new Date(dueDate), sla: null, assignedTo });
        // 12:30 in India: due at 12:00 is late, though 12:00 UTC is still ahead.
        const load = ticketLoad([ticket('asha', '2026-12-22T12:00:00Z'), ticket('asha, Ravi', '2026-12-22T13:00:00Z'), ticket('', '2026-12-01T10:00:00Z')], new Date('2026-12-22T07:00:00Z'), 'Asia/Kolkata');
        assert.deepEqual([...load], [
            ['asha', { open: 2, late: 1 }],
            ['ravi', { open: 1, late: 0 }],
        ]);
    });
});

describe('the last working days', () => {
    const calendar = (holidays: string[] = [], hours: BusinessHoursSettings = defaultBusinessHours()): BusinessCalendar => ({ hours, timeZone: 'Asia/Kolkata', holidays: new Set(holidays) });

    it('leaves out Sundays and holidays, and ends with today', () => {
        assert.deepEqual(lastWorkdays(calendar(), TODAY), WORKDAYS);
        assert.deepEqual(lastWorkdays(calendar(['2026-12-18']), TODAY), ['2026-12-14', ...WORKDAYS.filter((day) => day !== '2026-12-18')]);
    });

    it('ends before a day off', () => {
        // The 20th is a Sunday.
        assert.deepEqual(lastWorkdays(calendar(), '2026-12-20').at(-1), '2026-12-19');
        assert.equal(lastWorkdays(calendar(), '2026-12-20').length, 7);
    });

    it('is empty when the company is never open', () => {
        assert.deepEqual(lastWorkdays(calendar([], { week: { '1': [], '2': [], '3': [], '4': [], '5': [], '6': [], '7': [] }, holidaysClosed: true }), TODAY), []);
    });
});

describe('the rows of a team', () => {
    it('puts one person’s figures side by side', () => {
        const team = teamFigures(
            facts({
                people: [person('Asha')],
                figures: figures({ won: [records('asha', 2, 300_000), records('asha', 1, 50_000, { part: 'before', month: '2026-11' })], leads: [records('asha', 4)], activities: [records('asha', 9)] }),
                goals: [goal('asha', 'won', 400_000)],
                done: new Map([['asha', new Map([['2026-12-15', 2], ['2026-12-20', 5], ['2026-12-21', 1]])]]),
                overdue: { total: 3, byOwner: new Map([['asha', 3]]) },
                openDeals: new Map([['asha', 6]]),
                tickets: new Map([['asha', { open: 2, late: 1 }]]),
            }),
        );
        assert.deepEqual(team.people, [
            {
                person: person('Asha'),
                won: { value: 300_000, previous: 50_000, target: 400_000, expected: Math.round((400_000 * 22 * 100) / 31) / 100, deals: 2 },
                leads: { value: 4, previous: 0, target: null, expected: null },
                activities: { value: 9, previous: 0, target: null, expected: null },
                // What was done on Sunday the 20th is in the figure, not in the working days.
                days: [2, 0, 0, 0, 0, 1, 0],
                overdue: 3,
                openDeals: 6,
                tickets: { open: 2, late: 1 },
                flags: [],
            },
        ]);
    });

    it('totals everything the viewer sees, whoever is listed', () => {
        const team = teamFigures(
            facts({
                people: [person('asha'), person('ravi')],
                // Shared by both, somebody who left, and nobody's.
                figures: figures({ won: [records('asha,ravi', 1, 100), records('gone', 2, 40), records('', 1, 5)], leads: [records('', 3), records('gone', 2, 0, { part: 'before', month: '2026-11' })] }),
                overdue: { total: 7, byOwner: new Map([['gone', 7]]) },
            }),
        );
        assert.deepEqual(team.won, { value: 145, previous: 0 });
        assert.deepEqual(team.leads, { value: 3, previous: 2 });
        assert.deepEqual(team.activities, { value: 0, previous: 0 });
        assert.equal(team.overdue, 7);
        assert.deepEqual(names(team.people), ['asha', 'ravi']);
        assert.deepEqual(
            team.people.map((row) => row.won?.value),
            [100, 100],
        );
    });

    it('puts the most won first, then deals, leads, activities and the name', () => {
        const people = [person('b2', { name: 'Sam' }), person('b1', { name: 'Sam' }), person('a1', { name: 'Xena' }), person('a2', { name: 'Vera' }), ...['amit', 'uma', 'will', 'yash', 'zoe'].map((username) => person(username))];
        const { people: rows } = teamFigures(
            facts({
                people,
                figures: figures({
                    won: [records('amit', 9, 10), records('zoe', 4, 500), records('yash', 3, 500)],
                    leads: ['a1', 'a2', 'will'].map((username) => records(username, 5)),
                    activities: [records('will', 2), records('uma', 90), records('b1', 1), records('b2', 1)],
                }),
            }),
        );
        assert.deepEqual(names(rows), ['zoe', 'yash', 'amit', 'will', 'a2', 'a1', 'uma', 'b1', 'b2']);
    });

    it('compares with nothing over every date', () => {
        const team = teamFigures(facts({ compared: false, figures: figures({ won: [records('asha', 1, 100)], leads: [records('asha', 2)] }) }));
        assert.deepEqual(team.won, { value: 100, previous: null });
        assert.deepEqual(team.people[0].leads, { value: 2, previous: null, target: null, expected: null });
    });
});

describe('who is listed', () => {
    const people = [person('asha'), person('ravi')];

    it('lists nobody without anything to show', () => {
        assert.deepEqual(teamFigures(facts({ people })).people, []);
        // What the period before had alone doesn't list a person.
        assert.deepEqual(teamFigures(facts({ people, figures: figures({ leads: [records('ravi', 5, 0, { part: 'before', month: '2026-11' })] }) })).people, []);
    });

    it('lists whoever has anything on their plate, or a goal', () => {
        const listed = (more: Partial<TeamFacts>) => names(teamFigures(facts({ people, ...more })).people);
        assert.deepEqual(listed({ figures: figures({ won: [records('ravi', 1, 0)] }) }), ['ravi'], 'a deal without a value');
        assert.deepEqual(listed({ figures: figures({ leads: [records('ravi', 1)] }) }), ['ravi']);
        assert.deepEqual(listed({ figures: figures({ activities: [records('ravi', 1)] }) }), ['ravi']);
        assert.deepEqual(listed({ openDeals: new Map([['ravi', 1]]) }), ['ravi']);
        assert.deepEqual(listed({ tickets: new Map([['ravi', { open: 1, late: 0 }]]) }), ['ravi']);
        assert.deepEqual(listed({ overdue: { total: 1, byOwner: new Map([['ravi', 1]]) } }), ['ravi']);
        assert.deepEqual(listed({ done: new Map([['ravi', doneOn(TODAY)]]) }), ['ravi']);
        assert.deepEqual(listed({ goals: [goal('ravi', 'won', 1000)] }), ['ravi']);
    });

    it('lists every picked person', () => {
        assert.deepEqual(names(teamFigures(facts({ people, picked: true })).people), ['asha', 'ravi']);
    });

    it('doesn’t list a person only for being silent, unless they are picked', () => {
        // Done three weeks ago: lately enough to be silent now, too long ago for the working days shown.
        const silent = { people, done: new Map([['ravi', doneOn('2026-12-02')]]) };
        assert.deepEqual(teamFigures(facts(silent)).people, []);
        assert.deepEqual(
            teamFigures(facts({ ...silent, picked: true })).people.map((row) => row.flags),
            [[], ['silent']],
        );
    });
});

describe('what a viewer doesn’t see', () => {
    it('shows no figure of somebody whose work the viewer sees only a part of', () => {
        const team = teamFigures(
            facts({
                people: [person('asha'), person('ravi')],
                sees: { opportunities: only('asha'), leads: everyone, activities: only('asha'), tickets: only('asha') },
                figures: figures({ won: [records('ravi', 1, 900)], leads: [records('ravi', 2)], activities: [records('ravi', 3)] }),
                done: new Map([['ravi', doneOn('2026-12-15')]]),
                overdue: { total: 8, byOwner: new Map([['ravi', 8]]) },
                openDeals: new Map([['ravi', 4]]),
                tickets: new Map([['ravi', { open: 1, late: 1 }]]),
                goals: [goal('ravi', 'won', 5000)],
                activityGoals: new Set(['ravi']),
            }),
        );
        // Eight overdue items, nothing done lately and a goal out of reach: none of it can be told from here.
        assert.deepEqual(team.people, [
            { person: person('ravi'), won: null, leads: { value: 2, previous: 0, target: null, expected: null }, activities: null, days: null, overdue: null, openDeals: null, tickets: null, flags: [] },
        ]);
        assert.deepEqual([team.won?.value, team.activities?.value, team.overdue], [900, 3, 8], 'the totals stay what the viewer sees');
    });

    it('needs all three modules to tell what is overdue', () => {
        const [row] = teamFigures(facts({ picked: true, sees: { opportunities: everyone, leads: () => false, activities: everyone, tickets: everyone }, overdue: { total: 9, byOwner: new Map([['asha', 9]]) } })).people;
        assert.equal(row.overdue, null);
        assert.deepEqual(row.flags, []);
    });

    it('leaves out a person nothing is known of, even a picked one', () => {
        const nobody = () => false;
        assert.deepEqual(teamFigures(facts({ picked: true, sees: { opportunities: nobody, leads: nobody, activities: nobody, tickets: nobody } })).people, []);
    });

    it('has no total for a module the role doesn’t list', () => {
        const team = teamFigures(facts({ figures: { won: null, leads: countUp([records('asha', 1)]), activities: null }, overdue: null }));
        assert.deepEqual([team.won, team.leads, team.activities, team.overdue], [null, { value: 1, previous: 0 }, null, null]);
    });
});

describe('problems', () => {
    it('is behind when any goal is more than a tenth under pace', () => {
        const goals = [goal('asha', 'won', 310_000), goal('asha', 'leads', 31)];
        // An even pace is at 22 of 31 today.
        const counted = (won: number, leads: number) => figures({ won: [records('asha', 1, won)], leads: [records('asha', leads)] });
        assert.deepEqual(flagsOf({ goals, figures: counted(190_000, 19) }), []);
        assert.deepEqual(flagsOf({ goals, figures: counted(190_000, 18) }), ['behind']);
        assert.deepEqual(flagsOf({ goals, figures: counted(188_000, 31) }), ['behind']);
    });

    it('holds a goal against the months it stands for', () => {
        // A quarter with a goal in December only: October’s wins don’t help it.
        const won = [records('asha', 5, 900_000, { month: '2026-10' }), records('asha', 1, 10_000)];
        const team = teamFigures(facts({ figures: figures({ won }), goals: [goal('asha', 'won', 310_000)] }));
        assert.equal(team.people[0].won?.value, 910_000);
        assert.deepEqual(team.people[0].flags, ['behind']);
        assert.deepEqual(team.goals, { won: { target: 310_000, actual: 10_000, expected: 220_000, people: 1 } });
    });

    it('counts the people with a goal and those behind on one, each once', () => {
        const team = teamFigures(
            facts({
                people: [person('asha'), person('ravi'), person('uma')],
                figures: figures({ won: [records('asha', 1, 400), records('uma', 9, 9000)], leads: [records('ravi', 1)] }),
                goals: [goal('asha', 'won', 310), goal('ravi', 'won', 310), goal('ravi', 'leads', 31)],
            }),
        );
        assert.deepEqual([team.withGoal, team.behind], [2, 1]);
        // Uma has no goal, so what she won doesn’t count towards the team’s.
        assert.deepEqual(team.goals, { won: { target: 620, actual: 400, expected: 440, people: 2 }, leads: { target: 31, actual: 1, expected: 22, people: 1 } });
    });

    it('flags five overdue items, not four', () => {
        const overdue = (count: number) => ({ total: count, byOwner: new Map([['asha', count]]) });
        assert.deepEqual(flagsOf({ overdue: overdue(4) }), []);
        assert.deepEqual(flagsOf({ overdue: overdue(5) }), ['overdue']);
    });

    it('is silent after two working days with nothing done', () => {
        const openDeals = new Map([['asha', 1]]);
        const done = (...days: string[]) => new Map([['asha', doneOn(...days)]]);
        assert.deepEqual(flagsOf({ openDeals }), ['silent']);
        assert.deepEqual(flagsOf({ openDeals, done: done('2026-12-21') }), []);
        assert.deepEqual(flagsOf({ openDeals, done: done('2026-12-19') }), []);
        // Neither the Sunday between them, the day before them nor today itself is one of the two.
        assert.deepEqual(flagsOf({ openDeals, done: done('2026-12-18', '2026-12-20', TODAY) }), ['silent']);
    });

    it('calls only people silent whose work it is', () => {
        const done = (day: string) => new Map([['asha', doneOn(day)]]);
        assert.deepEqual(flagsOf({}), []);
        assert.deepEqual(flagsOf({ activityGoals: new Set(['asha']) }), ['silent']);
        assert.deepEqual(flagsOf({ tickets: new Map([['asha', { open: 3, late: 0 }]]) }), [], 'tickets alone don’t ask for activities');
        // The last 30 days start on 23 November.
        assert.deepEqual(flagsOf({ done: done('2026-11-23') }), ['silent']);
        assert.deepEqual(flagsOf({ done: done('2026-11-22') }), []);
    });

    it('never calls someone silent who is away, or before there were two working days', () => {
        const openDeals = new Map([['asha', 1]]);
        assert.deepEqual(flagsOf({ openDeals, people: [person('asha', { away: true })] }), []);
        assert.deepEqual(flagsOf({ openDeals, workdays: ['2026-12-21', TODAY] }), []);
    });

    it('names every problem, in one order', () => {
        assert.deepEqual(flagsOf({ goals: [goal('asha', 'activities', 31)], activityGoals: new Set(['asha']), overdue: { total: 6, byOwner: new Map([['asha', 6]]) } }), ['behind', 'overdue', 'silent']);
    });
});

describe('the activities behind a number', () => {
    it('can be narrowed to a person, and to nothing else', async () => {
        const asked = { where: [{ field: 'owner', value: 'asha' }, { field: 'stage', value: 'PO' }] } as unknown as SetAsked;
        await assert.rejects(TEAM_SETS['activities-done'].list(asked), { statusCode: 400, message: 'These records can’t be narrowed by stage.' });
    });
});
