import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS } from '../company-formats/core/displayFormats.js';
import { defaultPulse } from './pulse.setting.js';
import { dailySummary, summaryDue } from './pulse.summary.js';
import { renderDailySummary } from './pulse.summary.render.js';
import type { PulseNowRow, PulseWork } from './pulse.types.js';

const DAY = '2026-12-24';
const APP = 'https://crm.example.com';
const row = (username: string, over: Partial<PulseNowRow> = {}): PulseNowRow => ({
    person: { username, name: username, photoUrl: null, role: 'Sales' },
    state: 'offline',
    flags: [],
    place: null,
    since: null,
    busy: null,
    back: null,
    day: [],
    activeSeconds: 3600,
    due: { total: 0, done: 0, late: 0 },
    goals: null,
    onTime: null,
    remindedAt: null,
    ...over,
});
const work = (over: Partial<PulseWork> = {}): PulseWork => ({ onTime: null, goals: null, followUps: 0, calls: 0, meetings: 0, emails: 0, activeSeconds: 0, ...over });
const summaryOf = (people: { row: PulseNowRow; work: PulseWork }[], together = work()) => dailySummary({ day: DAY, people, together, appUrl: APP, formats: DEFAULT_DISPLAY_FORMATS });

describe('summaryDue', () => {
    const settings = { ...defaultPulse(), enabled: true };
    it('is due from its time on, while Pulse and the summary are on', () => {
        assert.equal(summaryDue(settings, '18:59'), false);
        assert.equal(summaryDue(settings, '19:00'), true);
        assert.equal(summaryDue(settings, '23:59'), true);
        assert.equal(summaryDue({ ...settings, enabled: false }, '19:00'), false);
        assert.equal(summaryDue({ ...settings, summary: { enabled: false, time: '19:00' } }, '19:00'), false);
    });
});

describe('dailySummary', () => {
    it('says who needs attention and why, the most pressing first; being idle just now is no reason', () => {
        const { attention, headline } = summaryOf([
            { row: row('asha', { flags: ['late', 'slipping'], due: { total: 7, done: 2, late: 5 }, onTime: 41 }), work: work() },
            { row: row('meera', { flags: ['idle'], state: 'idle', due: { total: 3, done: 3, late: 0 } }), work: work() },
            { row: row('ravi', { flags: ['missing'], activeSeconds: 0 }), work: work() },
        ]);
        assert.deepEqual(attention, [
            { name: 'ravi', href: `${APP}/pulse?person=ravi&date=${DAY}`, detail: 'Not signed in today' },
            { name: 'asha', href: `${APP}/pulse?person=asha&date=${DAY}`, detail: '5 late, 41% on time in the last 3 working days' },
        ]);
        assert.equal(headline, '2 need attention · 5 of 10 done · 5 late');
    });
    it('writes one line a person: what was logged, else why there is nothing', () => {
        const { people, together, subject } = summaryOf(
            [
                { row: row('asha', { due: { total: 4, done: 3, late: 0 } }), work: work({ followUps: 1, calls: 3, emails: 12, activeSeconds: 18_720 }) },
                { row: row('meera', { state: 'leave', activeSeconds: 0 }), work: work() },
                { row: row('ravi', { activeSeconds: 0 }), work: work({ calls: null, meetings: null }) },
                { row: row('zoya'), work: work({ activeSeconds: 2400 }) },
            ],
            work({ followUps: 1, calls: 3, emails: 12, activeSeconds: 10_560 }),
        );
        assert.deepEqual(
            people.map(({ detail, done, active }) => [detail, done, active]),
            [
                ['1 follow-up · 3 calls · 12 emails', '3 of 4', '5h 12m'],
                ['On leave', '–', '–'],
                ['No activity', '–', '–'],
                ['Nothing logged', '–', '40m'],
            ],
        );
        assert.deepEqual([together?.detail, together?.done, together?.active], ['1 follow-up · 3 calls · 12 emails', '3 of 4', '2h 56m each']);
        assert.equal(subject, 'Your team’s day, Thu 24 Dec: 3 of 4 done');
    });
    it('says how much of a goal was reached, also when nothing was', () => {
        const goals = (calls: number) => ({ share: 0, goals: [{ key: 'calls' as const, target: 10, done: calls }, { key: 'meetings' as const, target: 1, done: 0 }] });
        const { people, together } = summaryOf([{ row: row('asha', { goals: goals(6) }), work: work({ calls: 6, followUps: 2 }) }, { row: row('ravi', { goals: goals(4) }), work: work({ calls: 4 }) }], work({ calls: 10, followUps: 2 }));
        assert.deepEqual(people.map(({ detail }) => detail), ['2 follow-ups · 6 of 10 calls · 0 of 1 meeting', '4 of 10 calls · 0 of 1 meeting']);
        assert.equal(together?.detail, '2 follow-ups · 10 of 20 calls · 0 of 2 meetings');
    });
    it('has no total for one person and says when nothing was due', () => {
        const { together, headline } = summaryOf([{ row: row('asha'), work: work() }]);
        assert.equal(together, null);
        assert.equal(headline, 'Nothing was due');
    });
});

describe('renderDailySummary', () => {
    it('escapes names and links to each person’s day', () => {
        const { html, text } = renderDailySummary(summaryOf([{ row: row('a b', { person: { username: 'a b', name: '<b>Asha</b>', photoUrl: null, role: 'Sales' }, flags: ['missing'] }), work: work() }]));
        assert.ok(html.includes('&lt;b&gt;Asha&lt;/b&gt;') && !html.includes('<b>Asha'));
        assert.ok(html.includes(`${APP}/pulse?person=a%20b&amp;date=${DAY}`));
        assert.ok(text.includes('NEEDS ATTENTION (1)\n- <b>Asha</b>: Not signed in today'));
    });
    it('leaves the attention list out when nobody is on it', () => {
        const { html, text } = renderDailySummary(summaryOf([{ row: row('asha'), work: work() }]));
        assert.ok(!html.includes('Needs attention') && !text.includes('NEEDS ATTENTION'));
    });
});
