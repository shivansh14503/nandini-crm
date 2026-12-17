import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reportCatalog } from '../reports/report.catalog.js';
import type { SummaryRow } from '../reports/report.run.js';
import { unknownDefinitionKeys } from '../reports/report.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { periodFieldsOf } from './dashboard.filters.js';
import { PIPELINE_REPORTS, pipelineSchema, pipelineStages, winsOf } from './dashboard.pipeline.js';

/** The Pipeline widget (Jira CRM-599): what it counts reads on the built-in forms, the stages it lists, the wins it finds. */

const option = (value: string, sortOrder: number, isActive = true) => ({ value, label: value, sortOrder, isActive });
const row = (stage: string, count: number, amount: number): SummaryRow => ({ keys: [{ value: stage, label: stage }], count, values: [amount] });
const change = (entityId: string, at: string, changes: unknown) => ({ entityId, createdAt: new Date(at), changesJson: typeof changes === 'string' ? changes : JSON.stringify(changes) });

describe('pipeline', () => {
    it('counts only fields the built-in opportunity form has, won deals by a date it has', () => {
        const catalog = reportCatalog(BUILT_IN_FORM_CONFIGS, 'opportunities');
        assert.deepEqual(unknownDefinitionKeys(PIPELINE_REPORTS.open, catalog), []);
        assert.deepEqual(unknownDefinitionKeys(PIPELINE_REPORTS.won, catalog), []);
        assert.ok(periodFieldsOf(BUILT_IN_FORM_CONFIGS, 'opportunities').some((field) => field.key === 'updatedAt'));
    });

    it('takes the page’s people and period, everyone of all time when left out', () => {
        assert.deepEqual(pipelineSchema.parse({}), { people: { kind: 'everyone' }, period: { preset: 'all' } });
    });

    it('lists every open stage in the dropdown’s order, an empty one too, and no closed stage', () => {
        const options = [option('Negotiation', 3), option('Qualification', 1), option('Closed Won', 4), option('Closed Lost', 5), option('Demo', 2)];
        const rows = [row('Negotiation', 2, 900), row('Qualification', 5, 1200)];
        assert.deepEqual(pipelineStages(options, rows), [
            { value: 'Qualification', label: 'Qualification', count: 5, amount: 1200 },
            { value: 'Demo', label: 'Demo', count: 0, amount: 0 },
            { value: 'Negotiation', label: 'Negotiation', count: 2, amount: 900 },
        ]);
    });

    it('keeps a stage deals still hold after the dropdown stopped offering it, last', () => {
        const options = [option('Qualification', 1), option('Trial', 2, false)];
        const rows = [row('Trial', 1, 50), row('Legacy', 2, 70), row('Qualification', 1, 10), row('', 4, 0)];
        assert.deepEqual(
            pipelineStages(options, rows).map((stage) => [stage.value, stage.count]),
            [
                ['Qualification', 1],
                ['Trial', 1],
                ['Legacy', 2],
            ],
        );
    });

    it('finds the deals a stage change moved to Closed Won, each once at its latest moment', () => {
        const wins = winsOf([
            change('o2', '2026-12-17T09:00:00Z', { salesStage: { from: 'Negotiation', to: 'Closed Won' }, remarks: { from: '', to: 'PO in hand' } }),
            change('o1', '2026-12-17T08:00:00Z', { salesStage: { from: 'Closed Won', to: 'Negotiation' } }),
            change('O2', '2026-12-16T08:00:00Z', { salesStage: { from: 'Demo', to: 'Closed Won' } }),
            change('o3', '2026-12-16T07:00:00Z', { salesStage: { from: 'Demo', to: 'Closed Lost' } }),
            change('o4', '2026-12-16T06:00:00Z', 'not json'),
            change('o1', '2026-12-15T06:00:00Z', { salesStage: { from: 'Demo', to: 'Closed Won' } }),
        ]);
        assert.deepEqual(
            wins.map((win) => [win.id, win.wonAt.toISOString()]),
            [
                ['o2', '2026-12-17T09:00:00.000Z'],
                ['o1', '2026-12-15T06:00:00.000Z'],
            ],
        );
    });
});
