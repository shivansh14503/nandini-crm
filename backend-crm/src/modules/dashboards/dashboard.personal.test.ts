import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PLAIN_WIDGET, type Widget } from './dashboard.definition.js';
import { personalLayout, personalWidgets, withoutLocks } from './dashboard.personal.js';

/** Jira CRM-596: a role dashboard as one person arranged it, and what stays the admin's. */

const widget = (id: string, extra: Partial<Widget> = {}): Widget => ({ ...PLAIN_WIDGET, id, source: { kind: 'saved', reportId: `report-${id}` }, view: 'chart', ...extra });
const ids = (widgets: Widget[]) => widgets.map((w) => w.id);
/** Each widget's id, with ^ for one that stands under the one before it. */
const places = (widgets: Widget[]) => widgets.map((w) => `${w.under ? '^' : ''}${w.id}`);

describe('a personal layout of a role dashboard', () => {
    const base = [widget('target', { locked: true, title: 'Team target' }), widget('pipeline'), widget('tickets')];

    it('keeps its owner’s order, widths and own widgets', () => {
        const mine = [widget('mine'), widget('tickets', { size: 'large' }), widget('target', { locked: true, size: 'small' })];
        const shown = personalWidgets(base, mine);
        assert.deepEqual(ids(shown), ['mine', 'tickets', 'target']);
        assert.equal(shown[1].size, 'large');
        // The widget its owner removed (pipeline) stays removed: it wasn't locked.
        assert.equal(shown.some((w) => w.id === 'pipeline'), false);
    });

    it('shows a locked widget as the default has it now, at the width its owner gave it', () => {
        const mine = [widget('target', { locked: true, size: 'small', title: 'Old title', view: 'number' })];
        const [target] = personalWidgets([widget('target', { locked: true, title: 'Team target', view: 'chart', size: 'large' })], mine);
        assert.deepEqual([target.title, target.view, target.size, target.locked], ['Team target', 'chart', 'small', true]);
    });

    it('puts back, first, a widget the admin locked after its owner removed it', () => {
        const shown = personalWidgets([widget('target', { locked: true }), widget('pipeline', { locked: true })], [widget('mine'), widget('pipeline', { size: 'wide' })]);
        assert.deepEqual(ids(shown), ['target', 'mine', 'pipeline']);
        assert.deepEqual([shown[2].locked, shown[2].size], [true, 'wide']);
    });

    it('drops a locked widget the admin removed, and hands over one the admin unlocked', () => {
        const mine = [widget('gone', { locked: true }), widget('target', { locked: true, title: 'Team target' }), widget('mine')];
        const shown = personalWidgets([widget('target', { title: 'Renamed since' })], mine);
        assert.deepEqual(ids(shown), ['target', 'mine']);
        // Unlocked: it is its owner's now, as they last saw it.
        assert.deepEqual([shown[0].locked, shown[0].title], [false, 'Team target']);
    });

    it('is the default’s locked widgets alone when its owner removed everything else', () => {
        assert.deepEqual(ids(personalWidgets(base, [])), ['target']);
    });

    it('stores a locked widget as the admin made it and lets nobody lock their own', () => {
        const stored = personalLayout(base, [widget('target', { title: 'Hacked', source: { kind: 'saved', reportId: 'secret' }, size: 'wide' }), widget('mine', { locked: true })]);
        assert.deepEqual(stored[0], { ...base[0], size: 'wide' });
        assert.equal(stored[1].locked, false);
    });

    it('keeps what the admin set on a locked widget: its time, its people, its rows and its conditions', () => {
        const set: Partial<Widget> = {
            locked: true,
            period: { preset: 'tomorrow' },
            periodField: 'startAt',
            people: { kind: 'me' },
            rows: 5,
            options: { parts: ['activities'], measure: null, conditions: { activities: { match: 'all', conditions: [{ field: 'status', op: 'in', values: ['Planned'] }] } }, columns: {} },
        };
        const mine = widget('target', { period: { preset: 'all' }, periodField: null, people: { kind: 'everyone' }, rows: 50, options: null, size: 'large' });
        const [stored] = personalLayout([widget('target', set)], [mine]);
        assert.deepEqual(stored, widget('target', { ...set, size: 'large' }));
        // Set another way since: it is the default's word, not the one kept with the layout.
        assert.deepEqual(personalWidgets([widget('target', { ...set, period: { preset: 'next_week' } })], [stored])[0].period, { preset: 'next_week' });
    });

    it('lets a locked widget stand where its owner put it, under another one or in a column of its own', () => {
        const [target, tickets] = [widget('target', { locked: true, under: true }), widget('tickets', { locked: true })];
        const mine = personalLayout([widget('pipeline'), target, tickets], [widget('target'), widget('tickets', { under: true })]);
        assert.deepEqual(places(mine), ['target', '^tickets']);
        assert.deepEqual(places(personalWidgets([widget('pipeline'), target, tickets], mine)), ['target', '^tickets']);
    });

    it('closes a column when a widget goes from it, and leaves nothing under nothing', () => {
        const mine = [widget('gone', { locked: true }), widget('a', { under: true }), widget('b', { under: true }), widget('c')];
        assert.deepEqual(places(personalWidgets([], mine)), ['a', '^b', 'c']);
        // The admin locked a column: what stood under one that isn't locked leads it.
        const base = [widget('free'), widget('one', { locked: true, under: true }), widget('two', { locked: true, under: true })];
        assert.deepEqual(places(personalWidgets(base, [widget('mine')])), ['one', '^two', 'mine']);
    });

    it('has no locks on a dashboard nobody arranges for themselves', () => {
        assert.deepEqual(
            withoutLocks(base).map((w) => w.locked),
            [false, false, false],
        );
    });
});
