import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { whoElse } from './employee360.customers.js';
import { byHelp, employeeTable, goodAtOf, reachedOf } from './employee360.list.js';
import type { Employee } from './employee360.people.js';
import { goalsOf } from './employee360.service.js';
import type { EmployeeRow, Goal } from './employee360.types.js';

const row = (name: string, over: Partial<EmployeeRow> = {}): EmployeeRow => ({
    person: { username: name.toLowerCase(), name, photoUrl: null, job: 'Sales Executive' },
    load: { level: 'normal', open: 10, others: 10, team: { by: 'department', name: 'Sales' } },
    late: 0,
    reasons: [],
    help: false,
    room: false,
    customers: null,
    goals: null,
    onTime: null,
    onLeave: false,
    away: null,
    goodAt: null,
    ...over,
});
const goal = (over: Partial<Goal>): Goal => ({ key: 'won', label: 'Won', money: true, goal: 100, actual: 0, ...over });
const open = (count: number) => ({ ...row('x').load, open: count });

describe('the list of employees', () => {
    it('starts with who needs help, the most late first, then goes by how much there is to do', () => {
        const rows = [row('Busy', { load: open(20) }), row('Late', { help: true, late: 3 }), row('Later', { help: true, late: 5, load: open(2) }), row('Asha'), row('Anil')];
        assert.deepEqual(rows.sort(byHelp).map(({ person }) => person.name), ['Later', 'Late', 'Busy', 'Anil', 'Asha']);
    });

    it('counts a goal up to all of it', () => {
        assert.equal(reachedOf([goal({ actual: 300 }), goal({ actual: 50 })]), 75);
        assert.equal(reachedOf([]), null);
    });

    it('says what somebody is good at only when they do it no worse than the others', () => {
        const product = (label: string, won: number, closed: number, others: number | null) => ({ key: label, label, won, closed, others });
        const topic = (label: string, solved: number, minutes: number, others: number | null) => ({ key: label, label, solved, minutes, others });
        assert.equal(goodAtOf([product('AMC', 9, 20, 60), product('Cloud', 4, 5, 60), product('Training', 2, 2, 10)], [topic('GST', 9, 5, 20)]), 'Cloud');
        assert.equal(goodAtOf([product('AMC', 3, 9, null)], []), 'AMC');
        assert.equal(goodAtOf([], [topic('GST', 9, 30, 20), topic('Printing', 4, 20, 20)]), 'Printing');
        assert.equal(goodAtOf([], []), null);
    });

    it('leaves out goals of records the viewer doesn’t see', () => {
        const held = [goal({}), goal({ key: 'activities', label: 'Activities', money: false })].map(({ key, label, money, goal: aim }) => ({ key, label, money, goal: aim }));
        const theirs = new Map([['2026-12:won', 40], ['2026-12:activities', 7]]);
        assert.deepEqual(goalsOf(held, theirs, '2026-12', (module) => module === 'activities').map(({ key, actual }) => [key, actual]), [['activities', 7]]);
        assert.deepEqual(goalsOf(undefined, theirs, '2026-12', () => true), []);
    });
});

describe('who else knows a customer', () => {
    const person = (username: string) => ({ username, name: username }) as Employee;
    const talkers = new Map([['G1', ['gone', 'amit', 'neha', 'ravi'].map((username) => ({ username, recent: 1, last: '2026-12-01' }))]]);
    const known = new Map(['amit', 'neha', 'ravi'].map((name) => [name, person(name)]));

    it('is the last one of the others who still works here', () => {
        assert.equal(whoElse(talkers, 'G1', 'Amit', known)?.username, 'neha');
        assert.equal(whoElse(talkers, 'G1', 'neha', known)?.username, 'amit');
        assert.equal(whoElse(talkers, 'G2', 'amit', known), null);
        assert.equal(whoElse(new Map([['G1', [{ username: 'gone', recent: 1, last: '2026-12-01' }]]]), 'G1', 'amit', known), null);
    });
});

describe('the exported file', () => {
    it('has a cell under every heading, numbers as numbers', () => {
        const { columns, cells } = employeeTable({
            rows: [
                row('Amit', { load: { ...open(19), level: 'heavy', others: 11 }, late: 1, reasons: [{ kind: 'late', count: 1 }, { kind: 'risk', count: 2 }, { kind: 'onTime', count: 60 }], customers: { need: 2, total: 9 }, goals: 71, onTime: 60, away: { from: '2027-01-04', to: '2027-01-09', due: 6, handed: 0 } }),
                row('Neha', { load: { ...open(0), level: null, others: null } }),
            ],
        });
        assert.ok(cells.every((line) => line.length === columns.length));
        assert.deepEqual(cells[0], ['Amit', 'Sales Executive', 'Heavy', 19, 1, 11, '1 thing late\n2 customers at risk\n60% on time', 9, 2, 71, 60, '2027-01-04', '2027-01-09']);
        assert.deepEqual(cells[1], ['Neha', 'Sales Executive', '', 0, 0, '', '', '', '', '', '', '', '']);
    });
});
