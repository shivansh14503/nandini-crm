import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runAsRevertOf } from '../../services/auditContext.js';
import { HttpError } from '../../utils/httpError.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { assertStageChange, stageRulesFrom } from './stageSettings.service.js';

const field = (fieldKey: string, extra: Record<string, unknown> = {}) => ({
    fieldKey,
    label: fieldKey,
    isActive: true,
    isVisibleInForm: true,
    isDeleted: false,
    isSystem: true,
    dropdownCategoryId: null,
    ...extra,
});
const option = (id: string, value: string, stage?: Record<string, unknown>, sortOrder = 0) => ({ id, value, label: value, isActive: true, sortOrder, meta: stage ? { stage } : null });

const configs = {
    categories: [
        { id: 'cat-stage', options: [option('q', 'Qualification', { nextStages: ['d'] }, 1), option('d', 'Demo', { requiredFields: ['description', 'region'] }, 2), option('w', 'Closed Won', undefined, 3)] },
    ],
    fieldsByModule: {
        opportunities: [field('salesStage', { dropdownCategoryId: 'cat-stage' }), field('description'), field('region', { isSystem: false })],
    },
} as unknown as FormConfigsPayload;

const rules = stageRulesFrom(configs, 'opportunities');

const fieldErrors = (fn: () => void) => {
    try {
        fn();
    } catch (err) {
        assert.ok(err instanceof HttpError);
        return (err.errors ?? []).map((e) => `${e.path.join('.')}: ${e.message}`);
    }
    return [];
};

describe('assertStageChange', () => {
    it('reads the stages from the dropdown the stage field uses', () => {
        assert.deepEqual(rules.stages.map((s) => s.value), ['Qualification', 'Demo', 'Closed Won']);
        assert.deepEqual([...rules.customFields], ['region']);
    });

    it('puts each error on its field, custom fields under customFields', () => {
        assert.deepEqual(fieldErrors(() => assertStageChange(rules, { from: 'Qualification', to: 'Demo', values: { description: '', customFields: { region: '' } } })), [
            'description: Required to move to Demo.',
            'customFields.region: Required to move to Demo.',
        ]);
        assert.deepEqual(fieldErrors(() => assertStageChange(rules, { from: 'Qualification', to: 'Closed Won', values: {} })), [
            "salesStage: Closed Won can't follow Qualification. Pick Demo.",
        ]);
        assert.deepEqual(fieldErrors(() => assertStageChange(rules, { from: 'Qualification', to: 'Demo', values: { description: 'x', customFields: { region: 'North' } } })), []);
    });

    it('lets an undo put a record back as it was', () => {
        const undo = () => runAsRevertOf({ id: '1', entityType: 'Opportunity', entityId: 'o1' }, () => assertStageChange(rules, { from: 'Qualification', to: 'Closed Won', values: {} }));
        assert.deepEqual(fieldErrors(undo), []);
    });
});
