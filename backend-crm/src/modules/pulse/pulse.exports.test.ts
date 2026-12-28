import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { byPerson, byThing, exportsQuerySchema } from './pulse.exports.js';
import { printSchema } from './pulse.prints.js';
import { countKinds, isThing, type TakenCount } from './pulse.taken.js';
import type { PulseListedPerson } from './pulse.types.js';

const row = (over: Partial<TakenCount>): TakenCount => ({ username: 'asha', kind: 'export', module: 'leads', name: null, count: 1, rows: 0, ...over });
const person = (username: string, over: Partial<PulseListedPerson> = {}): [string, PulseListedPerson] => [username, { username, name: username, photoUrl: null, active: true, ...over }];

const TAKEN = [
    row({ count: 3, rows: 900 }),
    row({ username: 'Asha', kind: 'pdf', module: 'quotations', name: 'Classic', count: 2 }),
    row({ username: 'ravi', count: 2, rows: 40 }),
    row({ username: 'ravi', name: 'Won this month', count: 1, rows: 12 }),
    row({ username: 'meena', kind: 'print', count: 3 }),
];

describe('what left the CRM', () => {
    it('is counted by kind', () => {
        assert.deepEqual(countKinds(TAKEN), { export: 6, pdf: 2, print: 3 });
        assert.deepEqual(countKinds([]), { export: 0, pdf: 0, print: 0 });
    });

    it('goes by person however their username is written, who took most first, then who took more records', () => {
        const people = byPerson(TAKEN, new Map([person('asha'), person('ravi', { active: false }), person('meena')]));
        assert.deepEqual(
            people.map(({ name, active, export: files, pdf, print, rows }) => [name, active, files, pdf, print, rows]),
            [
                ['asha', true, 3, 2, 0, 900],
                ['ravi', false, 3, 0, 0, 52],
                ['meena', true, 0, 0, 3, 0],
            ],
        );
    });

    it('puts the same list, report or template of several people together', () => {
        assert.deepEqual(byThing(TAKEN), [
            { kind: 'export', module: 'leads', name: null, count: 5, people: 2 },
            { kind: 'print', module: 'leads', name: null, count: 3, people: 1 },
            { kind: 'pdf', module: 'quotations', name: 'Classic', count: 2, people: 1 },
            { kind: 'export', module: 'leads', name: 'Won this month', count: 1, people: 1 },
        ]);
    });

    it('tells a list from a report of the same module, and an export from a print', () => {
        const isList = isThing({ kind: 'export', module: 'leads', name: null });
        assert.deepEqual(TAKEN.map(isList), [true, false, true, false, false]);
    });
});

describe('what is asked for', () => {
    it('is the last 30 days without anything else', () => {
        const { period, offset, kind } = exportsQuerySchema.parse({});
        assert.deepEqual([period, offset, kind], ['last_30_days', 0, undefined]);
    });
    it('names a thing by its kind and module together', () => {
        assert.equal(exportsQuerySchema.safeParse({ thingKind: 'export' }).success, false);
        assert.equal(exportsQuerySchema.safeParse({ thingKind: 'export', thingModule: 'leads' }).success, true);
        assert.equal(exportsQuerySchema.safeParse({ kind: 'email' }).success, false);
    });
});

describe('a printed page', () => {
    it('is said with its page, and the record open on it', () => {
        assert.deepEqual(printSchema.parse({ page: '/leads', idleSeconds: 3 }), { page: '/leads' });
        assert.equal(printSchema.safeParse({}).success, false);
    });
});
