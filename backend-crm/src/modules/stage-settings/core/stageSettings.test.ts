import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    allowedNextStages,
    compactStageSettings,
    readStageSettings,
    resolveStage,
    resolveStages,
    stageChangeIssues,
    stageEntryFields,
    stageOutcome,
    stageSettingsIssues,
    type StageOptionInput,
} from './stageSettings.js';

const opt = (id: string, value: string, meta: Record<string, unknown> | null = null, sortOrder = 0): StageOptionInput => ({ id, value, label: value, meta, sortOrder, isActive: true });

describe('stage outcomes', () => {
    it('follow the CRM closing rules', () => {
        assert.equal(stageOutcome('leads', opt('a', 'Converted')), 'won');
        assert.equal(stageOutcome('leads', opt('a', 'Unqualified / Lost', { closesLead: true })), 'lost');
        assert.equal(stageOutcome('leads', opt('a', 'Qualified')), 'open');
        assert.equal(stageOutcome('opportunities', opt('a', 'Closed Won')), 'won');
        assert.equal(stageOutcome('opportunities', opt('a', ' Closed Lost ')), 'lost');
        assert.equal(stageOutcome('opportunities', opt('a', 'Negotiation')), 'open');
        assert.equal(stageOutcome('quotations', opt('a', 'Won it', { quoteStageRule: 'confirmed' })), 'won');
        assert.equal(stageOutcome('quotations', opt('a', 'Lost', { quoteStageRule: 'closed_lost' })), 'lost');
        assert.equal(stageOutcome('quotations', opt('a', 'Revised', { quoteStageRule: 'revised' })), 'closed');
        assert.equal(stageOutcome('quotations', opt('a', 'Draft', { quoteStageRule: 'draft' })), 'open');
    });

    it('fix the probability and forecast of closed stages', () => {
        const won = resolveStage('opportunities', opt('w', 'Closed Won', { stage: { probability: 40, forecast: 'commit' } }));
        assert.deepEqual([won.probability, won.forecast], [100, 'won']);
        const lost = resolveStage('opportunities', opt('l', 'Closed Lost', { stage: { probability: 40 } }));
        assert.deepEqual([lost.probability, lost.forecast], [0, 'lost']);
        const open = resolveStage('opportunities', opt('n', 'Negotiation', { stage: { probability: 60, forecast: 'best_case' } }));
        assert.deepEqual([open.probability, open.forecast], [60, 'best_case']);
        assert.equal(resolveStage('opportunities', opt('d', 'Demo')).forecast, 'pipeline');
    });

    it('a Converted lead and Quote Stages take no entry fields or next stages', () => {
        const converted = resolveStage('leads', opt('c', 'Converted', { stage: { requiredFields: ['mobile'], nextStages: ['x'] } }));
        assert.deepEqual([converted.systemSet, converted.requiredFields, converted.nextStages], [true, [], []]);
        const quote = resolveStage('quotations', opt('q', 'Draft', { stage: { requiredFields: ['x'] } }));
        assert.deepEqual([quote.systemSet, quote.requiredFields], [true, []]);
    });
});

describe('stored settings', () => {
    it('read malformed values as not set', () => {
        assert.deepEqual(readStageSettings({ stage: { probability: 101, forecast: 'won', requiredFields: ['ok', 3, 'ok', 'bad key'], nextStages: 'x' } }), {
            probability: null,
            forecast: null,
            requiredFields: ['ok'],
            nextStages: [],
        });
        assert.deepEqual(readStageSettings(null), { probability: null, forecast: null, requiredFields: [], nextStages: [] });
    });

    it('validate what an admin saves', () => {
        assert.deepEqual(stageSettingsIssues({ probability: 50, forecast: 'commit', requiredFields: ['mobile'], nextStages: ['a-1'] }), []);
        assert.deepEqual(stageSettingsIssues(undefined), []);
        const paths = stageSettingsIssues({ probability: 50.5, forecast: 'won', requiredFields: ['a', 'a'], nextStages: [1], extra: true }).map((i) => i.path.join('.'));
        assert.deepEqual(paths.sort(), ['extra', 'forecast', 'nextStages.0', 'probability', 'requiredFields.1']);
        assert.equal(stageSettingsIssues('x').length, 1);
    });

    it('compact away what is not set', () => {
        assert.equal(compactStageSettings({ probability: null, forecast: 'pipeline', requiredFields: [], nextStages: [] }), undefined);
        assert.deepEqual(compactStageSettings({ probability: 0, forecast: 'commit', requiredFields: ['a'], nextStages: [] }), { probability: 0, forecast: 'commit', requiredFields: ['a'] });
    });
});

