import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildModuleFieldConfig, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import type { DropdownCategoryDto, FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { BUILT_IN_FORM_RULES } from '../form-configs/fieldRules.setting.js';
import type { OpportunityDto } from './opportunity.mapper.js';
import { QUOTE_NEEDS_ADDRESS, QUOTE_NEEDS_LINE_ITEM, hasCompleteBillingAddress, quoteClosedDealMessage, quoteReadiness } from './opportunity.quoteReadiness.js';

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
        sharedFieldId: null,
        ...overrides,
    };
}

const config = (fields: FormFieldDefinitionDto[]): ModuleFieldConfig => ({ module: 'opportunities', fields, activeOptions: new Map() });

const ADDRESS = { billingAddress: '12 MG Road', billingCity: 'Pune', billingState: 'Maharashtra', billingPostalCode: '411001' };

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

    it('refuses a closed deal, whatever else it has (CRM-585)', () => {
        for (const salesStage of ['Closed Won', 'Closed Lost', ' closed won ']) {
            assert.deepEqual(quoteReadiness(opportunity({ salesStage, lineItems: [] }), null, config([])), { ready: false, missing: [quoteClosedDealMessage(salesStage)] });
        }
        assert.equal(quoteClosedDealMessage('Closed Lost'), 'Reopen the opportunity first: it is Closed Lost, and a closed deal takes no new quotation');
    });

    it('leaves out the follow-up fields each edit records afresh', () => {
        const fields = ['customerResponse', 'remarks', 'nextFollowupDate'].map((key) => field({ fieldKey: key, isSystem: true, isRequired: true }));
        assert.deepEqual(quoteReadiness(opportunity(), ADDRESS, config(fields)).missing, []);
    });

    it('asks for the fields the starting Field Rules need (CRM-410)', () => {
        const category = (key: string, values: string[]): DropdownCategoryDto =>
            ({
                id: key,
                key,
                label: key,
                options: values.map((value, i) => ({ id: `${key}-${i}`, categoryId: key, value, label: value, meta: null, sortOrder: i, isActive: true, isSystem: false, isDefault: false })),
            }) as unknown as DropdownCategoryDto;
        const select = (fieldKey: string, label: string, key: string) => field({ fieldKey, label, fieldType: 'select', isSystem: true, dropdownCategoryId: key, dropdownCategoryKey: key });
        const fields = [
            select('leadSource', 'Lead Source', 'shared_lead_source'),
            select('salesStage', 'Sales Stage', 'opportunity_sales_stage'),
            select('addDocument', 'Add Document', 'opportunity_add_document'),
            field({ fieldKey: 'referredBy', label: 'Referred By', fieldType: 'lookup', isSystem: true, isCoreLocked: true }),
            field({ fieldKey: 'documentNo', label: 'Document No', isSystem: true, isRequired: true }),
        ];
        const rules = (BUILT_IN_FORM_RULES.opportunities ?? []).filter((r) => ['referred-by-for-ca-reference', 'document-at-po', 'document-details'].includes(r.id));
        const withRules = buildModuleFieldConfig(
            {
                categories: [category('shared_lead_source', ['Website', 'CA']), category('opportunity_sales_stage', ['Qualification', 'PO']), category('opportunity_add_document', ['Yes', 'No'])],
                fieldsByModule: { opportunities: fields },
                moduleTabs: {},
                moduleSettings: { opportunities: { fieldRules: rules } },
            } as unknown as FormConfigsPayload,
            'opportunities'
        );
        const result = quoteReadiness(opportunity({ leadSource: 'CA', salesStage: 'PO' }), ADDRESS, withRules);
        // Document No is shown (and so required) only while Add Document is Yes.
        assert.deepEqual(result.missing, ['Fill Referred By', 'Add Document must be Yes when Sales Stage is PO']);
    });

    it('needs street, city, state and PIN code', () => {
        assert.equal(hasCompleteBillingAddress(ADDRESS), true);
        assert.equal(hasCompleteBillingAddress({ ...ADDRESS, billingAddress: ' ' }), false);
        assert.equal(hasCompleteBillingAddress({ ...ADDRESS, billingPostalCode: ' ' }), false);
        assert.equal(hasCompleteBillingAddress(null), false);
    });
});
