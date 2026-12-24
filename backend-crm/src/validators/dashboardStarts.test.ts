/**
 * What can be set on a dashlet of the Dashboard page (frontend-crm components/dashboards/saved): what one of the viewer's own
 * starts with (edit/starts.ts), the forms its chart can take (edit/chartForms.ts), and when a time of its own counts
 * (dashlet/when.ts). Runs the frontend's pure code; the page itself has no test runner.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { PERIOD_PRESETS, periodFieldsOf, resolvePeriod, type Period } from '../modules/dashboards/dashboard.filters.js';
import type { FormConfigsPayload } from '../modules/form-configs/formConfig.service.js';
import { reportCatalog } from '../modules/reports/report.catalog.js';
import { REPORT_CHARTS, REPORT_MODULES, reportDefinitionSchema, type ReportChart, type ReportDefinition, type ReportModule } from '../modules/reports/report.definition.js';
import { unknownDefinitionKeys } from '../modules/reports/report.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../modules/reports/report.testing.js';

const SAVED = path.resolve(import.meta.dirname, '../../../frontend-crm/src/components/dashboards/saved');
const skip = existsSync(SAVED) ? false : `${SAVED} not found`;
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(path.join(SAVED, file)).href)) as T;

interface Starts {
    startDate(module: ReportModule): string | null;
    startTable(module: ReportModule, shows: () => boolean): ReportDefinition;
    startSummary(module: ReportModule): ReportDefinition;
}

// The fields must be on the built-in forms: one that was renamed there would be missing from the start, and a save would refuse it.
describe('what a new dashlet starts with', { skip }, () => {
    for (const module of REPORT_MODULES) {
        it(`${module}: fields of the built-in form only`, async () => {
            const { startDate, startTable, startSummary } = await load<Starts>('edit/starts.ts');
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
        const { startTable } = await load<Starts>('edit/starts.ts');
        const columns = (shows: boolean) => {
            const definition = startTable('tickets', () => shows);
            return definition.kind === 'table' ? definition.columns : [];
        };
        assert.ok(columns(true).includes('record.number'));
        assert.ok(!columns(false).includes('record.number'));
    });
});

interface ChartForms {
    formsBy(by: { fieldKey: string; bucket?: string } | undefined): { value: ReportChart; label: string }[];
    formOf(chart: ReportChart, by: { fieldKey: string; bucket?: string } | undefined): ReportChart;
    steppedBy(by: { fieldKey: string; bucket?: string } | undefined, dated: boolean): { fieldKey: string; bucket?: string } | undefined;
}

describe('the forms the chart of a dashlet can take', { skip }, () => {
    const COUNTED_BY = { stage: { fieldKey: 'salesStage' }, month: { fieldKey: 'createdAt', bucket: 'month' }, due: { fieldKey: 'dueDate', bucket: 'due' }, nothing: undefined };

    it('are different pictures, and any type a report brings along shows as one of them', async () => {
        const { formsBy, formOf } = await load<ChartForms>('edit/chartForms.ts');
        for (const [name, by] of Object.entries(COUNTED_BY)) {
            const offered = formsBy(by).map(({ value }) => value);
            assert.deepEqual([...new Set(offered.map((form) => formOf(form, by)))], offered, name);
            for (const chart of REPORT_CHARTS) assert.ok(offered.includes(formOf(chart, by)), `${chart} by ${name}`);
        }
    });

    it('go by the calendar only where the chart does', async () => {
        const { formsBy } = await load<ChartForms>('edit/chartForms.ts');
        const names = (by: Parameters<ChartForms['formsBy']>[0]) => formsBy(by).map(({ label }) => label).join(', ');
        assert.equal(names(COUNTED_BY.month), 'Columns, Line, Stacked, Number');
        assert.equal(names(COUNTED_BY.stage), 'Bars, Parts of a whole, Steps, Stacked, Number');
        assert.equal(names(COUNTED_BY.due), names(COUNTED_BY.stage));
    });

    it('take a date that says no step for months, as the server runs it', async () => {
        const { steppedBy } = await load<ChartForms>('edit/chartForms.ts');
        assert.deepEqual(steppedBy({ fieldKey: 'createdAt' }, true), COUNTED_BY.month);
        for (const by of [COUNTED_BY.month, COUNTED_BY.due]) assert.equal(steppedBy(by, true), by);
        for (const by of [COUNTED_BY.stage, COUNTED_BY.nothing]) assert.equal(steppedBy(by, false), by);
    });
});

type Kind = 'period' | 'days' | 'date';
interface Spec {
    time: Kind | null;
    timedParts: string[] | null;
    parts: { choices: { key: string; of?: ReportModule[] }[] } | null;
    modules: ReportModule[];
}
interface When {
    kindFor(spec: Spec, shown: string[]): Kind | null;
    tellApart(spec: Spec, shown: string[]): { timed: string[]; now: string[] };
    datedModule(spec: Spec): ReportModule | null;
    pickedDate(spec: Spec, periodField: string | null): string | null;
    ticketColumn(date: string): string;
    countedTime(kind: Kind | null, widget: { period: Period | null; followsPeriod: boolean }): Period | null;
    liesAhead(period: Period, today: string): boolean;
}

describe('the time of a dashlet', { skip }, () => {
    const TILES: Spec = { time: 'period', timedParts: ['response', 'resolution'], parts: { choices: ['late', 'open', 'response', 'resolution'].map((key) => ({ key })) }, modules: ['tickets'] };
    const PUSH: Spec = { time: 'date', timedParts: ['expiring'], parts: { choices: [{ key: 'quiet', of: ['opportunities'] }, { key: 'expiring', of: ['quotations'] }] }, modules: ['opportunities', 'quotations'] };
    const QUEUE: Spec = { time: 'date', timedParts: null, parts: null, modules: ['tickets'] };
    const week: Period = { preset: 'last_week' };

    it('counts only while something that shows goes by it', async () => {
        const { kindFor, tellApart, countedTime } = await load<When>('dashlet/when.ts');
        const time = (spec: Spec, shown: string[]) => countedTime(kindFor(spec, shown), { period: week, followsPeriod: true });
        assert.deepEqual(time(TILES, ['late', 'open', 'response']), week);
        assert.equal(time(TILES, ['late', 'open']), null);
        assert.equal(time(PUSH, ['quiet']), null);
        assert.deepEqual(time(PUSH, ['quiet', 'expiring']), week);
        assert.deepEqual(time(QUEUE, []), week);
        assert.deepEqual(tellApart(TILES, ['open', 'response', 'late']), { timed: ['response'], now: ['open', 'late'] });
        assert.deepEqual(tellApart(QUEUE, []), { timed: [], now: [] });
    });

    it('goes by a date of the records it is about', async () => {
        const { datedModule } = await load<When>('dashlet/when.ts');
        assert.deepEqual([PUSH, QUEUE, TILES].map(datedModule), ['quotations', 'tickets', null]);
    });

    it('takes no date of other records for the one that was picked', async () => {
        const { pickedDate } = await load<When>('dashlet/when.ts');
        const dates = (module: ReportModule) => periodFieldsOf(BUILT_IN_FORM_CONFIGS, module).map(({ key }) => key);
        assert.ok(dates('opportunities').includes('nextFollowupDate') && !dates('quotations').includes('nextFollowupDate'));
        assert.equal(pickedDate(PUSH, 'nextFollowupDate'), null);
        assert.deepEqual([...dates('quotations'), null].map((date) => pickedDate(PUSH, date)), [...dates('quotations'), null]);
        assert.equal(pickedDate({ ...QUEUE, modules: ['opportunities'] }, 'nextFollowupDate'), 'nextFollowupDate');
    });

    it('names the column of any date of a ticket, one an admin added included', async () => {
        const { ticketColumn } = await load<When>('dashlet/when.ts');
        const tickets = BUILT_IN_FORM_CONFIGS.fieldsByModule.tickets;
        const added = { ...tickets.find(({ fieldKey }) => fieldKey === 'dueDate')!, id: 'visit', fieldKey: 'visit_date', label: 'Visit Date', isSystem: false };
        const configs: FormConfigsPayload = { ...BUILT_IN_FORM_CONFIGS, fieldsByModule: { ...BUILT_IN_FORM_CONFIGS.fieldsByModule, tickets: [...tickets, added] } };
        const columns = reportCatalog(configs, 'tickets').columns.map(({ key }) => key);
        const dates = periodFieldsOf(configs, 'tickets').map(({ key }) => key);
        assert.ok(dates.includes('visit_date'));
        for (const date of dates) assert.ok(columns.includes(ticketColumn(date)), date);
    });

    it('is every date where neither a period nor the page’s was kept, for what covers a period', async () => {
        const { countedTime } = await load<When>('dashlet/when.ts');
        assert.deepEqual(countedTime('period', { period: null, followsPeriod: false }), { preset: 'all' });
        assert.equal(countedTime('period', { period: null, followsPeriod: true }), null);
        for (const kind of ['days', 'date'] as const) for (const followsPeriod of [true, false]) for (const period of [null, { preset: 'all' } as const]) assert.equal(countedTime(kind, { period, followsPeriod }), null);
    });

    it('lies ahead when it begins today or later and goes on after today', async () => {
        const { liesAhead } = await load<When>('dashlet/when.ts');
        // A Wednesday in the middle of a month, of a quarter and of the financial year.
        const today = '2026-11-18';
        for (const preset of PERIOD_PRESETS) {
            if (preset === 'custom') continue;
            const range = resolvePeriod({ preset }, today, 4)?.range;
            assert.equal(liesAhead({ preset }, today), Boolean(range && range.from >= today && range.to > today), preset);
        }
        const custom = (from: string, to: string) => liesAhead({ preset: 'custom', from, to }, today);
        assert.deepEqual([custom(today, '2026-11-25'), custom('2026-11-19', '2026-11-19'), custom(today, today), custom('2026-11-17', '2026-11-25')], [true, true, false, false]);
    });
});
