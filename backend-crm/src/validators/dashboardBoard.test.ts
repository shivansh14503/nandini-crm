/**
 * The boards of the Dashboard page: how their dashlets stand (frontend-crm components/dashboards/saved/board/arrange.ts) and
 * which saved dashboards have a tab (shell/tabRow.ts). Runs the frontend's pure code; the page itself has no test runner.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

const DASHBOARDS = path.resolve(import.meta.dirname, '../../../frontend-crm/src/components/dashboards');
const skip = existsSync(DASHBOARDS) ? false : `${DASHBOARDS} not found`;
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(path.join(DASHBOARDS, file)).href)) as T;

type Size = 'small' | 'medium' | 'wide' | 'large';
interface Placed {
    id: string;
    size: Size;
    under: boolean;
}
interface Slot {
    at: number;
    under: boolean;
}
interface Cell {
    id: string;
    size: Size;
    widgets: Placed[];
}
interface Taken {
    widget: Placed;
    at: number;
    led: string | null;
}
interface Arrange {
    SPAN: Record<Size, number>;
    cellsOf(widgets: readonly Placed[]): Cell[];
    without(widgets: readonly Placed[], id: string): Placed[];
    slotsOf(others: readonly Placed[]): Slot[];
    slotOf(widgets: readonly Placed[], id: string): Slot;
    put(others: readonly Placed[], widget: Placed, slot: Slot): Placed[];
    takenFrom(widgets: readonly Placed[], id: string): Taken | null;
    putBack(widgets: readonly Placed[], taken: Taken): Placed[];
    resize(widgets: readonly Placed[], id: string, size: Size): Placed[];
    rowsOf(cells: readonly Pick<Cell, 'size'>[]): Pick<Cell, 'size'>[][];
    shareRow(row: readonly Cell[], shows: (cell: Cell) => boolean): number[];
    keepOnly(widgets: readonly Placed[], shows: (widget: Placed) => boolean): Placed[];
}

/** `a:wide b:small ^c d:large`: a dashlet with its width, or one under the dashlet before it. */
function board(text: string): Placed[] {
    let size: Size = 'medium';
    return text
        .split(' ')
        .filter(Boolean)
        .map((word) => {
            const under = word.startsWith('^');
            const [id, own] = word.replace('^', '').split(':');
            size = (own as Size | undefined) ?? (under ? size : 'medium');
            return { id, size, under };
        });
}
const textOf = (widgets: readonly Placed[]) => widgets.map(({ id, size, under }) => (under ? `^${id}` : `${id}:${size}`)).join(' ');

const TODAY = 'tiles:large queue:wide next:small ^goals ^week';
const BOARDS = [TODAY, 'a:small b:small c:small', 'a:large b:medium ^c ^d e:medium ^f g:small', 'a:wide ^b ^c', 'a:medium'];

