import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GST_CHECK_DIGIT_MESSAGE, GST_FORMAT_MESSAGE, GST_STATE_CODE_MESSAGE, gstCheckDigit, gstNumberProblem, isValidE164, optionalGst, optionalInstant, phone, requiredInstant } from './common.js';

const schema = z.object({ startAt: optionalInstant('Start') });
const parse = (startAt: unknown) => schema.safeParse({ startAt });
const message = (startAt: unknown) => {
    const result = parse(startAt);
    return result.success ? undefined : result.error.issues[0]?.message;
};

describe('optionalInstant', () => {
    it('accepts Z and explicit offsets, normalized to UTC', () => {
        assert.equal(parse('2026-11-25T05:00:00Z').data?.startAt, '2026-11-25T05:00:00.000Z');
        assert.equal(parse('2026-11-25T10:30:00+05:30').data?.startAt, '2026-11-25T05:00:00.000Z');
        assert.equal(parse('2026-11-25T10:30+05:30').data?.startAt, '2026-11-25T05:00:00.000Z');
        assert.equal(parse('2026-11-25T05:00:00.123Z').data?.startAt, '2026-11-25T05:00:00.123Z');
        assert.equal(parse('2026-11-25T00:00:00-05:00').data?.startAt, '2026-11-25T05:00:00.000Z');
    });

    it('refuses a wall clock without a zone', () => {
        for (const naive of ['2026-11-25T10:30', '2026-11-25T10:30:00', '2026-11-25T10:30:00.000']) {
            assert.equal(message(naive), 'Start must include a timezone (e.g. 2026-11-25T10:30:00+05:30).', naive);
        }
    });

    it('refuses values that are not a real moment', () => {
        for (const bad of ['2026-02-30T10:00:00Z', '2026-11-25T24:00:00Z', '2026-11-25T10:60Z', '2026-11-25T10:30+15:00', 'tomorrow', '2026-11-25']) {
            assert.equal(message(bad), 'Start must be a valid date and time.', bad);
        }
    });

    it('reads blank and null as missing', () => {
        assert.equal(parse('').data?.startAt, undefined);
        assert.equal(parse('   ').data?.startAt, undefined);
        assert.equal(parse(null).data?.startAt, undefined);
        assert.equal(schema.parse({}).startAt, undefined);
    });
});

describe('requiredInstant', () => {
    const required = z.object({ from: requiredInstant('from') });

    it('requires a value', () => {
        assert.equal(required.safeParse({}).error?.issues[0]?.message, 'from is required.');
        assert.equal(required.safeParse({ from: '' }).error?.issues[0]?.message, 'from is required.');
    });

    it('applies the instant rules', () => {
        assert.equal(required.parse({ from: '2026-11-25T00:00:00+05:30' }).from, '2026-11-24T18:30:00.000Z');
        assert.equal(required.safeParse({ from: '2026-11-25T00:00' }).error?.issues[0]?.message, 'from must include a timezone (e.g. 2026-11-25T10:30:00+05:30).');
    });
});

describe('phone (CRM-271)', () => {
    it('accepts a 10-digit Indian number and rejects longer or shorter ones', () => {
        assert.equal(isValidE164('+919870682342'), true);
        assert.equal(isValidE164('+9198706823422'), false);
        assert.equal(isValidE164('+91987068234'), false);
        assert.equal(isValidE164('+9118001234567'), false);
    });
    it('keeps other countries on their own lengths', () => {
        assert.equal(isValidE164('+14155552671'), true);
        assert.equal(isValidE164('+447911123456'), true);
        assert.equal(isValidE164('+971501234567'), true);
    });
    it('normalizes legacy Indian input before checking', () => {
        assert.equal(phone('Mobile').safeParse('98706 82342').data, '+919870682342');
        assert.equal(phone('Mobile').safeParse('9870682342234').success, false);
    });
});

describe('GST Number (CRM-573)', () => {
    it('accepts a valid GST Number and finds its check digit', () => {
        for (const valid of ['27AAPFU0939F1ZV', '06AFZFS3757G1Z9', '29AAGCB7383J1Z4']) {
            assert.equal(gstNumberProblem(valid), null, valid);
            assert.equal(gstCheckDigit(valid.slice(0, 14)), valid[14]);
        }
    });

    it('names the first problem: the format, then the state code, then the check digit', () => {
        assert.equal(gstNumberProblem('27AAPFU0939F1Z'), GST_FORMAT_MESSAGE);
        assert.equal(gstNumberProblem('27aapfu0939f1zv'), GST_FORMAT_MESSAGE, 'callers uppercase first');
        for (const code of ['00', '39', '50', '96', '98']) assert.equal(gstNumberProblem(`${code}AAPFU0939F1ZV`), GST_STATE_CODE_MESSAGE, code);
        assert.equal(gstNumberProblem('27AAPFU0939F1ZW'), GST_CHECK_DIGIT_MESSAGE);
        assert.equal(gstNumberProblem('27AAPFU0939F1ZV'.replace('0939', '0993')), GST_CHECK_DIGIT_MESSAGE, 'swapped digits');
    });

    it('optionalGst: blank is undefined, a value is trimmed and uppercased, a wrong one refused with its problem', () => {
        const schema = z.object({ gstNumber: optionalGst });
        assert.equal(schema.parse({ gstNumber: '  ' }).gstNumber, undefined);
        assert.equal(schema.parse({ gstNumber: null }).gstNumber, undefined);
        assert.equal(schema.parse({ gstNumber: ' 27aapfu0939f1zv ' }).gstNumber, '27AAPFU0939F1ZV');
        assert.equal(schema.safeParse({ gstNumber: '27AAPFU0939F1Z5' }).error?.issues[0]?.message, GST_CHECK_DIGIT_MESSAGE);
    });

    it('the forms check it the same way (frontend-crm/src/validations/common.ts)', () => {
        const here = path.dirname(fileURLToPath(import.meta.url));
        const code = (file: string) => {
            const text = readFileSync(file, 'utf8');
            const from = text.indexOf('const GST_STATE_CODE_REGEX');
            const to = text.indexOf('\n}\n', text.indexOf('export function gstNumberProblem'));
            assert.ok(from >= 0 && to > from, file);
            return text.slice(from, to).replace(/\/\*\*[\s\S]*?\*\/\n/g, '');
        };
        assert.equal(code(path.resolve(here, '../../../frontend-crm/src/validations/common.ts')), code(path.resolve(here, 'common.ts')));
    });
});
