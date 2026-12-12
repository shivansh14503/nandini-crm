import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    activeFieldChecks,
    applyCaseChecks,
    checkInputHints,
    checksHint,
    checkTypesFor,
    fieldCheckIssue,
    fieldCheckProblems,
    rulesWithChecks,
    storedFieldChecks,
    type FieldCheck,
} from './fieldChecks.js';

const today = { today: '2026-12-12' };
const text = { label: 'Code', fieldType: 'text' };
const check = (type: FieldCheck['type'], extra: Partial<FieldCheck> = {}): FieldCheck => ({ id: type, type, enabled: true, ...extra });

describe('fieldCheckIssue (CRM-449)', () => {
    it('runs Tally Serial No defaults with the messages people know', () => {
        const checks = activeFieldChecks({ fieldKey: 'tallySerialNo', fieldType: 'text', isSystem: true });
        const tally = { label: 'Tally Serial No', fieldType: 'text' };
        assert.equal(fieldCheckIssue(tally, checks, '712345678', today), undefined);
        assert.equal(fieldCheckIssue(tally, checks, '71234A678', today), 'Tally Serial No can contain digits only.');
        assert.equal(fieldCheckIssue(tally, checks, '71234567', today), 'Tally Serial No must be exactly 9 digits (you entered 8).');
        assert.equal(fieldCheckIssue(tally, checks, '612345678', today), 'Tally Serial No must start with 7.');
        assert.equal(fieldCheckIssue(tally, checks, '', today), undefined);
    });

    it('takes a saved list over the defaults, an empty one included', () => {
        assert.deepEqual(storedFieldChecks({ fieldKey: 'tallySerialNo', fieldType: 'text', isSystem: true, validationRules: { checks: [] } }), []);
        assert.equal(storedFieldChecks({ fieldKey: 'tallySerialNo', fieldType: 'text', isSystem: false }).length, 0);
    });

    it('reads the keys that came before the list', () => {
        const checks = storedFieldChecks({ fieldKey: 'x', fieldType: 'number', validationRules: { min: 1, max: 10 } });
        assert.deepEqual(checks.map((c) => [c.type, c.value]), [['min_value', '1'], ['max_value', '10']]);
        const pattern = storedFieldChecks({ fieldKey: 'x', fieldType: 'text', validationRules: { pattern: '[A-Z]+', patternMessage: 'Capitals only.' } });
        assert.equal(fieldCheckIssue(text, pattern, 'abc', today), 'Capitals only.');
    });

    it('checks text', () => {
        assert.equal(fieldCheckIssue(text, [check('starts_with', { values: ['AB', 'CD'] })], 'XY1', today), 'Code must start with AB or CD.');
        assert.equal(fieldCheckIssue(text, [check('starts_with', { values: ['ab'] })], 'AB1', today), undefined);
        assert.equal(fieldCheckIssue(text, [check('ends_with', { values: ['.com'] })], 'a.in', today), 'Code must end with .com.');
        assert.equal(fieldCheckIssue(text, [check('not_one_of', { values: ['NA', 'test'] })], 'na', today), 'Code can\'t be "NA" or "test".');
        assert.equal(fieldCheckIssue(text, [check('min_length', { value: '3' })], 'ab', today), 'Code must have at least 3 characters.');
        assert.equal(fieldCheckIssue(text, [check('allowed_chars', { value: 'no_spaces' })], 'a b', today), "Code can't contain spaces.");
        assert.equal(fieldCheckIssue(text, [check('contains', { value: '-' })], 'ab', today), 'Code must contain "-".');
        assert.equal(fieldCheckIssue(text, [check('max_length', { value: '2', message: 'Too long!' })], 'abc', today), 'Too long!');
        assert.equal(fieldCheckIssue(text, [check('max_length', { value: '2', enabled: false })], 'abc', today), undefined);
    });

    it('checks numbers, dates, emails, phones and selections', () => {
        const n = { label: 'Discount', fieldType: 'number' };
        assert.equal(fieldCheckIssue(n, [check('max_value', { value: '40' })], '41', today), 'Discount must be at most 40.');
        assert.equal(fieldCheckIssue(n, [check('max_decimals', { value: '1' })], '2.25', today), 'Discount can have at most 1 decimal.');
        assert.equal(fieldCheckIssue(n, [check('whole_number')], 3, today), undefined);
        const d = { label: 'Follow-up', fieldType: 'date' };
        assert.equal(fieldCheckIssue(d, [check('within_days', { value: '90' })], '2027-06-01', today), 'Follow-up must be within 90 days of today.');
        assert.equal(fieldCheckIssue(d, [check('not_future')], '2026-12-13', today), 'Follow-up cannot be in the future.');
        assert.equal(fieldCheckIssue(d, [check('date_min', { value: '2026-01-01' })], '2025-12-31T10:00', today), 'Follow-up cannot be before 2026-01-01.');
        const e = { label: 'Email', fieldType: 'email' };
        assert.equal(fieldCheckIssue(e, [check('email_blocked_domains', { values: ['gmail.com'] })], [{ email: 'a@GMAIL.com' }], today), "Email can't be a gmail.com address.");
        assert.equal(fieldCheckIssue(e, [check('email_domains', { values: ['acme.in'] })], 'a@mail.acme.in', today), undefined);
        const p = { label: 'Mobile', fieldType: 'phone' };
        assert.equal(fieldCheckIssue(p, [check('phone_countries', { values: ['+91'] })], '+14155550100', today), 'Mobile must be a +91 number.');
        const m = { label: 'Regions', fieldType: 'multiselect' };
        assert.equal(fieldCheckIssue(m, [check('max_selections', { value: '2' })], ['a', 'b', 'c'], today), 'Pick at most 2 for Regions.');
    });
});

