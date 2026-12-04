import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { quoteFlagsSql, searchSql } from './opportunity.listQuery.js';

/** Form configs with the Lead Source field on its dropdown (value ≠ label for one option). */
const configs = {
    fieldsByModule: { opportunities: [{ fieldKey: 'leadSource', isDeleted: false, dropdownCategoryKey: 'shared_lead_source' }] },
    categories: [
        {
            key: 'shared_lead_source',
            options: [
                { value: 'WEB', label: 'Website Enquiry' },
                { value: 'CA', label: 'CA' },
            ],
        },
    ],
} as unknown as FormConfigsPayload;

const parts = (showNumber: boolean) => ({ configs, extra: { showNumber } });

test('an opportunity number searches by prefix only while numbers are shown', () => {
    const shown = searchSql('opp-0042', parts(true))!;
    assert.match(shown.sql, /\[o\]\.\[opportunityCode\] LIKE/);
    assert.doesNotMatch(shown.sql, /organizationName/);
    assert.deepEqual(shown.values, ['OPP-0042%']);

    // Hidden numbers: plain text search, never on the number.
    const hidden = searchSql('opp-0042', parts(false))!;
    assert.doesNotMatch(hidden.sql, /opportunityCode/);
    assert.match(hidden.sql, /\[o\]\.\[organizationName\] LIKE/);
});

test('free text matches every field the browser searched, plus the deal name; the number only when shown', () => {
    const hidden = searchSql('acme', parts(false))!;
    for (const c of ['opportunityName', 'organizationName', 'contact', 'contactNumber', 'contactEmail', 'salesStage', 'type', 'assignedTo', 'leadSource']) {
        assert.match(hidden.sql, new RegExp(`\\[o\\]\\.\\[${c}\\] LIKE`), c);
    }
    assert.match(hidden.sql, /OPENJSON\(CASE WHEN ISJSON\(\[o\]\.\[productCategoryJson\]\)/);
    assert.doesNotMatch(hidden.sql, /opportunityCode/);
    assert.match(searchSql('acme', parts(true))!.sql, /\[o\]\.\[opportunityCode\] LIKE/);
});

test('Lead Source matches by label too', () => {
    const sql = searchSql('website', parts(false))!;
    assert.ok(sql.values.includes(JSON.stringify(['WEB'])), 'the options whose label contains the text, as one JSON list');
    assert.ok(!searchSql('zzz', parts(false))!.values.some((v) => typeof v === 'string' && v.startsWith('[')));
});

test('a full phone number also matches its stored forms', () => {
    const sql = searchSql('+91 98110 12345', parts(false))!;
    assert.match(sql.sql, /\[o\]\.\[contactNumber\] IN \(/);
    assert.ok(sql.values.includes('+919811012345'));
    assert.ok(sql.values.includes('9811012345'));
});

test('LIKE wildcards in the search are escaped', () => {
    const sql = searchSql('50%_off', parts(false))!;
    assert.ok(sql.values.every((v) => v === '%50[%][_]off%'));
});

test('the picker label is the name, else the product categories, else the organization (clipped to 200)', async () => {
    const { opportunityDtoLabel, opportunityLabelCandidateSql } = await import('./opportunity.listQuery.js');
    assert.equal(opportunityDtoLabel({ opportunityName: 'Renewal', productCategory: ['Tally'], organizationName: 'ACME' }), 'Renewal');
    assert.equal(opportunityDtoLabel({ opportunityName: '', productCategory: ['Tally', 'AMC'], organizationName: 'ACME' }), 'Tally, AMC');
    assert.equal(opportunityDtoLabel({ opportunityName: '', productCategory: [], organizationName: 'ACME' }), 'ACME');
    assert.equal(opportunityDtoLabel({ opportunityName: 'x'.repeat(250), productCategory: [], organizationName: '' }).length, 200);

    // Candidates: the name, or a nameless deal's organization / first product category (confirmed in code).
    const sql = opportunityLabelCandidateSql('Tally, AMC');
    assert.match(sql.sql, /\[o\]\.\[opportunityName\] = \?/);
    assert.match(sql.sql, /\[o\]\.\[productCategoryJson\] LIKE \?/);
    assert.deepEqual(sql.values, ['Tally, AMC', 'Tally, AMC', '%Tally%']);
});

test('Quote Sent flags never put the Draft-option subquery inside an aggregate (SQL Server error 130, CRM-251)', () => {
    const sql = quoteFlagsSql(['o1', 'o2'], { id: 1, username: 'palak', role: 'Admin' } as AuthUser).sql;
    // The subquery that finds the Draft option by its rule is still there, in the per-quotation flag…
    assert.match(sql, /CASE WHEN .*NOT IN \(SELECT \[o\]\.\[value\] FROM \[dbo\]\.\[DropdownOption\]/s);
    // …and MAX only reads that flag's column.
    assert.match(sql, /MAX\(\[f\]\.\[sent\]\)/);
    assert.doesNotMatch(sql, /MAX\(CASE/);
});
