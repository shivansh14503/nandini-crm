import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildFieldRegistry } from '../fieldRegistry.js';
import type { PdfModule } from '../pdf.types.js';
import { SYSTEM_TEMPLATES } from '../systemTemplates/index.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, createBlock, createSection, paletteRef, preflight, preflightPartAt, registryRefsOf, type PdfDocument } from './index.js';

const refsOf = (module: PdfModule) => registryRefsOf(buildFieldRegistry(module, { record: [], product: [] }));
const refs = refsOf('QUOTATION');
const docWith = (...sections: PdfDocument['body']): PdfDocument => ({ ...blankDocument(QUOTATION_FACTORY), body: sections });

describe('PDF template preflight', () => {
    it('finds nothing wrong in the system templates', () => {
        for (const template of SYSTEM_TEMPLATES) assert.deepEqual(preflight(template.build(), refsOf(template.module)), [], template.key);
    });

    it('lists the server-side errors first, each with the block it is about', () => {
        const field = createBlock('field', QUOTATION_FACTORY);
        field.props.path = 'quotation.nope';
        const inner = createBlock('columns', QUOTATION_FACTORY);
        inner.props.columns[0].blocks.push(field);
        const doc = docWith(createSection([100], [[createBlock('lineItems', QUOTATION_FACTORY), inner]]));
        const issues = preflight(doc, refs, [{ path: ['body', 0, 'columns', 0, 'blocks', 0, 'showWhen'], message: 'Show / hide rule: incomplete.' }]);
        assert.deepEqual(
            issues.map((i) => [i.severity, i.part?.id]),
            [
                ['error', field.id],
                ['error', doc.body[0].columns[0].blocks[0].id],
            ],
        );
        assert.deepEqual(preflightPartAt(doc, ['body', 0]), { kind: 'section', id: doc.body[0].id, name: 'Section 1' });
        assert.equal(preflightPartAt(doc, ['body', 7]), undefined);
    });

    it('warns about parts that print nothing, widths over 100% and removed brand colours', () => {
        const details = createBlock('detailsList', QUOTATION_FACTORY);
        details.props.rows = [];
        const table = createBlock('table', QUOTATION_FACTORY);
        table.props.columns = [{ id: 'a', widthPct: 70 }, { id: 'b', widthPct: 50, style: { background: paletteRef('gone') } }];
        const text = createBlock('text', QUOTATION_FACTORY);
        text.props.content = { type: 'doc', content: [{ type: 'paragraph' }] };
        const doc = docWith(createSection([100], [[details, table, text]]), createSection([50, 50], [[], []]));
        const messages = preflight(doc, refs).map((i) => `${i.severity}: ${i.message}`);
        assert.deepEqual(messages, [
            'warning: Has no rows.',
            'warning: Its column widths add up to 120%: more than the table.',
            'warning: Uses a brand colour that was removed: it prints without that colour.',
            'warning: Has no text.',
            'warning: Empty section: it prints only its spacing.',
            'warning: No line items table: the record’s line items are not printed.',
        ]);
        assert.match(preflight(docWith(), refs)[0].message, /^The body is empty/);
        const marked = docWith(createSection([100], [[createBlock('lineItems', QUOTATION_FACTORY)]]));
        marked.theme.watermark = { text: '', opacityPct: 10, sizePt: 96, angle: 35 };
        assert.deepEqual(preflight(marked, refs).map((i) => i.message), ['The watermark has no text: it does not print.']);
    });
});
