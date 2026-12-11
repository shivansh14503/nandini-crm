import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { documentSchema, preflight } from '../document/index.js';
import { buildFieldRegistry } from '../fieldRegistry.js';
import { assertDocumentValid, registryRefs } from '../pdfTemplate.service.js';
import { STARTER_TEMPLATES, SYSTEM_TEMPLATES, startersFor } from './index.js';

const REGISTRY = buildFieldRegistry('QUOTATION', { record: [], product: [] });

describe('starter gallery (CRM-432)', () => {
    it('has unique keys and names, apart from the system templates', () => {
        const keys = [...SYSTEM_TEMPLATES, ...STARTER_TEMPLATES].map((t) => t.key);
        const names = [...SYSTEM_TEMPLATES, ...STARTER_TEMPLATES].map((t) => t.name);
        assert.equal(new Set(keys).size, keys.length);
        assert.equal(new Set(names).size, names.length);
        assert.deepEqual(
            startersFor('QUOTATION').map((t) => t.key),
            ['quotation-tax-invoice', 'quotation-proforma', 'quotation-export', 'quotation-service', 'quotation-amc'],
        );
    });

    for (const starter of STARTER_TEMPLATES) {
        it(`${starter.name} is a valid document with known fields and no Check warnings`, () => {
            const doc = documentSchema.parse(JSON.parse(JSON.stringify(starter.build())));
            assert.doesNotThrow(() => assertDocumentValid(doc, REGISTRY));
            assert.deepEqual(
                preflight(doc, registryRefs(REGISTRY)).map((issue) => issue.message),
                [],
            );
        });
    }

    it('builds fresh ids on every call', () => {
        const [first, second] = [STARTER_TEMPLATES[0].build(), STARTER_TEMPLATES[0].build()];
        assert.notEqual(first.body[0].id, second.body[0].id);
    });
});
