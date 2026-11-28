import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { organizationPillOptions } from './organization.listPills.js';

type Option = { value: string; isActive: boolean; sortOrder: number };
const configs = (nature: Option[], customer: Option[]) =>
    ({
        categories: [
            { key: 'org_nature_of_business', options: nature },
            { key: 'org_customer_type', options: customer },
        ],
    }) as unknown as Pick<FormConfigsPayload, 'categories'>;

test('distributor: first active option in admin order whose value mentions distributor', () => {
    const out = organizationPillOptions(
        configs(
            [
                { value: 'Sub Distributor', isActive: true, sortOrder: 5 },
                { value: 'Distributor', isActive: false, sortOrder: 1 },
                { value: 'Super DISTRIBUTOR', isActive: true, sortOrder: 2 },
                { value: 'Retailer', isActive: true, sortOrder: 0 },
            ],
            [],
        ),
    );
    assert.equal(out.distributor, 'Super DISTRIBUTOR');
    assert.equal(out.endUser, undefined);
});

test('end user: the active End User option, any case; gone when archived', () => {
    assert.equal(organizationPillOptions(configs([], [{ value: 'END USER', isActive: true, sortOrder: 1 }])).endUser, 'END USER');
    assert.equal(organizationPillOptions(configs([], [{ value: 'End User', isActive: false, sortOrder: 1 }])).endUser, undefined);
    assert.equal(organizationPillOptions(configs([], [{ value: 'End Users', isActive: true, sortOrder: 1 }])).endUser, undefined);
});

test('missing categories: no pill options', () => {
    assert.deepEqual(organizationPillOptions({ categories: [] } as unknown as Pick<FormConfigsPayload, 'categories'>), {
        distributor: undefined,
        endUser: undefined,
    });
});
