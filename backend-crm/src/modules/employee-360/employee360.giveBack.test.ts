import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import { backDay, standingOf } from './employee360.giveBack.js';
import { backText, handedOverText, takenOverText } from './employee360.handOverNotes.js';

/** When work that was handed over goes back, and what is said about it. */

const calendar = (holidays: string[] = []): BusinessCalendar => ({ hours: defaultBusinessHours(), timeZone: 'Asia/Kolkata', holidays: new Set(holidays) });
const away = (from: string, to: string) => ({ from, to });
const WEEK = away('2027-01-04', '2027-01-09');
const at = { away: null, onLeave: false };

describe('the day work goes back', () => {
    it('is the first working day after the days away', () => {
        assert.equal(backDay(WEEK, calendar()), '2027-01-11');
        assert.equal(backDay(WEEK, calendar(['2027-01-11'])), '2027-01-12');
        assert.equal(backDay(away('2027-01-04', '2027-01-05'), calendar()), '2027-01-06');
    });

    it('comes on that day, not before', () => {
        const standing = (today: string) => standingOf({ days: WEEK, ownDays: true }, { ...at, away: WEEK }, calendar(), today);
        assert.deepEqual(standing('2027-01-10'), { days: WEEK, over: false });
        assert.equal(standing('2027-01-11').over, true);
    });

    it('follows their days out of office: longer, shorter, or none any more', () => {
        const standing = (next: { from: string; to: string } | null, today = '2027-01-05') => {
            const { days, over } = standingOf({ days: WEEK, ownDays: true }, { ...at, away: next }, calendar(), today);
            return [days.from, days.to, over];
        };
        assert.deepEqual(standing(away('2027-01-04', '2027-01-16'), '2027-01-11'), ['2027-01-04', '2027-01-16', false]);
        assert.deepEqual(standing(away('2027-01-04', '2027-01-04')), ['2027-01-04', '2027-01-04', true]);
        assert.deepEqual(standing(null), ['2027-01-04', '2027-01-09', true]);
        // Other days, later on, are another absence.
        assert.deepEqual(standing(away('2027-03-01', '2027-03-05')), ['2027-01-04', '2027-01-09', true]);
    });

    it('stays as picked when they weren’t their days out of office', () => {
        const picked = { days: WEEK, ownDays: false };
        assert.equal(standingOf(picked, at, calendar(), '2027-01-05').over, false);
        assert.equal(standingOf(picked, at, calendar(), '2027-01-11').over, true);
    });

    it('waits while they are on leave', () => {
        assert.equal(standingOf({ days: WEEK, ownDays: false }, { away: null, onLeave: true }, calendar(), '2027-02-01').over, false);
        assert.equal(standingOf({ days: WEEK, ownDays: true }, { away: null, onLeave: true }, calendar(), '2027-01-05').over, false);
    });
});

describe('what is said about it', () => {
    it('names three things to who takes them on, and how many more there are', () => {
        assert.deepEqual(takenOverText('Amit Verma', '11 Jan', ['Call Meena.']), { title: 'You have 1 thing of Amit Verma until 11 Jan', body: 'Call Meena.' });
        assert.deepEqual(takenOverText('Amit Verma', '11 Jan', ['A.', 'B.', 'C.', 'D.', 'E.']), { title: 'You have 5 things of Amit Verma until 11 Jan', body: 'A. B. C. And 2 more.' });
    });

    it('tells the owner who has it, and that it is back', () => {
        assert.deepEqual(handedOverText('Govind Tandon', '11 Jan', [{ name: 'Neha', count: 2 }, { name: 'Ravi', count: 1 }]), { title: '3 things of yours are with others until 11 Jan', body: 'Govind Tandon handed them over to Neha and Ravi.' });
        assert.deepEqual(backText(1, ['Neha']), { title: '1 thing is back with you', body: 'From Neha, who looked after it while you were away.' });
        assert.equal(backText(3, ['Neha', 'Ravi', 'Asha']).body, 'From Neha, Ravi and Asha, who looked after them while you were away.');
    });
});
