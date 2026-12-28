/**
 * The graph of a person's day in Pulse (CRM-726): the gaps in it, and what it says was going on at the moment pointed at.
 * Runs the frontend's framework-free frontend-crm/src/components/pulse/kit/dayLine.ts.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { PulseHours, PulseMoment, PulseOpen, PulseStretch } from '../modules/pulse/pulse.types.js';

const CORE = path.resolve(import.meta.dirname, '../../../frontend-crm/src/components/pulse/kit/dayLine.ts');
const skip = existsSync(CORE) ? false : `dayLine.ts not found at ${CORE}`;

interface Gap {
    from: string;
    to: string;
    after: string | null;
    before: string | null;
}
interface As {
    from: string;
    to: string;
    name: string;
}
interface Line {
    stretches: PulseStretch[];
    open: PulseOpen[];
    moments: PulseMoment[];
    signedInAs: As[];
    hours: PulseHours;
    now: string | null;
}
interface Point {
    at: string;
    state: 'active' | 'idle' | 'out' | 'ahead';
    from: string;
    to: string;
    gap: Gap | null;
    open: PulseOpen | null;
    signedInAs: As | null;
    busy: PulseMoment | null;
    did: PulseMoment[];
}
/** The API, as the frontend declares it (the file is loaded at run time). */
interface DayLineModule {
    gapsOf(day: readonly PulseStretch[], hours: PulseHours, until: string | null): Gap[];
    idleSecondsOf(day: readonly PulseStretch[]): number;
    seenOf(day: readonly PulseStretch[]): { first: string; last: string } | null;
    pointAt(line: Line, at: number, reach: number): Point;
}
const load = async () => (await import(pathToFileURL(CORE).href)) as DayLineModule;

const at = (time: string) => `2026-12-28T${time}:00.000Z`;
const ms = (time: string) => Date.parse(at(time));
const MINUTE = 60_000;
const stretch = (from: string, to: string, kind: PulseStretch['kind'] = 'active'): PulseStretch => ({ from: at(from), to: at(to), kind, label: null });
const moment = (kind: PulseMoment['kind'], time: string, to: string | null = null): PulseMoment => ({ id: `${kind}${time}`, kind, at: at(time), to: to && at(to), action: null, text: null, record: null });
const opened = (from: string, to: string, module: string): PulseOpen => ({ from: at(from), to: at(to), module, record: null });
const hours = { from: at('08:00'), to: at('18:00') };
const day = [stretch('09:00', '10:00'), stretch('10:00', '10:20', 'idle'), stretch('11:00', '12:00'), stretch('10:30', '11:30', 'busy')];

describe('the gaps of a day', { skip }, () => {
    it('are before they came, in between and after they left; a meeting fills none', async () => {
        const { gapsOf } = await load();
        assert.deepEqual(gapsOf(day, hours, null), [
            { from: at('08:00'), to: at('09:00'), after: null, before: at('09:00') },
            { from: at('10:20'), to: at('11:00'), after: at('10:20'), before: at('11:00') },
            { from: at('12:00'), to: at('18:00'), after: at('12:00'), before: null },
        ]);
    });
    it('end now while the day still runs', async () => {
        const { gapsOf } = await load();
        assert.deepEqual(gapsOf(day, hours, at('12:30')).at(-1), { from: at('12:00'), to: at('12:30'), after: at('12:00'), before: null });
        assert.equal(gapsOf(day, hours, at('12:00')).length, 2);
        assert.deepEqual(gapsOf([], hours, at('09:00')), [{ from: at('08:00'), to: at('09:00'), after: null, before: null }]);
    });
    it('come with when they were first and last there, and how long idle', async () => {
        const { seenOf, idleSecondsOf } = await load();
        assert.deepEqual(seenOf(day), { first: at('09:00'), last: at('12:00') });
        assert.equal(seenOf([stretch('10:30', '11:30', 'busy')]), null);
        assert.equal(idleSecondsOf(day), 20 * 60);
    });
});

describe('the moment pointed at', { skip }, () => {
    const line: Line = {
        stretches: day,
        open: [opened('09:00', '09:30', 'leads'), opened('09:30', '10:20', 'quotations')],
        moments: [moment('meeting', '10:30', '11:30'), moment('change', '09:40'), moment('email', '09:42'), moment('open', '09:30', '10:20')],
        signedInAs: [{ from: at('10:25'), to: at('10:40'), name: 'Priya Nair' }],
        hours,
        now: at('12:30'),
    };
    it('says whether they were there, since when, and what was open', async () => {
        const { pointAt } = await load();
        const active = pointAt(line, ms('09:10'), MINUTE);
        assert.deepEqual([active.state, active.from, active.to, active.open?.module, active.did.length], ['active', at('09:00'), at('10:00'), 'leads', 0]);
        const idle = pointAt(line, ms('10:10'), MINUTE);
        assert.deepEqual([idle.state, idle.open?.module], ['idle', 'quotations']);
        const out = pointAt(line, ms('10:22'), MINUTE);
        assert.deepEqual([out.state, out.gap?.after, out.gap?.before, out.open, out.signedInAs], ['out', at('10:20'), at('11:00'), null, null]);
        const asPriya = pointAt(line, ms('10:35'), MINUTE);
        assert.deepEqual([asPriya.state, asPriya.signedInAs?.name], ['out', 'Priya Nair']);
        assert.equal(pointAt(line, ms('10:24'), 2 * MINUTE).at, at('10:25'));
        assert.equal(pointAt(line, ms('10:45'), MINUTE).busy?.kind, 'meeting');
        assert.equal(pointAt(line, ms('15:00'), MINUTE).state, 'ahead');
        assert.equal(pointAt({ ...line, now: null }, ms('15:00'), MINUTE).state, 'out');
    });
    it('is what happened close by, else the edge of a stretch, and stays within the hours', async () => {
        const { pointAt } = await load();
        const near = pointAt(line, ms('09:39'), 2 * MINUTE);
        assert.deepEqual([near.at, near.did.map((one) => one.kind)], [at('09:40'), ['change', 'email']]);
        assert.deepEqual([pointAt(line, ms('08:58'), 3 * MINUTE).at, pointAt(line, ms('08:58'), 3 * MINUTE).state], [at('09:00'), 'active']);
        assert.equal(pointAt(line, ms('07:00'), MINUTE).at, at('08:00'));
    });
});
