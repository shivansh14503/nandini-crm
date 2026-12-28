import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import { activeByDay, levelsOf, workDone, type Done } from './pulse.overview.js';
import type { PulseUser } from './pulse.people.js';
import type { DayTotals } from './pulse.spans.js';

const calendar: BusinessCalendar = { hours: defaultBusinessHours(), timeZone: 'Asia/Kolkata', holidays: new Set() };
const user = (id: number, username: string): PulseUser => ({ id, person: { username, name: username, photoUrl: null, role: 'Sales' }, onLeave: false, awayOn: () => false, outUntil: null });
const at = new Date('2026-12-21T06:00:00Z');
const totals = (activeSeconds: number): DayTotals => ({ activeSeconds, idleSeconds: 0, recordsOpened: 0, firstAt: at, lastAt: at, hours: {}, modules: {} });

describe('the overview', () => {
    it('counts the people at each level, and nobody it can’t be told of', () => {
        assert.deepEqual(levelsOf([{ level: 'high' }, { level: 'low' }, { level: 'high' }, { level: 'inactive' }, { level: null }]), { high: 2, medium: 0, low: 1, inactive: 1 });
    });

    it('adds up everybody’s time by day, without a day off nobody was active on', () => {
        // A Saturday and a Sunday, then two working days.
        const days = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'];
        const open = days.filter((day) => day !== '2026-12-20');
        const of = activeByDay(
            {
                days,
                totals: new Map([
                    [1, new Map([['2026-12-21', totals(600)]])],
                    [2, new Map([['2026-12-21', totals(300)], ['2026-12-22', totals(0)]])],
                ]),
            },
            calendar,
        );
        assert.deepEqual(of.map(({ day }) => day), open);
        assert.deepEqual(of.at(-2), { day: '2026-12-21', workday: true, activeSeconds: 900, people: 2 });
        assert.deepEqual(of.at(-1), { day: '2026-12-22', workday: true, activeSeconds: 0, people: 0 });
    });

    it('says what was done and by how many, the most first, only by the people asked for', () => {
        const done: Done[] = [
            { kind: 'created', username: 'asha', count: 2 },
            { kind: 'created', username: 'Asha', count: 1 },
            { kind: 'emails', username: 'ravi', count: 5 },
            { kind: 'emails', username: 'asha', count: 1 },
            { kind: 'calls', username: 'somebody above', count: 90 },
            { kind: 'imported', username: 'asha', count: 0 },
        ];
        assert.deepEqual(workDone(done, [user(1, 'asha'), user(2, 'ravi')]), [
            { kind: 'emails', count: 6, people: 2 },
            { kind: 'created', count: 3, people: 1 },
        ]);
    });
});
