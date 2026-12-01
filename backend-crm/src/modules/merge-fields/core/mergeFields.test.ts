import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_DISPLAY_FORMATS, type DisplayFormats } from '../../company-formats/core/displayFormats.js';
import {
    buildMergeCatalog,
    fillMergeTags,
    formatMergeValue,
    mergeFieldIndex,
    mergeFieldsFromForm,
    mergeKindOf,
    mergeTagsIn,
    renderMergeText,
    sampleMergeData,
    toWallClock,
    unknownMergePaths,
    type MergeContext,
    type MergeFormField,
} from './mergeFields.js';

const field = (fieldKey: string, label: string, fieldType: string, extra: Partial<MergeFormField> = {}): MergeFormField => ({
    fieldKey,
    label,
    fieldType,
    isActive: true,
    ...extra,
});

const dropdowns = [
    {
        key: 'lead_source',
        options: [
            { value: 'Web', label: 'Website enquiry' },
            { value: 'Old', label: 'Old source', isActive: false },
        ],
    },
];

const FIELDS = {
    leads: [
        field('name', 'Lead Name', 'text'),
        field('leadSource', 'Lead Source', 'select', { dropdownCategoryKey: 'lead_source' }),
        field('assignedTo', 'Assigned to', 'lookup'),
        field('turnover', 'Turnover', 'amount'),
        field('nextFollowupDate', 'Next Follow-up', 'date'),
        field('po_number', 'PO Number', 'text'),
        field('brochure', 'Brochure', 'file'),
        field('old_field', 'Old Field', 'text', { isActive: false }),
    ],
    organizations: [field('organizationName', 'Organization Name', 'text'), field('accountCode', 'Account No.', 'text')],
    contacts: [field('firstName', 'First Name', 'text')],
};

const ctx: MergeContext = {
    formats: DEFAULT_DISPLAY_FORMATS,
    timeZone: 'Asia/Kolkata',
    userName: (u) => (u === 'asha.k' ? 'Asha Kulkarni' : undefined),
};

describe('merge field tags', () => {
    it('reads paths, spaces and fallbacks', () => {
        assert.deepEqual(mergeTagsIn('Hi {{ contact.firstName | there }}, {{lead.po_number}} {{firstName}}'), [
            { raw: '{{ contact.firstName | there }}', path: 'contact.firstName', fallback: 'there' },
            { raw: '{{lead.po_number}}', path: 'lead.po_number', fallback: undefined },
            { raw: '{{firstName}}', path: 'firstName', fallback: undefined },
        ]);
        assert.deepEqual(mergeTagsIn('{{ not a tag }} {{}} {single}'), []);
    });

    it('fills known tags, uses the fallback for empty ones and keeps unknown ones as typed', () => {
        const values: Record<string, string> = { a: 'A', b: '' };
        const out = fillMergeTags('{{a}} {{b | none}} {{b}}! {{ c | x }}', (p) => values[p]);
        assert.equal(out, 'A none ! {{ c | x }}');
    });

    it('lists unknown paths once', () => {
        assert.deepEqual(unknownMergePaths('{{a}} {{b}} {{b}} {{c.d}}', new Set(['a'])), ['b', 'c.d']);
    });
});

describe('merge field catalog', () => {
    it('maps Form Builder types to value kinds', () => {
        assert.equal(mergeKindOf('select', true), 'options');
        assert.equal(mergeKindOf('select', false), 'text');
        assert.equal(mergeKindOf('amount', false), 'money');
        assert.equal(mergeKindOf('percentage', false), 'percent');
        assert.equal(mergeKindOf('textarea', false), 'longText');
        assert.equal(mergeKindOf('datetime', false), 'datetime');
        assert.equal(mergeKindOf('file', false), undefined);
    });

    it('builds a record group from active form fields, custom fields included, plus the record fields', () => {
        const fields = mergeFieldsFromForm('lead', FIELDS.leads, dropdowns, 'leadCode');
        const keys = fields.map((f) => f.key);
        assert.deepEqual(keys, [
            'lead.name',
            'lead.leadSource',
            'lead.assignedTo',
            'lead.turnover',
            'lead.nextFollowupDate',
            'lead.po_number',
            'lead.code',
            'lead.createdAt',
            'lead.updatedAt',
            'lead.createdBy',
            'lead.link',
        ]);
        const source = fields.find((f) => f.key === 'lead.leadSource');
        assert.deepEqual(source?.options, [
            { value: 'Web', label: 'Website enquiry' },
            { value: 'Old', label: 'Old source' },
        ]);
        assert.equal(fields.find((f) => f.key === 'lead.assignedTo')?.kind, 'user');
    });

    it('drops Record No. when the form already shows the code field', () => {
        const keys = mergeFieldsFromForm('organization', FIELDS.organizations, [], 'accountCode').map((f) => f.key);
        assert.ok(keys.includes('organization.accountCode'));
        assert.ok(!keys.includes('organization.code'));
    });

    it('groups a module: record, related records, owner, sender, company, system', () => {
        const catalog = buildMergeCatalog({ module: 'contacts', fieldsByModule: FIELDS, dropdowns });
        assert.deepEqual(
            catalog.groups.map((g) => g.key),
            ['contact', 'organization', 'owner', 'sender', 'company', 'system'],
        );
        const general = buildMergeCatalog({ module: '', fieldsByModule: FIELDS, dropdowns });
        assert.deepEqual(
            general.groups.map((g) => g.key),
            ['sender', 'company', 'system'],
        );
        assert.ok(mergeFieldIndex(catalog).has('organization.organizationName'));
    });
});

