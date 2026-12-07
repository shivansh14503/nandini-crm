import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { HttpError } from '../../utils/httpError.js';
import { fieldCatalog, fieldSpecsSchema, formFields, parseFieldSpecs } from './webForm.fields.js';
import { checkAnswers, leadInputFor, submissionDescription, type SubmissionContext } from './webForm.intake.js';
import { MAX_TOKEN_AGE_MS, signLoad, verifyLoad } from './webForm.token.js';
import { submitBodySchema, webFormBodySchema } from './webForm.validator.js';

const field = (over: Partial<FormFieldDefinitionDto>): FormFieldDefinitionDto =>
    ({
        id: over.fieldKey ?? 'f',
        module: 'leads',
        fieldKey: 'name',
        label: 'Name',
        fieldType: 'text',
        tabKey: 'overview',
        tabLabel: null,
        sectionKey: 's',
        sectionLabel: 'S',
        defaultSectionKey: null,
        defaultTabKey: null,
        sortOrder: 0,
        fieldSize: null,
        placeholder: null,
        hint: null,
        defaultValue: null,
        isRequired: false,
        isCoreLocked: false,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isVisibleInDrawer: true,
        isVisibleInConvert: false,
        convertIsRequired: null,
        convertFieldSize: null,
        convertSortOrder: null,
        convertSectionKey: null,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        validationRules: null,
        isDeleted: false,
        ...over,
    }) as FormFieldDefinitionDto;

const configs = {
    categories: [
        {
            id: 'cat-pc',
            key: 'shared_product_category',
            options: [
                { value: 'Tally', label: 'Tally', isActive: true },
                { value: 'Old', label: 'Old', isActive: false },
            ],
        },
        { id: 'cat-region', key: 'lead_region', options: [{ value: 'North', label: 'North', isActive: true }] },
    ],
    fieldsByModule: {
        leads: [
            field({ fieldKey: 'name', label: 'Lead Name' }),
            field({ fieldKey: 'mobile', label: 'Mobile', fieldType: 'phone' }),
            field({ fieldKey: 'emailAddress', label: 'Email Address', fieldType: 'email' }),
            field({ fieldKey: 'gstNumber', label: 'GST Number' }),
            field({ fieldKey: 'productCategory', label: 'Product Category', fieldType: 'multiselect', dropdownCategoryId: 'cat-pc' }),
            field({ fieldKey: 'primaryCity', label: 'City' }),
            field({ fieldKey: 'seats', label: 'Seats', fieldType: 'number', isSystem: false, validationRules: { max: 50 } }),
            field({ fieldKey: 'region', label: 'Region', fieldType: 'select', isSystem: false, dropdownCategoryId: 'cat-region' }),
            field({ fieldKey: 'old_field', label: 'Old', isSystem: false, isActive: false }),
        ],
    },
} as unknown as FormConfigsPayload;

const catalog = fieldCatalog(configs);

describe('web form fields', () => {
    it('offers visitor-fillable lead fields, active custom fields and Message, with Form Builder labels', () => {
        assert.deepEqual([...catalog.keys()], ['name', 'mobile', 'emailAddress', 'productCategory', 'primaryCity', 'custom:seats', 'custom:region', 'message']);
        assert.equal(catalog.get('name')?.label, 'Lead Name');
        assert.deepEqual(catalog.get('productCategory')?.options, [{ value: 'Tally', label: 'Tally' }]);
        assert.equal(catalog.get('custom:region')?.type, 'select');
    });

    it('stores Name first and required, each field once', () => {
        const specs = fieldSpecsSchema.parse([
            { key: 'mobile', required: true },
            { key: 'name', required: false },
            { key: 'mobile' },
        ]);
        assert.deepEqual(specs, [
            { key: 'name', required: true },
            { key: 'mobile', required: true },
        ]);
        assert.deepEqual(parseFieldSpecs('not json'), [{ key: 'name', required: true }]);
    });

    it('drops a field that is no longer available', () => {
        const fields = formFields([{ key: 'name', required: true }, { key: 'custom:old_field', required: true }, { key: 'mobile', required: false }], catalog);
        assert.deepEqual(
            fields.map((f) => f.key),
            ['name', 'mobile'],
        );
    });
});

