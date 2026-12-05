import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import type { FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { previewChanges, previewImport, previewText } from './import.preview.js';

/** DAT-04 PR C: what an update import would do, nothing written. */

const field = (fieldKey: string, label: string, extra: Partial<FormFieldDefinitionDto> = {}) =>
    ({ id: fieldKey, fieldKey, label, module: 'leads', fieldType: 'text', isSystem: true, isActive: true, isVisibleInForm: true, isDeleted: false, dropdownCategoryId: null, ...extra }) as FormFieldDefinitionDto;
const config = { module: 'leads', fields: [field('name', 'Name'), field('city', 'City'), field('region', 'Region', { isSystem: false })], activeOptions: new Map(), optionLookup: new Map() } as unknown as ModuleFieldConfig;

const leads = [
    { id: '1', leadCode: 'LD-1', name: 'Ravi', assignedTo: 'a', createdBy: 'a', isDeleted: false, mergedIntoId: null, status: 'New' },
    { id: '2', leadCode: 'LD-2', name: 'Asha', assignedTo: 'a', createdBy: 'a', isDeleted: false, mergedIntoId: null, status: 'New' },
];
const db = {
    lead: {
        findMany: async ({ where }: { where: Record<string, { in: string[] }> }) => {
            const wanted = (where.leadCode ?? where.id)?.in.map((v) => v.toLowerCase()) ?? [];
            return leads.filter((l) => wanted.includes(l.leadCode.toLowerCase()) || wanted.includes(l.id));
        },
    },
} as unknown as typeof prisma;
const records: Record<string, Record<string, unknown>> = {
    '1': { id: '1', name: 'Ravi', city: 'Pune', customFields: { region: 'West' } },
    '2': { id: '2', name: 'Asha', city: 'Delhi', customFields: {} },
};
const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
const deps = { db, loadConfig: async () => config, getById: async (_e: unknown, id: string) => {
    if (!records[id]) throw HttpError.notFound('Lead not found');
    return records[id];
} };

describe('previewText / previewChanges', () => {
    it('reads lists, emails and booleans, and lists only what changes', () => {
        assert.equal(previewText([{ email: 'a@x.in' }, { email: 'b@x.in' }]), 'a@x.in, b@x.in');
        assert.equal(previewText(true), 'Yes');
        const changes = previewChanges(records['1'], { patch: { name: 'ravi', city: 'Mumbai' }, customFields: { region: 'North' } }, config);
        assert.deepEqual(changes, [
            { key: 'city', label: 'City', from: 'Pune', to: 'Mumbai' },
            { key: 'customFields.region', label: 'Region', from: 'West', to: 'North' },
        ]);
    });
});

describe('previewImport', () => {
    it('gives each row its action, with the changes of update rows', async () => {
        const rows = [
            { rowNumber: 2, values: { recordNumber: 'LD-1', city: 'Mumbai' } },
            { rowNumber: 3, values: { recordNumber: 'LD-2', city: 'Delhi' } },
            { rowNumber: 4, values: { recordNumber: 'LD-9', city: 'Goa' } },
            { rowNumber: 5, values: { recordNumber: '', city: 'Goa' } },
            { rowNumber: 6, values: { recordNumber: 'ld-1', city: 'Goa' } },
        ];
        const preview = await previewImport('leads', rows, { by: 'number', addUnmatched: false }, admin, deps);
        assert.deepEqual(preview.counts, { create: 0, update: 1, unchanged: 1, skip: 1, fail: 2 });
        assert.deepEqual(preview.rows.map((r) => r.action), ['update', 'unchanged', 'fail', 'skip', 'fail']);
        assert.deepEqual(preview.rows[0].changes, [{ key: 'city', label: 'City', from: 'Pune', to: 'Mumbai' }]);
        const adding = await previewImport('leads', rows.slice(3, 4), { by: 'number', addUnmatched: true }, admin, deps);
        assert.equal(adding.rows[0].action, 'create');
    });
});
