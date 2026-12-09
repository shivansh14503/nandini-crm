import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import type { FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import type { OpportunityDto } from './opportunity.mapper.js';
import { QUOTE_NEEDS_ADDRESS, QUOTE_NEEDS_LINE_ITEM, hasCompleteBillingAddress, quoteReadiness } from './opportunity.quoteReadiness.js';

function field(overrides: Partial<FormFieldDefinitionDto> & Pick<FormFieldDefinitionDto, 'fieldKey'>): FormFieldDefinitionDto {
    return {
        id: overrides.fieldKey,
        module: 'opportunities',
        label: overrides.fieldKey,
        fieldType: 'text',
        tabKey: 'overview',
        tabLabel: null,
        sectionKey: 'details',
        sectionLabel: 'Details',
        defaultSectionKey: null,
        defaultTabKey: null,
        sortOrder: 0,
        fieldSize: null,
        placeholder: null,
        hint: null,
        defaultValue: null,
        isRequired: false,
        isCoreLocked: false,
        isSystem: false,
        isActive: true,
        isVisibleInForm: true,
        isVisibleInDrawer: true,
        opensRecordInNewTab: false,
        recordLink: null,
        isVisibleInConvert: false,
        convertIsRequired: null,
        convertFieldSize: null,
        convertSortOrder: null,
        convertSectionKey: null,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        validationRules: null,
        isDeleted: false,
        ...overrides,
    };
}

const config = (fields: FormFieldDefinitionDto[]): ModuleFieldConfig => ({ module: 'opportunities', fields, activeOptions: new Map() });

const ADDRESS = { billingStreet: '12 MG Road', billingCity: 'Pune', billingState: 'Maharashtra', billingPostalCode: '411001' };

function opportunity(overrides: Partial<OpportunityDto> = {}): OpportunityDto {
    return {
        organizationName: 'ACME',
        contact: 'Asha',
        salesStage: 'Qualification',
        leadSource: 'Website',
        referredBy: '',
        partnerCompany: '',
        commission: 'No',
        commissionAmount: null,
        addDocument: 'No',
        documentFile: null,
        customerResponse: '',
        remarks: '',
        nextFollowupDate: '',
        nextFollowupTime: '',
        lineItems: [{ productName: 'Tally Prime' }],
        customFields: {},
        ...overrides,
    } as OpportunityDto;
}

describe('Create Quote readiness (CRM-279)', () => {
    it('is ready with an address, a line item and every required field', () => {
        const fields = [field({ fieldKey: 'salesStage', label: 'Sales Stage', isSystem: true, isRequired: true })];
        assert.deepEqual(quoteReadiness(opportunity(), ADDRESS, config(fields)), { ready: true, missing: [] });
    });

    it('lists the address, the line item and each empty required field', () => {
        const fields = [
            field({ fieldKey: 'salesStage', label: 'Sales Stage', isSystem: true, isRequired: true }),
            field({ fieldKey: 'productCategory', label: 'Product Category', isSystem: true, isRequired: true }),
            field({ fieldKey: 'region', label: 'Region', isRequired: true }),
            // Not required, hidden or archived: never listed.
            field({ fieldKey: 'type', label: 'Type', isSystem: true }),
            field({ fieldKey: 'invoiceNo', label: 'Invoice No', isSystem: true, isRequired: true, isVisibleInForm: false }),
            field({ fieldKey: 'zone', label: 'Zone', isRequired: true, isActive: false }),
        ];
        const result = quoteReadiness(opportunity({ salesStage: '', productCategory: [], lineItems: [] }), null, config(fields));
        assert.equal(result.ready, false);
        assert.deepEqual(result.missing, [QUOTE_NEEDS_ADDRESS, QUOTE_NEEDS_LINE_ITEM, 'Fill Sales Stage', 'Fill Product Category', 'Fill Region']);
    });

    it('leaves out the follow-up fields each edit records afresh', () => {
        const fields = ['customerResponse', 'remarks', 'nextFollowupDate'].map((key) => field({ fieldKey: key, isSystem: true, isRequired: true }));
        assert.deepEqual(quoteReadiness(opportunity(), ADDRESS, config(fields)).missing, []);
    });

    it('asks for the fields the conditional rules need', () => {
        const fields = [field({ fieldKey: 'referredBy', label: 'Referred By', isSystem: true }), field({ fieldKey: 'documentNo', label: 'Document No', isSystem: true, isRequired: true })];
        const result = quoteReadiness(opportunity({ leadSource: 'CA', salesStage: 'PO' }), ADDRESS, config(fields));
        // Document No is required only while Add Document is Yes.
        assert.deepEqual(result.missing, ['Fill Referred By', 'Add Document must be Yes when Sales Stage is PO']);
    });

    it('needs street, city, state and PIN code (the street may be the older billingAddress)', () => {
        assert.equal(hasCompleteBillingAddress(ADDRESS), true);
        assert.equal(hasCompleteBillingAddress({ ...ADDRESS, billingStreet: '', billingAddress: '12 MG Road' }), true);
        assert.equal(hasCompleteBillingAddress({ ...ADDRESS, billingPostalCode: ' ' }), false);
        assert.equal(hasCompleteBillingAddress(null), false);
    });
});
