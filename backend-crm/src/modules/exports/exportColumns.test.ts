import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { exportColumnCatalog, exportDate, exportInstant, formatExportCell, readColumnValue, resolveExportColumns, type ExportCellContext, type ExportColumn } from './exportColumns.js';

/** DAT-05 PR B: the columns and cells of server-built list exports. */

const field = (fieldKey: string, label: string, extra: Partial<FormFieldDefinitionDto> = {}): FormFieldDefinitionDto =>
    ({
        id: fieldKey,
        module: 'leads',
        fieldKey,
        label,
        fieldType: 'text',
        tabKey: 'overview',
        tabLabel: null,
        sectionKey: 's',
        sectionLabel: '',
        sortOrder: 0,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isDeleted: false,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        ...extra,
    }) as FormFieldDefinitionDto;

const configs = (fields: FormFieldDefinitionDto[]): FormConfigsPayload =>
    ({
        categories: [{ key: 'lead_status', options: [{ value: 'NEW', label: 'New lead' }] }],
        fieldsByModule: { leads: fields },
        moduleTabs: {
            leads: [
                { key: 'overview', label: 'Overview' },
                { key: 'address', label: 'Address' },
            ],
        },
        moduleSettings: {},
    }) as unknown as FormConfigsPayload;

const ctx: ExportCellContext = {
    optionLabels: new Map([['lead_status', new Map([['NEW', 'New lead']])]]),
    userNames: new Map([['ravi', 'Ravi Kumar']]),
    countryNames: new Map([['IN', 'India']]),
    timeZone: 'Asia/Kolkata',
};

describe('exportColumnCatalog', () => {
    const fields = [
        field('primaryCity', 'City', { tabKey: 'address', sectionLabel: 'Primary Address' }),
        field('name', 'Name'),
        field('otherCity', 'City', { tabKey: 'address', sectionLabel: 'Other Address' }),
        field('budget', 'Budget', { isSystem: false, fieldType: 'amount' }),
        field('old', 'Old', { isActive: false }),
        field('gone', 'Gone', { isDeleted: true }),
        field('hidden', 'Hidden', { isVisibleInForm: false }),
    ];
    const catalog = exportColumnCatalog(configs(fields), 'leads');

    it('lists the record number, the live fields in tab order, then the record trailers (with the Approval Status, CRM-652)', () => {
        assert.deepEqual(
            catalog.map((c) => c.key),
            ['record.number', 'name', 'customFields.budget', 'primaryCity', 'otherCity', 'record.createdAt', 'record.createdBy', 'record.updatedAt', 'record.updatedBy', 'record.approvalStatus'],
        );
        assert.equal(catalog.at(-1)?.label, 'Approval Status');
        assert.equal(readColumnValue({ approvalStatus: 'Approved' }, catalog.at(-1) as ExportColumn, 'leads'), 'Approved');
    });

    it('makes repeated labels unique with their section', () => {
        assert.deepEqual(
            catalog.filter((c) => c.key.endsWith('City')).map((c) => c.label),
            ['Primary City', 'Other City'],
        );
        assert.equal(catalog[0].label, 'Lead Number');
        assert.equal(catalog.find((c) => c.key === 'name')?.group, 'Overview');
    });

    it('a field set keeps its order, skips keys no longer on the form, and falls back to every column', () => {
        assert.deepEqual(
            resolveExportColumns(catalog, ['otherCity', 'gone', 'name', 'name']).map((c) => c.key),
            ['otherCity', 'name'],
        );
        assert.equal(resolveExportColumns(catalog, ['gone']).length, catalog.length);
        assert.equal(resolveExportColumns(catalog, null).length, catalog.length);
    });
});

describe('formatExportCell', () => {
    const col = (f: FormFieldDefinitionDto) => ({ key: f.fieldKey, label: f.label, group: 'Overview', field: f });

    it('reads built-in fields by key and custom fields under customFields', () => {
        const row = { leadCode: 'L-1', name: 'Asha', customFields: { budget: '1200.5' } };
        const catalog = exportColumnCatalog(configs([field('name', 'Name'), field('budget', 'Budget', { isSystem: false, fieldType: 'amount' })]), 'leads');
        const cells = catalog.map((c) => formatExportCell(c, readColumnValue(row, c, 'leads'), ctx));
        assert.deepEqual(cells.slice(0, 3), ['L-1', 'Asha', '1200.50']);
    });

    it('formats dropdowns, multi-selects, users, countries, booleans and lists', () => {
        assert.equal(formatExportCell(col(field('status', 'Status', { dropdownCategoryKey: 'lead_status', fieldType: 'select' })), 'NEW', ctx), 'New lead');
        assert.equal(formatExportCell(col(field('status', 'Status', { dropdownCategoryKey: 'lead_status', fieldType: 'multiselect' })), ['NEW', 'X'], ctx), 'New lead; X');
        assert.equal(formatExportCell(col(field('assignedTo', 'Assigned to', { fieldType: 'lookup' })), 'ravi, ghost', ctx), 'Ravi Kumar; ghost');
        assert.equal(formatExportCell(col(field('primaryCountry', 'Country')), 'in', ctx), 'India');
        assert.equal(formatExportCell(col(field('amc', 'AMC', { fieldType: 'checkbox' })), false, ctx), 'No');
        assert.equal(
            formatExportCell(col(field('emailAddress', 'Email')), [{ email: 'b@x.in' }, { email: 'a@x.in', isPrimary: true }], ctx),
            'a@x.in; b@x.in',
        );
        assert.equal(formatExportCell(col(field('n', 'N', { fieldType: 'number' })), 1234567.5, ctx), '1234567.5');
        assert.equal(formatExportCell(col(field('n', 'N')), null, ctx), '');
    });

    it('writes days and instants in one fixed format on the business clock', () => {
        assert.equal(exportDate('2026-11-28', 'Asia/Kolkata'), '28-Nov-2026');
        assert.equal(exportDate('2026-11-28T00:00:00.000Z', 'Asia/Kolkata'), '28-Nov-2026');
        assert.equal(exportInstant('2026-11-28T07:37:00.000Z', 'Asia/Kolkata'), '28-Nov-2026, 01:07 PM');
        assert.equal(exportInstant('2026-11-27T18:40:00.000Z', 'Asia/Kolkata'), '28-Nov-2026, 12:10 AM');
        assert.equal(formatExportCell({ key: 'record.createdBy', label: 'Created By', group: 'Record', record: 'createdBy' }, 'RAVI', ctx), 'Ravi Kumar');
        assert.equal(formatExportCell(col(field('nextFollowupDate', 'Next', { fieldType: 'datetime' })), '2026-11-28', ctx), '28-Nov-2026');
    });
});
