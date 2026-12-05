import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import type { FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { buildUpdatePatch, writeUpdate } from './updateRow.js';

/** DAT-04 PR B: the edit an update row sends to its record's service. */

const field = (fieldKey: string, extra: Partial<FormFieldDefinitionDto> = {}): FormFieldDefinitionDto =>
    ({
        id: fieldKey,
        fieldKey,
        module: 'leads',
        label: fieldKey,
        fieldType: 'text',
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isDeleted: false,
        dropdownCategoryId: null,
        ...extra,
    }) as FormFieldDefinitionDto;

const config = (module: string, fields: FormFieldDefinitionDto[]): ModuleFieldConfig => ({ module, fields, activeOptions: new Map(), optionLookup: new Map() }) as ModuleFieldConfig;

const leads = config('leads', [
    field('name'),
    field('emailAddress', { fieldType: 'email' }),
    field('mobile', { fieldType: 'phone' }),
    field('status'),
    field('customerResponse'),
    field('nextFollowupDate', { fieldType: 'datetime' }),
    field('region', { isSystem: false }),
]);

describe('buildUpdatePatch', () => {
    it('sends only filled cells, with no defaults, and leaves the match field out', () => {
        const built = buildUpdatePatch('leads', leads, { recordNumber: 'LD-1', name: 'Ravi', emailAddress: 'r@x.in', mobile: '', 'customFields.region': 'North' }, 'email');
        assert.deepEqual(built.patch, { name: 'Ravi' });
        assert.deepEqual(built.customFields, { region: 'North' });
        const byNumber = buildUpdatePatch('leads', leads, { recordNumber: 'LD-1', emailAddress: 'r@x.in' }, 'number');
        assert.ok(Array.isArray(byNumber.patch.emailAddress));
        assert.equal('recordNumber' in byNumber.patch, false);
    });

    it('splits a follow-up date-time and refuses a Customer Response or a conversion', () => {
        assert.deepEqual(buildUpdatePatch('leads', leads, { nextFollowupDate: '15/08/2026 10:30' }, 'number').patch, { nextFollowupDate: '2026-08-15', nextFollowupTime: '10:30' });
        assert.throws(() => buildUpdatePatch('leads', leads, { customerResponse: 'Interested' }, 'number'), (err: unknown) => err instanceof HttpError && /Customer Response can't be changed by import/.test(err.message));
        assert.throws(() => buildUpdatePatch('leads', leads, { status: 'Converted' }, 'number'), (err: unknown) => err instanceof HttpError && err.statusCode === 400);
    });

    it('adds the percent sign to a product tax rate', () => {
        const products = config('products', [field('taxRate')]);
        assert.deepEqual(buildUpdatePatch('products', products, { taxRate: '18' }, 'number').patch, { taxRate: '18%' });
    });
});

describe('writeUpdate', () => {
    const user: AuthUser = { id: 1, username: 'admin', role: 'Admin' };

    function fakeService(record: Record<string, unknown>) {
        const sent: Record<string, unknown>[] = [];
        let current = { ...record };
        return {
            sent,
            service: {
                getById: async () => ({ ...current }),
                update: async (_id: string, patch: Record<string, unknown>) => {
                    sent.push(patch);
                    current = { ...current, ...patch };
                    return current;
                },
            },
        };
    }

    it('lays custom fields over the current ones and keeps a lead status', async () => {
        const { service, sent } = fakeService({ id: 'l1', name: 'Old', status: 'New', customFields: { region: 'South', tier: 'A' } });
        const outcome = await writeUpdate('leads', 'l1', { patch: { name: 'New' }, customFields: { region: 'North' } }, user, service);
        assert.equal(outcome, 'updated');
        assert.deepEqual(sent[0], { name: 'New', customFields: { region: 'North', tier: 'A' }, status: 'New' });
    });

    it('counts a save that changed nothing as unchanged', async () => {
        const { service } = fakeService({ id: 'p1', productName: 'Tally', customFields: {} });
        assert.equal(await writeUpdate('products', 'p1', { patch: { productName: 'Tally' }, customFields: {} }, user, service), 'unchanged');
        assert.equal(await writeUpdate('products', 'p1', { patch: {}, customFields: {} }, user, service), 'unchanged');
    });
});