describe('stage changes', () => {
    const stages = resolveStages('opportunities', [
        opt('q', 'Qualification', { stage: { nextStages: ['d', 'l'] } }, 10),
        opt('d', 'Demo', { stage: { requiredFields: ['description', 'region', 'gone'] } }, 20),
        opt('n', 'Negotiation', { stage: { nextStages: ['gone-option'] } }, 30),
        opt('w', 'Closed Won', null, 40),
        opt('l', 'Closed Lost', { stage: { requiredFields: ['remarks'] } }, 50),
        { ...opt('x', 'Archived'), isActive: false },
    ]);
    const formFields = new Set(['description', 'region', 'remarks']);
    const issues = (from: string | null, to: string, values: Record<string, unknown> = {}) =>
        stageChangeIssues({ module: 'opportunities', stages, from, to, values, formFields });

    it('only active stages, in order', () => {
        assert.deepEqual(stages.map((s) => s.value), ['Qualification', 'Demo', 'Negotiation', 'Closed Won', 'Closed Lost']);
    });

    it('refuse a stage the current one does not allow next', () => {
        assert.deepEqual(issues('Qualification', 'Closed Won'), [{ field: 'salesStage', message: "Closed Won can't follow Qualification. Pick Demo, Closed Lost." }]);
        assert.deepEqual(issues('qualification', 'Closed Lost', { remarks: 'Budget' }), []);
        // A list naming only removed options allows any stage.
        assert.deepEqual(issues('Negotiation', 'Closed Won'), []);
        assert.deepEqual(allowedNextStages(stages, 'Demo'), null);
    });

    it('need the fields of the stage entered, ignoring fields no longer on the form', () => {
        assert.deepEqual(issues('Qualification', 'Demo', { description: ' ', region: [] }), [
            { field: 'description', message: 'Required to move to Demo.' },
            { field: 'region', message: 'Required to move to Demo.' },
        ]);
        assert.deepEqual(issues(null, 'Demo', { description: 'x', region: ['North'] }), []);
        assert.deepEqual(issues(null, 'Closed Lost', { remarks: [{ email: '' }] }), [{ field: 'remarks', message: 'Required to move to Closed Lost.' }]);
    });

    it('check nothing when the stage stays or is unknown', () => {
        assert.deepEqual(issues('Demo', 'demo'), []);
        assert.deepEqual(issues('Qualification', 'Archived'), []);
        assert.deepEqual(stageChangeIssues({ module: 'quotations', stages, from: 'Qualification', to: 'Closed Won', values: {}, formFields }), []);
    });

    it('offer active form fields except the stage field as entry fields', () => {
        const field = (fieldKey: string, extra: Partial<{ isActive: boolean; isVisibleInForm: boolean; isDeleted: boolean }> = {}) => ({
            fieldKey,
            label: fieldKey,
            isActive: true,
            isVisibleInForm: true,
            isDeleted: false,
            ...extra,
        });
        const fields = [field('salesStage'), field('remarks'), field('hidden', { isVisibleInForm: false }), field('old', { isActive: false }), field('gone', { isDeleted: true })];
        assert.deepEqual(stageEntryFields('opportunities', fields).map((f) => f.fieldKey), ['remarks']);
    });
});