describe('web form answers', () => {
    const fields = formFields(
        [
            { key: 'name', required: true },
            { key: 'mobile', required: true },
            { key: 'emailAddress', required: false },
            { key: 'productCategory', required: false },
            { key: 'custom:seats', required: false },
            { key: 'custom:region', required: false },
            { key: 'message', required: false },
        ],
        catalog,
    );

    const issues = (values: Record<string, unknown>) => {
        try {
            checkAnswers(fields, values);
            return [];
        } catch (err) {
            assert.ok(err instanceof HttpError);
            assert.equal(err.code, 'VALIDATION_ERROR');
            return (err.errors ?? []).map((e) => `${e.path?.join('.')}: ${e.message}`);
        }
    };

    it('turns answers into the lead input, the custom fields and the answer lines', () => {
        const answers = checkAnswers(fields, {
            name: ' Asha Kulkarni ',
            mobile: '98112 34567',
            emailAddress: 'Asha@Example.com',
            productCategory: ['Tally'],
            'custom:seats': '12',
            'custom:region': 'North',
            message: 'Need 5 licences',
            extra: 'ignored',
        });
        assert.equal(answers.name, 'Asha Kulkarni');
        assert.equal(answers.email, 'asha@example.com');
        assert.equal(answers.phone, '+919811234567');
        assert.deepEqual(answers.lead, {
            name: 'Asha Kulkarni',
            mobile: '+919811234567',
            emailAddress: [{ email: 'Asha@Example.com', isPrimary: true }],
            productCategory: ['Tally'],
        });
        assert.deepEqual(answers.customFields, { seats: '12', region: 'North' });
        assert.equal(answers.message, 'Need 5 licences');
        assert.deepEqual(
            answers.lines.map((l) => `${l.label}: ${l.value}`),
            ['Lead Name: Asha Kulkarni', 'Mobile: +919811234567', 'Email Address: Asha@Example.com', 'Product Category: Tally', 'Seats: 12', 'Region: North'],
        );
    });

    it('lists every problem on the field it belongs to', () => {
        assert.deepEqual(issues({ name: '  ', productCategory: ['Old'], 'custom:seats': '80', 'custom:region': ['North'] }), [
            'values.name: Lead Name is required.',
            'values.mobile: Mobile is required.',
            'values.productCategory: Product Category: "Old" is not an available option.',
            'values.custom:region: Region has an invalid value.',
            'values.custom:seats: Seats must be at most 50.',
        ]);
    });

    it('refuses a lead value the lead rules refuse on its field, and a server problem as an error', () => {
        const answers = checkAnswers(fields, { name: 'Asha', mobile: '12345' });
        const extras = { leadSource: 'Website Enquiry', assignedTo: 'ravi', slot: { date: '2026-12-07', time: '12:30' }, description: 'd', formName: 'Contact us' };
        assert.throws(
            () => leadInputFor(answers, extras),
            (err: unknown) => err instanceof HttpError && err.errors?.[0]?.path?.join('.') === 'values.mobile',
        );
        const ok = checkAnswers(fields, { name: 'Asha', mobile: '9811234567' });
        const input = leadInputFor(ok, extras);
        assert.equal(input.status, 'New');
        assert.equal(input.followupType, 'Call');
        assert.equal(input.remarks, 'Enquiry from web form "Contact us"');
        assert.throws(() => leadInputFor(ok, { ...extras, assignedTo: '' }), (err: unknown) => !(err instanceof HttpError) && err instanceof Error);
    });

    it('writes where the submission came from into the Description', () => {
        const answers = checkAnswers(fields, { name: 'Asha', mobile: '9811234567', message: 'Call me' });
        const ctx: SubmissionContext = {
            formName: 'Contact us',
            formTitle: 'Talk to us',
            submittedAt: new Date('2026-12-07T06:30:00Z'),
            pageUrl: 'https://example.com/pricing',
            referrer: 'https://google.com/',
            utm: { source: 'google', campaign: 'winter' },
            consentText: 'You may contact me.',
        };
        assert.equal(
            submissionDescription(answers, ctx),
            [
                'Web form "Contact us" (Talk to us), sent 2026-12-07 12:00.',
                'Page: https://example.com/pricing',
                'Came from: https://google.com/',
                'UTM: source google, campaign winter',
                'Consent ticked: "You may contact me."',
                '',
                'Lead Name: Asha',
                'Mobile: +919811234567',
                '',
                'Message:',
                'Call me',
            ].join('\n'),
        );
    });
});

describe('web form load token', () => {
    const now = new Date('2026-12-07T06:30:00Z');

    it('is good for its form only, and tells its age', () => {
        const token = signLoad('form-1', now);
        const later = new Date(now.getTime() + 5_000);
        assert.deepEqual(verifyLoad('form-1', token, later), { ok: true, ageMs: 5_000 });
        assert.deepEqual(verifyLoad('form-2', token, later), { ok: false });
        assert.deepEqual(verifyLoad('form-1', `${token.slice(0, -1)}x`, later), { ok: false });
        assert.deepEqual(verifyLoad('form-1', 'junk', later), { ok: false });
        const old = verifyLoad('form-1', token, new Date(now.getTime() + MAX_TOKEN_AGE_MS + 1));
        assert.ok(old.ok && old.ageMs > MAX_TOKEN_AGE_MS);
    });
});

describe('web form validators', () => {
    it('cleans the editor body', () => {
        const body = webFormBodySchema.parse({
            name: 'Contact us',
            title: 'Talk to us',
            fields: [{ key: 'mobile', required: true }],
            submitLabel: 'Send',
            leadSource: 'Website Enquiry',
            owner: 'ravi',
            consentText: '  ',
        });
        assert.deepEqual(body.fields, [
            { key: 'name', required: true },
            { key: 'mobile', required: true },
        ]);
        assert.equal(body.consentText, undefined);
        assert.equal(body.sendThankYou, false);
        assert.equal(body.isActive, true);
    });

    it('trims what the page sends', () => {
        const body = submitBodySchema.parse({ token: 't', values: { name: 'A' }, pageUrl: `  ${'x'.repeat(600)}`, utm: { source: ' google ', medium: '' } });
        assert.equal(body.pageUrl?.length, 500);
        assert.deepEqual(body.utm, { source: 'google', medium: undefined });
    });
});
