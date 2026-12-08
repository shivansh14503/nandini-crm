import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quotationAmountExpr, quotationSearchSql, rupeeFactorSql } from './quotation.listQuery.js';

const parts = (shown: string[]) => ({ extra: { shownNumbers: new Set(shown) } });

test('a quotation number searches by prefix only while numbers are shown', () => {
    const sql = quotationSearchSql('qt-0042', parts(['quotation']))!;
    assert.match(sql.sql, /\[q\]\.\[quotationCode\] LIKE/);
    assert.doesNotMatch(sql.sql, /quotationSubject/);
    assert.deepEqual(sql.values, ['QT-0042%']);
    // Hidden numbers: plain text search, never on the number.
    const hidden = quotationSearchSql('qt-0042', parts([]))!;
    assert.match(hidden.sql, /quotationSubject/);
    assert.doesNotMatch(hidden.sql, /quotationCode/);
});

test('free text matches subject, organization and contact (not the retired title fields); numbers only when shown', () => {
    const hidden = quotationSearchSql('acme', parts([]))!;
    for (const c of ['quotationTitle', 'opportunity']) assert.doesNotMatch(hidden.sql, new RegExp(`\\[q\\]\\.\\[${c}\\] LIKE`));
    for (const c of ['quotationSubject', 'organizationName', 'contact']) assert.match(hidden.sql, new RegExp(`\\[q\\]\\.\\[${c}\\] LIKE`));
    assert.doesNotMatch(hidden.sql, /quotationCode/);
    assert.doesNotMatch(hidden.sql, /Opportunity\]/);
    // Product Category (copied from the opportunity, CRM-190) element by element.
    assert.match(hidden.sql, /OPENJSON\(CASE WHEN ISJSON\(\[q\]\.\[productCategoryJson\]\)/);

    const shown = quotationSearchSql('acme', parts(['quotation', 'opportunity']))!;
    assert.match(shown.sql, /\[q\]\.\[quotationCode\] LIKE/);
    assert.match(shown.sql, /EXISTS \(SELECT 1 FROM \[dbo\]\.\[Opportunity\] AS \[qo\] WHERE \[qo\]\.\[id\] = \[q\]\.\[opportunityId\] AND \[qo\]\.\[opportunityCode\] LIKE/);
});

test('LIKE wildcards in the search are escaped', () => {
    const sql = quotationSearchSql('50%_off', parts([]))!;
    assert.ok(sql.values.every((v) => v === '%50[%][_]off%'));
});

test('scorecard totals count each quotation in rupees at its saved rate (CRM-292)', () => {
    assert.match(rupeeFactorSql.sql, /CASE WHEN \[q\]\.\[currency\] = \? THEN CAST\(1 AS DECIMAL\(18, 6\)\) ELSE \[q\]\.\[exchangeRate\] END/);
    assert.deepEqual(rupeeFactorSql.values, ['INR']);
    const grand = quotationAmountExpr('builtin.grandTotal')!;
    assert.match(grand.sql, /^\(\[q\]\.\[grandTotal\] \* \(CASE WHEN/);
    const plusTax = quotationAmountExpr('builtin.subtotalPlusTax')!;
    assert.match(plusTax.sql, /ISNULL\(\[q\]\.\[subtotal\], 0\) \+ ISNULL\(\[q\]\.\[totalTax\], 0\)\) \* \(CASE WHEN/);
    assert.equal(quotationAmountExpr('builtin.noSuchTotal'), null);
});