describe('merge values', () => {
    it('writes stored timestamps in the business timezone', () => {
        assert.equal(toWallClock('2026-12-01T05:00:00.000Z', 'Asia/Kolkata'), '2026-12-01T10:30');
        assert.equal(toWallClock('2026-12-01', 'Asia/Kolkata'), '2026-12-01');
        assert.equal(toWallClock('2026-12-01T09:15', 'Asia/Kolkata'), '2026-12-01T09:15');
        assert.equal(toWallClock('soon', 'Asia/Kolkata'), undefined);
    });

    it('formats each kind with Company Formats', () => {
        const custom: DisplayFormats = { dateFormat: 'DD/MM/YYYY', timeFormat: '24h', numberGrouping: 'international', customized: true };
        const c2 = { ...ctx, formats: custom };
        assert.equal(formatMergeValue({ kind: 'money' }, '1234567.5', ctx), '₹12,34,567.50');
        assert.equal(formatMergeValue({ kind: 'money' }, 1234567.5, c2), '₹1,234,567.50');
        assert.equal(formatMergeValue({ kind: 'percent' }, 18, ctx), '18%');
        assert.equal(formatMergeValue({ kind: 'date' }, '2026-12-01', ctx), '01-Dec-2026');
        assert.equal(formatMergeValue({ kind: 'date' }, '2026-12-01', c2), '01/12/2026');
        assert.equal(formatMergeValue({ kind: 'datetime' }, '2026-12-01T05:00:00Z', c2), '01/12/2026, 10:30');
        assert.equal(formatMergeValue({ kind: 'boolean' }, false, ctx), 'No');
        assert.equal(formatMergeValue({ kind: 'user' }, 'asha.k', ctx), 'Asha Kulkarni');
        assert.equal(formatMergeValue({ kind: 'user' }, 'ravi', ctx), 'ravi');
        assert.equal(formatMergeValue({ kind: 'options', options: [{ value: 'Web', label: 'Website enquiry' }] }, ['Web', 'Other'], ctx), 'Website enquiry, Other');
        assert.equal(formatMergeValue({ kind: 'options', options: [{ value: 'Web', label: 'Website enquiry' }] }, '["Web"]', ctx), 'Website enquiry');
        assert.equal(formatMergeValue(undefined, [{ email: 'a@x.in', isPrimary: true }, { email: 'b@x.in' }], ctx), 'a@x.in, b@x.in');
        assert.equal(formatMergeValue({ kind: 'text' }, null, ctx), '');
        assert.equal(formatMergeValue({ kind: 'number' }, 'n/a', ctx), 'n/a');
    });
});

describe('renderMergeText', () => {
    const catalog = buildMergeCatalog({ module: 'leads', fieldsByModule: FIELDS, dropdowns });

    it('fills a text from the merge data and reports unknown and empty fields', () => {
        const data = {
            lead: { name: 'Acme Ltd', leadSource: 'Web', assignedTo: 'asha.k', turnover: '250000', po_number: '' },
            owner: { firstName: 'Asha' },
            company: { name: 'Nandini Infosys' },
        };
        const result = renderMergeText(
            'Hi {{lead.name}} ({{lead.leadSource}}), {{owner.firstName}} from {{company.name}} will call. Turnover {{lead.turnover}}. PO {{lead.po_number | pending}}. {{lead.nmae}}',
            data,
            catalog,
            ctx,
        );
        assert.equal(result.text, 'Hi Acme Ltd (Website enquiry), Asha from Nandini Infosys will call. Turnover ₹2,50,000.00. PO pending. {{lead.nmae}}');
        assert.deepEqual(result.unknown, ['lead.nmae']);
        assert.deepEqual(result.empty, ['lead.po_number']);
    });

    it('previews with sample values', () => {
        const data = sampleMergeData(catalog, '2026-12-01');
        const { text, unknown } = renderMergeText('{{lead.name}} on {{lead.nextFollowupDate}}, {{lead.leadSource}}', data, catalog, ctx);
        assert.equal(text, '<Lead Name> on 01-Dec-2026, Website enquiry');
        assert.deepEqual(unknown, []);
    });
});
