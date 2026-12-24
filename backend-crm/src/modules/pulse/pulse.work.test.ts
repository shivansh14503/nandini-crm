import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { onePerRequest } from './pulse.events.js';
import { reminderText } from './pulse.remind.js';
import { addUpWork, onTimeShare } from './pulse.work.js';

describe('addUpWork', () => {
    const work = addUpWork(
        ['Asha', 'ravi'],
        [
            { owner: 'asha', day: '', state: 'late', count: 2 },
            { owner: 'asha, Ravi', day: '2026-12-24', state: 'open', count: 3 },
            { owner: 'asha', day: '2026-12-24', state: 'onTime', count: 1 },
            { owner: 'asha', day: '2026-12-24', state: 'done', count: 1 },
            { owner: 'somebody', day: '2026-12-24', state: 'late', count: 9 },
        ],
    );
    it('counts by person and day, work of several people for each of them', () => {
        assert.deepEqual(work.get('asha'), { late: 2, days: new Map([['2026-12-24', { total: 5, done: 2, onTime: 1 }]]) });
        assert.deepEqual(work.get('ravi'), { late: 0, days: new Map([['2026-12-24', { total: 3, done: 0, onTime: 0 }]]) });
        assert.equal(work.has('somebody'), false);
    });
    it('gives the share on time, null when nothing was due', () => {
        assert.equal(onTimeShare([work.get('asha')!.days.get('2026-12-24')]), 20);
        assert.equal(onTimeShare([undefined]), null);
    });
});

describe('reminderText', () => {
    const today = '2026-12-24';
    it('says what is late and still open today, and nothing about activity', () => {
        assert.equal(reminderText({ late: 2, days: new Map([[today, { total: 5, done: 2, onTime: 1 }]]) }, today), 'Your follow-ups, tasks and tickets: 2 late · 3 due today and still open.');
        assert.equal(reminderText({ late: 0, days: new Map([[today, { total: 1, done: 0, onTime: 0 }]]) }, today), 'Your follow-ups, tasks and tickets: 1 due today and still open.');
    });
    it('asks to look at the work when nothing is counted', () => {
        const plain = 'Please open the CRM and look at your work for today.';
        assert.equal(reminderText(undefined, today), plain);
        assert.equal(reminderText({ late: 0, days: new Map([[today, { total: 2, done: 2, onTime: 2 }]]) }, today), plain);
    });
});

describe('onePerRequest', () => {
    const row = (id: number, requestId: string | null, module: string, route: string | null) => ({ id: BigInt(id), requestId, module, route });
    it('keeps the entry of the module the request was sent to, the newest thing done first', () => {
        const rows = [row(1, 'r1', 'activities', '/api/leads/:id'), row(2, 'r1', 'leads', '/api/leads/:id'), row(3, 'r2', 'tickets', '/api/tickets/:id'), row(4, null, 'leads', null), row(5, null, 'leads', null)];
        assert.deepEqual(onePerRequest(rows).map(({ id }) => Number(id)), [5, 4, 3, 2]);
    });
    it('keeps the first of several of the same module', () => {
        assert.deepEqual(onePerRequest([row(8, 'import', 'leads', '/api/leads/import'), row(7, 'import', 'leads', '/api/leads/import')]).map(({ id }) => Number(id)), [7]);
    });
});
