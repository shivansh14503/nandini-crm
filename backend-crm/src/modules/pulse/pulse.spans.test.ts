import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Place } from './pulse.places.js';
import { applyBeat, totalsOf, type Beat, type Span } from './pulse.spans.js';

const at = (time: string) => new Date(`2026-12-24T${time}+05:30`);
const LEAD: Place = { page: '/leads/l1', module: 'leads', recordId: 'l1' };
const LIST: Place = { page: '/leads', module: 'leads', recordId: null };
const beat = (time: string, idleSeconds = 0, place = LEAD): Beat => ({ ...place, at: at(time), idleSeconds });
const span = (from: string, to: string, over: Partial<Span> = {}): Span => ({ ...LEAD, startedAt: at(from), endedAt: at(to), state: 'active', ...over });

describe('applyBeat', () => {
    it('starts the first stretch of the day', () => {
        assert.deepEqual(applyBeat(null, beat('10:00:00'), 5), { last: null, next: span('10:00:00', '10:00:00') });
    });

    it('makes the stretch longer while nothing changes', () => {
        assert.deepEqual(applyBeat(span('10:00:00', '10:04:00'), beat('10:05:00', 40), 5), { last: { endedAt: at('10:05:00'), state: 'active' }, next: null });
    });

    it('starts a new stretch on another page or record, with no time lost', () => {
        assert.deepEqual(applyBeat(span('10:00:00', '10:04:00'), beat('10:04:20', 0, LIST), 5), {
            last: { endedAt: at('10:04:20'), state: 'active' },
            next: span('10:04:20', '10:04:20', LIST),
        });
    });

    it('counts nothing for the time the CRM was closed', () => {
        assert.deepEqual(applyBeat(span('10:00:00', '10:04:00'), beat('10:08:00'), 5), { last: null, next: span('10:08:00', '10:08:00') });
    });

    it('is idle from the last click on, not from the moment it is noticed', () => {
        assert.deepEqual(applyBeat(span('10:00:00', '10:09:00'), beat('10:10:00', 300), 5), {
            last: { endedAt: at('10:05:00'), state: 'active' },
            next: span('10:05:00', '10:10:00', { state: 'idle' }),
        });
    });

    it('turns the whole stretch idle when nothing was clicked since it began', () => {
        assert.deepEqual(applyBeat(span('10:06:00', '10:09:00'), beat('10:10:00', 300), 5), { last: { endedAt: at('10:10:00'), state: 'idle' }, next: null });
    });

    it('is active again from the first click', () => {
        assert.deepEqual(applyBeat(span('10:05:00', '10:20:00', { state: 'idle' }), beat('10:20:30'), 5), {
            last: { endedAt: at('10:20:30'), state: 'idle' },
            next: span('10:20:30', '10:20:30'),
        });
    });

    it('stays idle while nothing is touched', () => {
        assert.deepEqual(applyBeat(span('10:05:00', '10:20:00', { state: 'idle' }), beat('10:21:00', 960), 5), { last: { endedAt: at('10:21:00'), state: 'idle' }, next: null });
    });
});

describe('totalsOf', () => {
    it('is null for a day with nothing recorded', () => {
        assert.equal(totalsOf([], 'Asia/Kolkata'), null);
    });

    it('adds up active and idle time, by hour and by module, and counts each record once', () => {
        const totals = totalsOf(
            [
                span('09:50:00', '10:10:00'),
                span('10:10:00', '10:20:00', LIST),
                span('10:20:00', '10:50:00', { state: 'idle', ...LIST }),
                span('11:00:00', '11:05:00', { module: 'quotations', page: '/quotations/q1', recordId: 'q1' }),
                span('11:05:00', '11:06:00'),
            ],
            'Asia/Kolkata',
        );
        assert.deepEqual(totals, {
            activeSeconds: 36 * 60,
            idleSeconds: 30 * 60,
            recordsOpened: 2,
            firstAt: at('09:50:00'),
            lastAt: at('11:06:00'),
            hours: { '9': 600, '10': 1200, '11': 360 },
            modules: { leads: 31 * 60, quotations: 300 },
        });
    });
});
