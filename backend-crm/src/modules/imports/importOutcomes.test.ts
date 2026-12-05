import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultRulesFor } from '../duplicates/core/rules.js';
import { DuplicateError } from '../duplicates/duplicate.errors.js';
import type { DuplicateHit, DuplicateMatchDto } from '../duplicates/duplicate.types.js';
import { HttpError } from '../../utils/httpError.js';
import { describeError, duplicateReasons, failedRowOutcome } from './import.processor.js';
import { importBodySchema } from './import.service.js';

/** DAT-01 PR B: an import row's outcome when a duplicate rule refuses it, and how a failed row explains it. */

const match = (extra: Partial<DuplicateMatchDto>): DuplicateMatchDto => ({
    ref: 'r'.repeat(22),
    ruleId: 'contacts.mobile',
    ruleLabel: 'Same mobile number',
    action: 'warn',
    acknowledged: false,
    field: 'mobile',
    fieldLabel: 'Mobile',
    method: 'phone',
    value: '+919811234567',
    module: 'contacts',
    matchedField: 'mobile',
    matchKind: 'exact',
    visible: true,
    id: 'c1',
    code: 'CON-12',
    name: 'Ravi',
    ...extra,
});

const hitOf = (action: 'block' | 'warn') => ({ rule: { ...defaultRulesFor('contacts')[0], action } }) as unknown as DuplicateHit;

const duplicateError = (code: 'DUPLICATE_RECORD' | 'DUPLICATE_WARNING', actions: ('block' | 'warn')[], matches: DuplicateMatchDto[]) =>
    new DuplicateError('A contact with mobile +919811234567 already exists (CON-12 · Ravi).', code, [{ message: 'A contact with mobile +919811234567 already exists (CON-12 · Ravi).', path: ['mobile'] }], { ackToken: null, expiresAt: null, matches, moreCount: 0 }, actions.map(hitOf));

describe('import row outcomes (DAT-01 PR B)', () => {
    it('skips a row only Warn rules refused; a Block rule or any other error fails it', () => {
        assert.equal(failedRowOutcome(duplicateError('DUPLICATE_WARNING', ['warn', 'warn'], [match({})])), 'skipped_duplicate');
        assert.equal(failedRowOutcome(duplicateError('DUPLICATE_RECORD', ['block', 'warn'], [match({ action: 'block' })])), 'failed');
        assert.equal(failedRowOutcome(HttpError.conflict('A record with these details already exists.')), 'failed');
        assert.equal(failedRowOutcome(new Error('x')), 'failed');
    });

    it('names each refusing match: its number, else its name, else "a record you can\'t open"', () => {
        assert.deepEqual(
            duplicateReasons([
                match({}),
                match({ code: null, name: 'Acme', fieldLabel: 'Organization name', action: 'block' }),
                match({ visible: false, id: undefined, code: undefined, name: undefined, fieldLabel: 'Email' }),
                match({ acknowledged: true, code: 'CON-99' }),
                match({ action: 'allow', code: 'CON-98' }),
            ]),
            ['Duplicate of CON-12 (Mobile)', 'Duplicate of "Acme" (Organization name)', "Duplicate of a record you can't open (Email)"],
        );
    });

    it("appends the duplicate reasons to a failed row's errors", () => {
        const err = duplicateError('DUPLICATE_RECORD', ['block'], [match({ action: 'block' })]);
        assert.deepEqual(describeError(err), ['A contact with mobile +919811234567 already exists (CON-12 · Ravi).', 'Duplicate of CON-12 (Mobile)']);
        assert.deepEqual(describeError(HttpError.badRequest('Bad row')), ['Bad row']);
    });

    it('the request body takes duplicates.onWarn, "skip" by default', () => {
        const rows = [{ rowNumber: 2, values: { name: 'A' } }];
        assert.deepEqual(importBodySchema.parse({ rows }).duplicates, { onWarn: 'skip' });
        assert.deepEqual(importBodySchema.parse({ rows, duplicates: {} }).duplicates, { onWarn: 'skip' });
        assert.deepEqual(importBodySchema.parse({ rows, duplicates: { onWarn: 'create' } }).duplicates, { onWarn: 'create' });
        assert.equal(importBodySchema.safeParse({ rows, duplicates: { onWarn: 'update' } }).success, false);
    });
});

describe('update import body (DAT-04 PR B)', () => {
    it('takes a match key, defaults addUnmatched to off, and refuses keys a module lacks or "Add it anyway"', async () => {
        const { assertImportMatch } = await import('./import.service.js');
        const body = importBodySchema.parse({ rows: [{ rowNumber: 2, values: { recordNumber: 'LD-1' } }], match: { by: 'number' } });
        assert.deepEqual(body.match, { by: 'number', addUnmatched: false });
        assert.doesNotThrow(() => assertImportMatch('leads', body));
        assert.throws(() => assertImportMatch('quotations', body), (err: unknown) => err instanceof HttpError && err.code === 'IMPORT_MATCH_UNSUPPORTED');
        assert.throws(() => assertImportMatch('products', { ...body, match: { by: 'email', addUnmatched: false } }), (err: unknown) => err instanceof HttpError && err.code === 'IMPORT_MATCH_UNSUPPORTED');
        assert.throws(() => assertImportMatch('leads', { ...body, duplicates: { onWarn: 'create' } }), (err: unknown) => err instanceof HttpError && err.code === 'IMPORT_MATCH_MODE');
        assert.throws(() => importBodySchema.parse({ rows: [{ rowNumber: 2, values: {} }], match: { by: 'gst' } }));
    });
});
