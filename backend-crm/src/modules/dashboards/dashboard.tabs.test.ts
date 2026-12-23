import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { builtInWidget, builtInWidgetsFor } from './dashboard.builtins.js';
import { MAX_WIDGETS, STARTER_DASHBOARD_ID, widgetsSchema, type Widget } from './dashboard.definition.js';
import { isBuiltInBoard, TAB_WIDGETS } from './dashboard.tabs.js';
import { screensFor } from './screens/screen.registry.js';
import { SCREEN_KEYS, type ScreenKey } from './screens/screen.types.js';

/** The built-in tabs as boards (dashlets, 2026-12-23): what everybody starts with, and that it is open to whoever has the tab. */

const keyOf = ({ source }: Widget) => {
    assert.ok(source.kind === 'builtin');
    return source.widgetKey;
};

describe('the built-in tabs', () => {
    afterEach(() => setSnapshotForTests(null));

    const MODULES = ['leads', 'opportunities', 'quotations', 'activities', 'tickets', 'contracts'];
    /** Every way a role can see one or two of the modules, and all of them. */
    const ROLES = ['own', 'group', 'all'].flatMap((view) => [
        ...MODULES.flatMap((one) => MODULES.filter((other) => other >= one).map((other) => ({ name: `${view} ${one} ${other}`, adminPanel: false, permissions: { [one]: { view }, [other]: { view } } }))),
        { name: `${view} everything`, adminPanel: false, permissions: Object.fromEntries(MODULES.map((module) => [module, { view }])) },
    ]);
    const tabsOf = (role: string): ScreenKey[] => screensFor({ role }).map(({ key }) => key);
    const usable = (role: string) => new Set(builtInWidgetsFor({ role }, { approvals: false }).map(({ key }) => key));

    it('are boards somebody could have saved as they are', () => {
        assert.deepEqual(Object.keys(TAB_WIDGETS).sort(), [...SCREEN_KEYS].sort());
        for (const key of SCREEN_KEYS) {
            const widgets = TAB_WIDGETS[key];
            assert.ok(widgets.length > 0 && widgets.length <= MAX_WIDGETS, key);
            // Ids are unique, the first stands under nothing, and nothing in them is changed by reading them.
            assert.deepEqual(widgetsSchema.parse(widgets), widgets, key);
            widgets.forEach((widget, i) => {
                assert.ok(builtInWidget(keyOf(widget)), `${key}: ${widget.id}`);
                assert.equal(widget.locked, false, 'nobody’s tab is locked');
                if (widget.under) assert.equal(widget.size, widgets[i - 1].size, `${widget.id} is as wide as the column it stands in`);
            });
        }
    });

    it('show each widget once, on one tab', () => {
        const keys = Object.values(TAB_WIDGETS).flat().map(keyOf);
        assert.equal(new Set(keys).size, keys.length);
        assert.equal(new Set(Object.values(TAB_WIDGETS).flat().map(({ id }) => id)).size, keys.length);
    });

    it('have something for every role that opens them, first of all what stands on top', () => {
        setSnapshotForTests(ROLES);
        for (const { name } of ROLES) for (const tab of tabsOf(name)) assert.ok(usable(name).has(keyOf(TAB_WIDGETS[tab][0])), `${name}: ${tab} has no top`);
        for (const tab of SCREEN_KEYS) for (const widget of TAB_WIDGETS[tab]) assert.ok(usable('all everything').has(keyOf(widget)), `${keyOf(widget)} is open to nobody`);
    });

    it('lend a widget only to a role that opens the tab it is read from', () => {
        setSnapshotForTests(ROLES);
        for (const { name } of ROLES) {
            const open = tabsOf(name);
            for (const tab of SCREEN_KEYS) for (const widget of TAB_WIDGETS[tab]) assert.ok(open.includes(tab) || !usable(name).has(keyOf(widget)), `${name} may add ${keyOf(widget)} but doesn't open ${tab}`);
        }
    });

    it('are arranged for oneself, as the standard reports are; a saved dashboard is not built in', () => {
        for (const id of [...SCREEN_KEYS, STARTER_DASHBOARD_ID]) assert.equal(isBuiltInBoard(id), true, id);
        for (const id of ['', 'Today', '06045186-23ab-438d-8449-55db5e893a2a']) assert.equal(isBuiltInBoard(id), false, id);
    });
});
