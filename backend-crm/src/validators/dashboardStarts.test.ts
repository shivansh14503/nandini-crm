/**
 * A dashlet of the viewer's own starts with the usual columns, date and chart of its module (frontend-crm
 * components/dashboards/saved/edit/starts.ts). They must be on the built-in forms: a field that was renamed there would
 * leave the start without it, and a save would refuse it.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { periodFieldsOf } from '../modules/dashboards/dashboard.filters.js';
import { reportCatalog } from '../modules/reports/report.catalog.js';
import { REPORT_MODULES, reportDefinitionSchema, type ReportDefinition, type ReportModule } from '../modules/reports/report.definition.js';
import { unknownDefinitionKeys } from '../modules/reports/report.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../modules/reports/report.testing.js';

const STARTS = path.resolve(import.meta.dirname, '../../../frontend-crm/src/components/dashboards/saved/edit/starts.ts');
const skip = existsSync(STARTS) ? false : `${STARTS} not found`;

interface Starts {
    startDate(module: ReportModule): string | null;
    startTable(module: ReportModule, shows: () => boolean): ReportDefinition;
    startSummary(module: ReportModule): ReportDefinition;
}

describe('what a new dashlet starts with', { skip }, () => {
    const loaded = skip ? null : (import(pathToFileURL(STARTS).href) as Promise<Starts>);

    for (const module of REPORT_MODULES) {
        it(`${module}: fields of the built-in form only`, async () => {
            const { startDate, startTable, startSummary } = (await loaded)!;
            const catalog = reportCatalog(BUILT_IN_FORM_CONFIGS, module);
            for (const definition of [startTable(module, () => true), startSummary(module)]) {
                assert.deepEqual(reportDefinitionSchema.parse(definition), definition);
                assert.deepEqual(unknownDefinitionKeys(definition, catalog), []);
            }
            const date = startDate(module);
            assert.ok(date === null || periodFieldsOf(BUILT_IN_FORM_CONFIGS, module).some(({ key }) => key === date), `${date} is a date of it`);
        });
    }

    it('leaves the record number out while the company shows none', async () => {
        const { startTable } = (await loaded)!;
        const columns = (shows: boolean) => {
            const definition = startTable('tickets', () => shows);
            return definition.kind === 'table' ? definition.columns : [];
        };
        assert.ok(columns(true).includes('record.number'));
        assert.ok(!columns(false).includes('record.number'));
    });
});
