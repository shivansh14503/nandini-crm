import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reportDefinitionSchema } from '../reports/report.definition.js';
import { PLAIN_WIDGET, widgetSchema, type Widget } from './dashboard.definition.js';
import { sealed, unsealed } from './dashboard.sealed.js';

/** What a viewer is told of a dashlet they can't open, and that nothing of it is lost when they save the board it is on. */

const conditions = { match: 'all' as const, conditions: [{ field: 'organizationName', op: 'contains' as const, value: 'Saumyak' }] };
const own: Widget = { ...PLAIN_WIDGET, id: 'own', view: 'list', title: 'Theirs', source: { kind: 'own', module: 'opportunities', definition: reportDefinitionSchema.parse({ kind: 'table', columns: ['organizationName'], conditions }) } };
const builtin: Widget = { ...PLAIN_WIDGET, id: 'push', view: 'list', source: { kind: 'builtin', widgetKey: 'deals-to-push' }, options: { parts: ['quiet'], measure: null, conditions: { opportunities: conditions }, columns: {} } };
const report: Widget = { ...PLAIN_WIDGET, id: 'report', view: 'chart', source: { kind: 'saved', reportId: 'r1' } };
/** As it comes back from the page. */
const back = (widget: Widget, part: Partial<Widget> = {}): Widget => widgetSchema.parse(JSON.parse(JSON.stringify({ ...sealed(widget), builtin: null, report: null, ...part })));
const everything = () => true;

describe('a dashlet its viewer can’t open', () => {
    it('goes out without what it was set to', () => {
        assert.doesNotMatch(JSON.stringify([own, builtin].map(sealed)), /Saumyak|quiet/);
        const { source, title } = sealed(own);
        assert.equal(source.kind === 'own' && source.module, 'opportunities');
        assert.equal(title, 'Theirs');
        assert.deepEqual(sealed(report), report);
    });

    it('is put back as it was when the board comes back, where its viewer put it', () => {
        const next = [back(builtin, { size: 'large', under: true }), back(own, { size: 'small' }), back(report)];
        assert.deepEqual(unsealed(next, [own, builtin, report], everything), [{ ...builtin, size: 'large', under: true }, { ...own, size: 'small' }, report]);
    });

    it('is what its viewer made of it once they pointed it at something else', () => {
        const other = back(own, { source: { kind: 'saved', reportId: 'r2' } });
        assert.deepEqual(unsealed([other], [own], everything), [other]);
    });

    it('leaves the dashlets alone that are open to them', () => {
        const mine = { ...own, id: 'mine' };
        const emptied: Widget = { ...builtin, options: null };
        assert.deepEqual(unsealed([mine, emptied], [mine, builtin], () => false), [mine, emptied]);
    });
});
