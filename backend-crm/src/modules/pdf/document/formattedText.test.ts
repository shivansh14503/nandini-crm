import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formattedTextHtml, formattedTextToPlain, isFormattedText, normalizeFormattedText, plainToFormattedText, sanitizeFormattedText } from './formattedText.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { createBlock, DEFAULT_THEME, getValue, renderBlock } from './index.js';

describe('formatted text (CRM-383)', () => {
    it('tells formatted text from plain text', () => {
        assert.equal(isFormattedText('<p>Hi</p>'), true);
        assert.equal(isFormattedText('  <ul><li><p>a</p></li></ul>'), true);
        assert.equal(isFormattedText('1. Prices exclude GST.\n2. Payment'), false);
        assert.equal(isFormattedText('Price <p> list'), false);
        assert.equal(isFormattedText(null), false);
    });

    it('keeps only the allowed tags, without attributes, and drops scripts', () => {
        const html = '<p class="x" onclick="alert(1)"><b>Bold</b> <i>it</i> <span style="color:red">red</span><script>alert(1)</script></p><ul><li><p>one</p></li></ul><img src=x onerror=alert(1)><a href="javascript:x">link</a>';
        assert.equal(sanitizeFormattedText(html), '<p><strong>Bold</strong> <em>it</em> red</p><ul><li><p>one</p></li></ul>link');
    });

    it('escapes stray markup characters and keeps entities', () => {
        assert.equal(sanitizeFormattedText('<p>a < b & c &amp; d &gt; e</p>'), '<p>a &lt; b &amp; c &amp; d &gt; e</p>');
    });

    it('reads as plain text with bullets, numbers and lines', () => {
        const html = '<p><strong>Terms</strong></p><ol><li><p>Prices &amp; taxes</p></li><li><p>Delivery</p><ul><li><p>Remote</p></li></ul></li></ol><p>Thanks</p>';
        assert.equal(formattedTextToPlain(html), 'Terms\n1. Prices & taxes\n2. Delivery\n  • Remote\nThanks');
        assert.equal(formattedTextToPlain('plain\ntext'), 'plain\ntext');
    });

    it('opens plain text with its lines and stores an empty editor as nothing', () => {
        assert.equal(plainToFormattedText('a & b\nc'), '<p>a &amp; b</p><p>c</p>');
        assert.equal(plainToFormattedText(''), '');
        assert.equal(normalizeFormattedText('<p></p>'), '');
        assert.equal(normalizeFormattedText('<p><u>x</u></p>'), '<p><u>x</u></p>');
        assert.equal(normalizeFormattedText('plain'), 'plain');
    });

    it('styles paragraphs and lists for print', () => {
        assert.equal(formattedTextHtml('<p>a</p><ul><li><p>b</p></li></ul>'), '<p style="margin:0">a</p><ul style="margin:0;padding-left:5mm"><li><p style="margin:0">b</p></li></ul>');
    });

    it('prints a Terms block description with its formatting, and the same value as plain text in a field', () => {
        const block = createBlock('terms', QUOTATION_FACTORY);
        const ctx = { terms: { paymentTerms: '100% Advance', paymentTermsDescription: '<p><strong>Advance</strong></p><ul><li><p>On order</p></li></ul>', termsAndCondition: '', termsAndConditionDescription: 'Plain\nlines' } };
        const html = renderBlock(block, ctx, DEFAULT_THEME, { mode: 'pdf', assetSrc: () => null });
        assert.match(html, /<strong>Advance<\/strong>/);
        assert.match(html, /<ul style="margin:0;padding-left:5mm"><li><p style="margin:0">On order<\/p><\/li><\/ul>/);
        assert.match(html, /Plain<br>lines/);
        assert.equal(getValue(ctx, 'terms.paymentTermsDescription'), 'Advance\n• On order');
    });
});
