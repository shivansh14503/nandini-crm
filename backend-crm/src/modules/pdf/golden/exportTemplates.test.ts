import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { documentSchema, savedItemContentSchema } from '../document/index.js';
import { scrambleText, toCorpusFiles } from './exportTemplates.js';
import { TEMPLATES_DIR } from './golden.js';

const storedJson = readFileSync(path.join(TEMPLATES_DIR, 'synthetic-every-block.json'), 'utf8');
const stored = JSON.parse(storedJson) as { document: { theme: Record<string, unknown>; body: { columns: { blocks: unknown[] }[] }[] } };
const documentJson = JSON.stringify(stored.document);
const savedJson = JSON.stringify({ kind: 'block', block: stored.document.body[0].columns[0].blocks[0] });

describe('pdf:export-templates corpus files', () => {
    it('keeps the shape of typed text but none of its words', () => {
        assert.equal(scrambleText('Rs. 5,000 only — ₹'), 'Xx. 0,000 xxxx — ₹');
    });

    it('blanks out typed words and filled-in company details, and the result is still a valid template', () => {
        const [file] = toCorpusFiles([{ name: 'Acme Quote', documentJson }], []);
        assert.equal(file.fileName, 'user-template-template-1.json');
        const out = JSON.parse(file.json) as { name: string; kind: string; document: { theme: Record<string, unknown> } };
        assert.equal(out.name, 'Template 1');
        assert.equal(out.kind, 'template');
        assert.doesNotMatch(file.json, /Nandini/);
        // Filled company details get a neutral value; empty ones stay empty (hide-when-empty paths unchanged).
        for (const [field, value] of Object.entries(stored.document.theme)) {
            if (!field.startsWith('company')) continue;
            if (value) assert.notEqual(out.document.theme[field], value, field);
            else assert.equal(out.document.theme[field], value, field);
        }
        // Merge fields, colours and settings are kept.
        assert.equal((file.json.match(/"path":/g) ?? []).length, (documentJson.match(/"path":/g) ?? []).length);
        documentSchema.parse(out.document);
    });

    it('exports saved items and keeps the words with keepText', () => {
        const files = toCorpusFiles([{ name: 'Acme Quote', documentJson }], [{ name: 'Acme Quote', contentJson: savedJson }], { keepText: true });
        assert.deepEqual(
            files.map((f) => f.fileName),
            ['user-template-acme-quote.json', 'user-saved-acme-quote.json'],
        );
        const template = JSON.parse(files[0].json) as { document: unknown };
        assert.deepEqual(template.document, stored.document);
        savedItemContentSchema.parse((JSON.parse(files[1].json) as { content: unknown }).content);
    });

    it('never gives two files the same name', () => {
        const files = toCorpusFiles(
            [
                { name: 'Quote', documentJson },
                { name: 'Quote', documentJson },
            ],
            [],
            { keepText: true },
        );
        assert.deepEqual(
            files.map((f) => f.fileName),
            ['user-template-quote.json', 'user-template-quote-2.json'],
        );
    });
});