describe('the dashlets of a board', { skip }, () => {
    it('stand in cells: one, or a column of them', async () => {
        const { cellsOf } = await load<Arrange>('saved/board/arrange.ts');
        assert.deepEqual(
            cellsOf(board(TODAY)).map(({ id, size, widgets }) => [id, size, widgets.map((widget) => widget.id).join()]),
            [
                ['tiles', 'large', 'tiles'],
                ['queue', 'wide', 'queue'],
                ['next', 'small', 'next,goals,week'],
            ],
        );
        // The first one can't stand under anything.
        assert.equal(cellsOf([{ id: 'a', size: 'small', under: true }])[0].id, 'a');
    });

    it('one taken off is put back exactly where it stood', async () => {
        const { without, takenFrom, putBack } = await load<Arrange>('saved/board/arrange.ts');
        for (const text of BOARDS) {
            for (const { id } of board(text)) {
                const rest = without(board(text), id);
                assert.ok(!rest.some((widget) => widget.id === id));
                assert.equal(textOf(putBack(rest, takenFrom(board(text), id)!)), text, `${id} of ${text}`);
            }
        }
        // Several, the last one first.
        const [a, b] = [takenFrom(board(TODAY), 'next')!, takenFrom(without(board(TODAY), 'next'), 'goals')!];
        const both = without(without(board(TODAY), 'next'), 'goals');
        assert.equal(textOf(both), 'tiles:large queue:wide week:small');
        assert.equal(textOf([a, b].reduceRight(putBack, both)), TODAY);
        assert.equal(takenFrom(board(TODAY), 'nobody'), null);
    });

    it('what stood under one that goes takes its place', async () => {
        const { without } = await load<Arrange>('saved/board/arrange.ts');
        assert.equal(textOf(without(board(TODAY), 'next')), 'tiles:large queue:wide goals:small ^week');
        assert.equal(textOf(without(board(TODAY), 'goals')), 'tiles:large queue:wide next:small ^week');
        assert.equal(textOf(without(board(TODAY), 'queue')), 'tiles:large next:small ^goals ^week');
    });

    it('can be put at every place, each of them once', async () => {
        const { slotsOf, put, slotOf, without } = await load<Arrange>('saved/board/arrange.ts');
        for (const text of BOARDS) {
            for (const card of board(text)) {
                const others = without(board(text), card.id);
                const made = slotsOf(others).map((slot) => {
                    const widgets = put(others, card, slot);
                    assert.deepEqual(slotOf(widgets, card.id), slot);
                    assert.equal(widgets.length, others.length + 1);
                    assert.equal(widgets[0].under, false);
                    // The cards of a column are as wide as its first one.
                    widgets.forEach((widget, i) => widget.under && assert.equal(widget.size, widgets[i - 1].size));
                    return textOf(widgets);
                });
                assert.equal(new Set(made).size, made.length, `${card.id} of ${text}`);
            }
        }
        assert.equal(textOf(put(board('a:wide b:small'), { id: 'x', size: 'large', under: false }, { at: 2, under: true })), 'a:wide b:small ^x');
        // Under one as wide as the page is the next row, which is a place of its own already.
        assert.deepEqual(slotsOf(board('a:large')), [{ at: 0, under: false }, { at: 1, under: false }]);
        assert.deepEqual(slotsOf([]), [{ at: 0, under: false }]);
    });

    it('take another width as a whole column', async () => {
        const { resize } = await load<Arrange>('saved/board/arrange.ts');
        assert.equal(textOf(resize(board(TODAY), 'goals', 'medium')), 'tiles:large queue:wide next:medium ^goals ^week');
        assert.equal(textOf(resize(board(TODAY), 'queue', 'large')), 'tiles:large queue:large next:small ^goals ^week');
    });

    it('leave their room to the others of the row when they have nothing to show', async () => {
        const { cellsOf, rowsOf, shareRow, SPAN } = await load<Arrange>('saved/board/arrange.ts');
        const share = (text: string, ...gone: string[]) => (rowsOf(cellsOf(board(text))) as Cell[][]).map((row) => shareRow(row, (cell) => !gone.includes(cell.id)).join('+')).join(' ');
        assert.equal(share('a:small b:small c:small'), '4+4+4');
        assert.equal(share('a:small b:small c:small', 'b'), '6+0+6');
        assert.equal(share('a:small b:small c:small', 'a', 'b'), '0+0+12');
        assert.equal(share('a:wide b:small', 'b'), '12+0');
        assert.equal(share('a:wide b:small', 'a'), '0+12');
        assert.equal(share('a:wide b:small', 'a', 'b'), '0+0');
        // A row that wasn't full stays as full as it was, and a card that doesn't fit starts the next one.
        assert.equal(share('a:medium b:small c:medium', 'b'), '10+0 6');
        for (const row of rowsOf(cellsOf(board(BOARDS[2])))) assert.ok(row.reduce((sum, { size }) => sum + SPAN[size], 0) <= 12);
    });

    it('that a role doesn’t show go for good, and the rows stay full', async () => {
        const { keepOnly } = await load<Arrange>('saved/board/arrange.ts');
        const keep = (text: string, ...gone: string[]) => textOf(keepOnly(board(text), ({ id }) => !gone.includes(id)));
        for (const text of BOARDS) assert.equal(keep(text), text);
        assert.equal(keep('a:small b:small c:small', 'b'), 'a:medium c:medium');
        assert.equal(keep('a:small b:small c:small', 'a', 'c'), 'b:large');
        assert.equal(keep('a:wide b:small', 'b'), 'a:large');
        assert.equal(keep('a:medium b:medium', 'a'), 'b:large');
        // The column stays as long as one of it does.
        assert.equal(keep(TODAY, 'next', 'goals'), 'tiles:large queue:wide week:small');
        assert.equal(keep(TODAY, 'next', 'goals', 'week'), 'tiles:large queue:large');
        assert.equal(keep(TODAY, 'tiles', 'queue', 'next', 'goals', 'week'), '');
    });
});

