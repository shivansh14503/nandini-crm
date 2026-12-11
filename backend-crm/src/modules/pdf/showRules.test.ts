import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildFieldRegistry } from './fieldRegistry.js';
import { blankDocument, createBlock, createSection, renderDocument, renderSection, showRulesInBlock, showRulesInSection, showRulesOf, DEFAULT_THEME, type RenderContext, type RenderOptions, type ShowRule } from './document/index.js';
import type { PdfContext } from './pdf.types.js';
import { showRuleEvaluator, showRuleIssues } from './showRules.js';
import { QUOTATION_FACTORY } from './systemTemplates/types.js';

const registry = buildFieldRegistry('QUOTATION', { record: [], product: [] });
const context = {
    quotation: { code: 'QT-1', validUntil: '05 Dec 2026', otherRef: '', currency: 'USD ($) · US Dollar' },
    totals: { grandTotalFormatted: '₹1,20,000.00' },
    raw: { 'quotation.validUntil': { kind: 'date', value: '2026-12-05' } },
} as unknown as PdfContext;
const shows = showRuleEvaluator(context, registry.fields, '2026-11-20');
const rule = (action: ShowRule['action'], ...conditions: ShowRule['when']['conditions']): ShowRule => ({ action, when: { match: 'all', conditions } });
const pdf: RenderOptions = { mode: 'pdf', assetSrc: () => null, shows };
const print = (section: ReturnType<typeof createSection>, opts: RenderOptions = pdf) => renderSection(section, context as unknown as RenderContext, DEFAULT_THEME, opts);

const field = (path: string, showWhen?: ShowRule) => {
    const block = createBlock('field', QUOTATION_FACTORY);
    Object.assign(block.props, { path, label: path, showLabel: false });
    return { ...block, showWhen };
};

describe('PDF show / hide rules', () => {
    it('reads text as printed, numbers without their symbol and dates from the raw day', () => {
        assert.equal(shows(rule('show', { field: 'quotation.currency', op: 'contains', value: 'usd' })), true);
        assert.equal(shows(rule('show', { field: 'totals.grandTotalFormatted', op: 'gte', value: '100000' })), true);
        assert.equal(shows(rule('show', { field: 'totals.grandTotalFormatted', op: 'lt', value: '100000' })), false);
        assert.equal(shows(rule('show', { field: 'quotation.validUntil', op: 'within_next_days', value: '30' })), true);
        assert.equal(shows(rule('show', { field: 'quotation.validUntil', op: 'within_next_days', value: '7' })), false);
        assert.equal(shows(rule('hide', { field: 'quotation.otherRef', op: 'empty' })), false);
        assert.equal(shows(rule('show', { field: 'quotation.otherRef', op: 'empty' }, { match: 'any', conditions: [{ field: 'quotation.code', op: 'equals', value: 'nope' }, { field: 'quotation.code', op: 'contains', value: 'QT' }] })), true);
    });

    it('leaves a ruled-out block or section out of the PDF, and draws it in the builder', () => {
        const never = rule('show', { field: 'quotation.code', op: 'equals', value: 'other' });
        const section = createSection([100], [[field('quotation.code'), field('quotation.currency', never)]]);
        const html = print(section);
        assert.match(html, /QT-1/);
        assert.doesNotMatch(html, /US Dollar/);
        assert.match(print(section, { ...pdf, mode: 'editor' }), /US Dollar/);
        assert.equal(print({ ...section, showWhen: never }), '');
        assert.notEqual(print({ ...section, showWhen: rule('hide') }), '', 'a rule without conditions does nothing');
    });

    it('drops a ruled-out table row and column', () => {
        const table = createBlock('table', QUOTATION_FACTORY);
        const never = rule('hide', { field: 'quotation.code', op: 'not_empty' });
        const text = (value: string) => ({ id: `p-${value}`, kind: 'text' as const, text: value, placement: 'inline' as const, sizePct: 100, bold: false, italic: false });
        table.props.columns = [{ id: 'c1' }, { id: 'c2', showWhen: never }, { id: 'c3' }];
        table.props.head = [];
        table.props.foot = [];
        table.props.body = [
            { id: 'r1', cells: [{ id: 'a', parts: [text('A1')] }, { id: 'b', parts: [text('B1')] }, { id: 'c', parts: [text('C1')] }] },
            { id: 'r2', cells: [{ id: 'd', parts: [text('A2')], colSpan: 2 }, { id: 'e', parts: [text('C2')] }] },
            { id: 'r3', showWhen: never, cells: [{ id: 'f', parts: [text('A3')] }, { id: 'g', parts: [text('B3')] }, { id: 'h', parts: [text('C3')] }] },
        ];
        const html = print(createSection([100], [[table]]));
        assert.match(html, /A1/);
        assert.match(html, /C1/);
        assert.doesNotMatch(html, /B1|A3|colspan/);
        assert.match(html, /A2/);
        assert.equal(showRulesInBlock(table).length, 2);
    });

    it('reports conditions the registry cannot test', () => {
        const bad = field('quotation.code', rule('show', { field: 'quotation.nope', op: 'equals', value: 'x' }, { field: 'quotation.code', op: 'gt', value: '1' }, { field: 'quotation.code', op: 'equals', value: 'ok' }));
        const section = createSection([100], [[bad]]);
        const issues = showRuleIssues(showRulesInSection(section, ['body', 0]), registry.fields);
        assert.equal(issues.length, 2);
        assert.deepEqual(issues[0].path, ['body', 0, 'columns', 0, 'blocks', 0, 'showWhen', 'when', 'conditions', 0]);
        assert.match(issues[0].message, /^Show \/ hide rule: /);
    });

    it('prints the watermark on PDF pages only, and only when its rule lets it', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        doc.theme.watermark = { text: 'DRAFT <1>', opacityPct: 10, sizePt: 110, angle: 35 };
        const body = (opts: RenderOptions) => renderDocument(doc, context as unknown as RenderContext, opts).body;
        assert.match(body(pdf), /position:fixed;[^"]*z-index:1000"><div style="[^"]*font-size:110pt;color:#[0-9a-f]{6};opacity:0\.1;transform:rotate\(-35deg\)">DRAFT &lt;1&gt;<\/div>/);
        assert.doesNotMatch(body({ ...pdf, mode: 'editor' }), /DRAFT/);
        doc.theme.watermark.showWhen = rule('hide', { field: 'quotation.currency', op: 'contains', value: 'usd' });
        assert.doesNotMatch(body(pdf), /DRAFT/);
        assert.deepEqual(showRulesOf(doc).map((entry) => entry.path), [['theme', 'watermark']]);
    });
});
