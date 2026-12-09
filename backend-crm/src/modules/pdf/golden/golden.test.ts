import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffGolden, goldenHashes, loadGoldenTemplates, readExpected, renderGoldenOutputs } from './golden.js';

/**
 * Golden render tests (CRM-365): every stored template in golden/templates and every system template, rendered against
 * the fixed records in golden.ts, must print exactly as recorded in golden/expected.json. See golden.ts for how to dump
 * the outputs and diff them, and how to accept an intended change (--update).
 */

describe('PDF golden renders', () => {
    const outputs = renderGoldenOutputs();

    it('renders every template the same way twice (no clock, random id or map order leaks into the output)', () => {
        assert.deepEqual(goldenHashes(renderGoldenOutputs()), goldenHashes(outputs));
    });

    it('covers every stored fixture and system template', () => {
        const names = new Set(outputs.map((o) => o.key.split('/')[0]));
        for (const template of loadGoldenTemplates()) assert.ok(names.has(template.name), template.name);
    });

    it('prints every template exactly as recorded in golden/expected.json', () => {
        const { changed, missing, extra } = diffGolden(goldenHashes(outputs), readExpected());
        const lines = [
            ...changed.map((k) => `  changed  ${k}`),
            ...missing.map((k) => `  missing  ${k} (in expected.json, no longer rendered)`),
            ...extra.map((k) => `  new      ${k} (not in expected.json)`),
        ];
        assert.equal(
            lines.length,
            0,
            `PDF output differs from the golden corpus:\n${lines.join('\n')}\n` +
                'If this is unintended, fix the change. If it is intended: `npm run pdf:golden -- --dump <dir>` here and at main, diff ' +
                'the two folders, then `npm run pdf:golden -- --update` and commit expected.json with the change.',
        );
    });
});