interface Summary {
    id: string;
    tab: boolean;
    createdAt: string | null;
}
interface TabRow {
    tabsOf(saved: readonly Summary[], open: string, homeId: string): Summary[];
    tabsThatFit(tabs: readonly { id: string; width: number }[], room: number, picked: { open: string; homeId: string }, gap: number): Set<string>;
}

describe('the tabs of the saved dashboards', { skip }, () => {
    const saved: Summary[] = [
        { id: 'newest', tab: true, createdAt: '2026-12-23T10:00:00.000Z' },
        { id: 'colleague', tab: false, createdAt: '2026-06-01T10:00:00.000Z' },
        { id: 'oldest', tab: true, createdAt: '2026-01-05T10:00:00.000Z' },
        { id: 'starter', tab: false, createdAt: null },
    ];
    const ids = (tabs: readonly Summary[]) => tabs.map(({ id }) => id).join();

    it('stand in the order they were made, so a new one comes last', async () => {
        const { tabsOf } = await load<TabRow>('shell/tabRow.ts');
        assert.equal(ids(tabsOf(saved, 'today', 'today')), 'oldest,newest');
        assert.equal(ids(tabsOf(saved, 'newest', 'today')), 'oldest,newest');
    });

    it('hold the one the page opens on, and any other that is open until it is left', async () => {
        const { tabsOf } = await load<TabRow>('shell/tabRow.ts');
        assert.equal(ids(tabsOf(saved, 'today', 'starter')), 'starter,oldest,newest');
        assert.equal(ids(tabsOf(saved, 'colleague', 'today')), 'oldest,newest,colleague');
        assert.equal(ids(tabsOf(saved, 'starter', 'starter')), 'starter,oldest,newest');
        assert.equal(ids(tabsOf(saved, 'deleted', 'today')), 'oldest,newest');
        assert.equal(ids(tabsOf([], 'today', 'today')), '');
    });

    it('show the open one always, then the one the page opens on, then the newest there is room for', async () => {
        const { tabsThatFit } = await load<TabRow>('shell/tabRow.ts');
        const tabs = ['a', 'b', 'c', 'd'].map((id) => ({ id, width: 100 }));
        const fit = (room: number, open: string, homeId = 'today') => [...tabsThatFit(tabs, room, { open, homeId }, 2)].sort().join('');
        assert.equal(fit(408, 'today'), 'abcd');
        assert.equal(fit(407, 'today'), 'bcd');
        assert.equal(fit(210, 'today'), 'cd');
        assert.equal(fit(210, 'a'), 'ad');
        assert.equal(fit(210, 'today', 'b'), 'bd');
        assert.equal(fit(210, 'a', 'b'), 'ab');
        assert.equal(fit(110, 'a', 'b'), 'a');
        assert.equal(fit(50, 'today'), '');
        assert.equal(fit(50, 'b'), 'b');
        // One that is too wide ends the row: an older, shorter one in its place would come and go with every resize.
        assert.equal([...tabsThatFit([{ id: 'a', width: 40 }, { id: 'b', width: 300 }, { id: 'c', width: 100 }], 200, { open: 'today', homeId: 'today' }, 2)].join(), 'c');
    });
});
