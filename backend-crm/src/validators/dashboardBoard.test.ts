/**
 * The boards of the Dashboard page: how their dashlets stand (frontend-crm components/dashboards/saved/board/arrange.ts),
 * which saved dashboards have a tab (shell/tabRow.ts), what an empty list may say (screens/nothing.ts) and when customers wait
 * too long (screens/support/ticketQueue.ts). Runs the frontend's pure code; the page itself has no test runner.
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
    withOne(widgets: readonly Placed[], widget: Placed, slotIn: (widgets: readonly Placed[]) => Slot): Placed[];
    atEnd(widgets: readonly Placed[]): Slot;
    besideOf(widgets: readonly Placed[], id: string): Slot;
    evened(widgets: readonly Placed[], shows: (widget: Placed) => boolean): Placed[];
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

    it('one that is there already is neither put back nor added a second time', async () => {
        const { without, takenFrom, putBack, withOne, atEnd } = await load<Arrange>('saved/board/arrange.ts');
        const taken = takenFrom(board(TODAY), 'goals')!;
        // The same change made once more, on a board that has it.
        assert.equal(textOf(putBack(putBack(without(board(TODAY), 'goals'), taken), taken)), TODAY);
        const added = withOne(board('a:wide b:small'), { id: 'x', size: 'medium', under: false }, atEnd);
        assert.equal(textOf(added), 'a:wide b:small x:medium');
        assert.equal(withOne(added, { id: 'x', size: 'large', under: false }, atEnd), added);
    });

    it('a copy stands beside the one it was made of, or under it where the row is full', async () => {
        const { withOne, besideOf } = await load<Arrange>('saved/board/arrange.ts');
        const copied = (text: string, id: string) => {
            const { size } = board(text).find((widget) => widget.id === id)!;
            return textOf(withOne(board(text), { id: 'x', size, under: false }, (widgets) => besideOf(widgets, id)));
        };
        // Today’s list and one for tomorrow: the column beside them stays where it is.
        assert.equal(copied(TODAY, 'queue'), 'tiles:large queue:wide ^x next:small ^goals ^week');
        assert.equal(copied(TODAY, 'goals'), 'tiles:large queue:wide next:small ^goals ^x ^week');
        assert.equal(copied(TODAY, 'tiles'), 'tiles:large x:large queue:wide next:small ^goals ^week');
        assert.equal(copied('a:small b:small', 'a'), 'a:small x:small b:small');
        assert.equal(copied('a:small ^b c:small', 'a'), 'a:small ^b x:small c:small');
        assert.equal(copied('a:small b:small c:small d:medium', 'b'), 'a:small b:small ^x c:small d:medium');
        assert.deepEqual(besideOf(board('a:small'), 'gone since'), { at: 1, under: false });
    });

    it('a column that lost cards doesn’t leave a hole beside a longer one', async () => {
        const { evened } = await load<Arrange>('saved/board/arrange.ts');
        const SUPPORT = 'tiles:large queue:wide ^trend load:small ^topics';
        const without = (text: string, ...gone: string[]) => textOf(evened(board(text), ({ id }) => !gone.includes(id)));
        assert.equal(without(SUPPORT), SUPPORT);
        assert.equal(without(SUPPORT, 'load'), 'tiles:large queue:wide load:small ^topics trend:large');
        // A column that is gone altogether leaves its room to the others already.
        assert.equal(without(SUPPORT, 'load', 'topics'), SUPPORT);
        assert.equal(without(TODAY, 'next', 'goals'), TODAY);
        assert.equal(without('a:small ^b ^c d:small ^e f:small', 'e'), 'a:small d:small ^e f:small b:large c:large');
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

interface Asked {
    records?: Record<string, { conditions?: { match: string; conditions: unknown[] } | null; within?: { field: string; period: { preset: string } } | null; columns?: string[] }>;
}
interface Nothing {
    nothingOf(asked: Asked | null, modules: readonly string[], nameOf: (period: { preset: string }) => string, looked?: { days?: { preset: string }; part?: boolean }): string | null;
    inSentence(period: { preset: string }, name: string): string;
}

describe('a list without rows', { skip }, () => {
    const NAMES: Readonly<Record<string, string>> = { tomorrow: 'Tomorrow', next_month: 'Next month', custom: '1–12 Jan' };
    const says = async (asked: Asked | null, ...modules: string[]) => (await load<Nothing>('screens/nothing.ts')).nothingOf(asked, modules, ({ preset }) => NAMES[preset]);
    const within = (preset: string) => ({ within: { field: 'dueDate', period: { preset } } });
    const conditions = { match: 'all', conditions: [{ field: 'ticketPriority', op: 'in', values: ['High'] }] };

    it('speaks for all records only when nothing narrows it', async () => {
        assert.equal(await says(null, 'tickets'), null);
        assert.equal(await says({}, 'tickets'), null);
        // Neither fields added to its rows, nor every date, nor a group of conditions without one leave a record out.
        assert.equal(await says({ records: { tickets: { columns: ['dueDate'], conditions: { match: 'all', conditions: [] }, ...within('all') } } }, 'tickets'), null);
    });

    it('names its time and its conditions', async () => {
        assert.equal(await says({ records: { tickets: within('tomorrow') } }, 'tickets'), 'Nothing for tomorrow');
        assert.equal(await says({ records: { tickets: within('custom') } }, 'tickets'), 'Nothing for 1–12 Jan');
        assert.equal(await says({ records: { tickets: { conditions } } }, 'tickets'), 'Nothing meets its conditions');
        assert.equal(await says({ records: { tickets: { conditions, ...within('next_month') } } }, 'tickets'), 'Nothing for next month meets its conditions');
    });

    it('goes by its own records: a time of the quotations says nothing about quiet deals', async () => {
        const asked = { records: { quotations: within('next_month') } };
        assert.equal(await says(asked, 'opportunities'), null);
        assert.equal(await says(asked, 'quotations'), 'Nothing for next month');
        assert.equal(await says({ records: { leads: { conditions } } }, 'activities', 'leads'), 'Nothing meets its conditions');
    });

    it('names the days its rows are of, once conditions narrow it: others may meet them on another day', async () => {
        const { nothingOf } = await load<Nothing>('screens/nothing.ts');
        const planned = (asked: Asked, preset: string) => nothingOf(asked, ['leads'], () => NAMES[preset], { days: { preset } });
        assert.equal(planned({ records: { leads: { conditions } } }, 'tomorrow'), 'Nothing for tomorrow meets its conditions');
        assert.equal(planned({ records: { leads: { conditions } } }, 'all'), 'Nothing meets its conditions');
        // Without any, the panel says it in words of its own.
        assert.equal(planned({}, 'tomorrow'), null);
    });

    it('speaks for the part that was pressed only', async () => {
        const { nothingOf } = await load<Nothing>('screens/nothing.ts');
        const part = (asked: Asked) => nothingOf(asked, ['tickets'], ({ preset }) => NAMES[preset], { part: true });
        assert.equal(part({ records: { tickets: { conditions } } }), 'Nothing here meets its conditions');
        assert.equal(part({ records: { tickets: within('next_month') } }), 'Nothing here for next month');
        assert.equal(part({}), null);
    });

    it('writes a number of days as in a sentence', async () => {
        const { inSentence } = await load<Nothing>('screens/nothing.ts');
        assert.equal(inSentence({ preset: 'next_7_days' }, 'Next 7 days'), 'the next 7 days');
        assert.equal(inSentence({ preset: 'this_year' }, 'This financial year'), 'this financial year');
    });
});

describe('how long customers wait', { skip }, () => {
    it('is held against the tickets that have a target for it', async () => {
        const { isPoor } = await load<{ isPoor(wait: { count: number; aimed: number; inTime: number }): boolean }>('screens/support/ticketQueue.ts');
        assert.equal(isPoor({ count: 40, aimed: 10, inTime: 4 }), true);
        // Ten had a target and half of them made it: that the other thirty had none is no delay.
        assert.equal(isPoor({ count: 40, aimed: 10, inTime: 5 }), false);
        assert.equal(isPoor({ count: 40, aimed: 0, inTime: 0 }), false);
        assert.equal(isPoor({ count: 40, aimed: 4, inTime: 0 }), false);
    });
});