describe('case and input hints', () => {
    it('converts instead of refusing', () => {
        assert.equal(applyCaseChecks([check('case', { value: 'title' })], 'mR. rAVI kumar-singh'), 'Mr. Ravi Kumar-Singh');
        assert.equal(applyCaseChecks([check('case', { value: 'upper' })], 'abc'), 'ABC');
        assert.equal(applyCaseChecks([], 'abc'), 'abc');
    });

    it('writes the input hint', () => {
        assert.equal(checksHint(activeFieldChecks({ fieldKey: 'tallySerialNo', fieldType: 'text', isSystem: true })), '9 digits, starts with 7');
        assert.equal(checksHint([check('allowed_chars', { value: 'digits' })]), 'Digits only');
        assert.equal(checksHint([]), undefined);
    });

    it('caps typing at the shortest maximum', () => {
        assert.deepEqual(checkInputHints([check('exact_length', { value: '9' }), check('allowed_chars', { value: 'digits' })]), { maxLength: 9, digitsOnly: true });
    });
});

describe('fieldCheckProblems', () => {
    it('refuses checks a field type does not offer, bad values and impossible limits', () => {
        assert.match(fieldCheckProblems('textarea', [check('max_length', { value: '10' })])[0].message, /not offered/);
        assert.match(fieldCheckProblems('text', [check('min_length', { value: '0' })])[0].message, /whole number/);
        assert.match(fieldCheckProblems('text', [check('min_length', { value: '5' }), { ...check('max_length', { value: '3' }), id: 'b' }])[0].message, /more than the maximum/);
        assert.match(fieldCheckProblems('text', [check('pattern', { value: '(a+)+', message: 'x' })])[0].message, /not allowed/);
        assert.match(fieldCheckProblems('text', [check('pattern', { value: '[A-Z]+' })])[0].message, /write the message/);
        assert.deepEqual(fieldCheckProblems('text', [check('pattern', { value: '[A-Z]+', message: 'Capitals.' })]), []);
    });

    it('offers no maximum length on long text', () => {
        assert.ok(!checkTypesFor('textarea').includes('max_length'));
        assert.deepEqual(checkTypesFor('select'), []);
    });

    it('stores the list without the old keys, keeping a record link module', () => {
        assert.deepEqual(rulesWithChecks({ linkModule: 'leads', minLength: 2 }, []), { linkModule: 'leads', checks: [] });
    });
});
