import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { formFieldsOf } from '../form-configs/virtualForms.js';
import { reportCatalog } from './report.catalog.js';
import { REPORT_MODULES, type ReportModule } from './report.definition.js';
import { REPORT_QUERIES } from './report.queries.js';
import { BUILT_IN_FORM_CONFIGS } from './report.testing.js';

/** Every grouping the report builder offers runs: a field that can be picked must never answer "The report can't group by …". */

const admin: AuthUser = { id: 1, username: 'admin', role: 'Super Admin' };
const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown): void {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

/** The SQL of the last summary asked for. */
let asked: string[];

beforeEach(() => {
    asked = [];
    for (const name of Object.keys(Prisma.ModelName)) stub(`${name[0].toLowerCase()}${name.slice(1)}`, new Proxy({}, { get: (_, method) => async () => (method === 'findMany' ? [] : null) }));
    stub('$queryRaw', async (query: Prisma.Sql) => {
        asked.push(query.sql ?? '');
        return [];
    });
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    for (const read of ['getOrSet', 'getOrSetGuarded'] as const) mock.method(cacheService, read, async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
});

describe('the groupings a report offers', () => {
    for (const module of REPORT_MODULES) {
        it(`${module}: each of them runs`, async () => {
            const refused: string[] = [];
            for (const { key, label } of reportCatalog(BUILT_IN_FORM_CONFIGS, module).groupBy) {
                await REPORT_QUERIES[module].aggregate({ groups: [{ fieldKey: key }], measures: [], conditions: null, maxRows: 10 }, admin).catch((error: Error) => refused.push(`${key} (${label}): ${error.message}`));
            }
            assert.deepEqual(refused, []);
        });
    }

    const groupedBy = async (module: ReportModule, fieldKey: string) => {
        asked = [];
        await REPORT_QUERIES[module].aggregate({ groups: [{ fieldKey, bucket: 'day' }], measures: [], conditions: null, maxRows: 10 }, admin);
        return asked.join('\n');
    };

    it('takes a value that is kept elsewhere from there', async () => {
        assert.match(await groupedBy('tickets', 'team'), /SELECT \[g\]\.\[name\] FROM \[dbo\]\.\[SecurityGroups\].*\[t\]\.\[teamId\]/);
        assert.match(await groupedBy('quotations', 'tradeName'), /SELECT \[org\]\.\[tradeName\] FROM \[dbo\]\.\[Organization\].*\[q\]\.\[organizationId\]/);
        assert.match(await groupedBy('activities', 'videoMeeting'), /CASE \[a\]\.\[conferenceProvider\]/);
    });

    // The Filter dialog and the conditions offer every field but uploaded files; one without a value filters nothing out.
    it('has a value to filter by for every field of a form', async () => {
        const missing: string[] = [];
        for (const module of REPORT_MODULES) {
            const conditions = formFieldsOf(BUILT_IN_FORM_CONFIGS, module).filter(({ fieldType }) => fieldType !== 'file' && fieldType !== 'checkbox').map(({ fieldKey }) => ({ field: fieldKey, op: 'not_empty' as const }));
            const problems = await REPORT_QUERIES[module].conditionProblems({ conditions: { match: 'all', conditions } }, admin);
            missing.push(...problems.map(({ message }) => `${module}: ${message}`));
        }
        assert.deepEqual(missing, []);
    });

    it('doesn’t offer a list of people', () => {
        assert.ok(!reportCatalog(BUILT_IN_FORM_CONFIGS, 'activities').groupBy.some(({ key }) => key === 'attendees'));
    });

    it('adds no time zone to a date that holds the wall clock', async () => {
        assert.doesNotMatch(await groupedBy('tickets', 'dueDate'), /DATEADD/);
        assert.doesNotMatch(await groupedBy('contracts', 'renewalReminderDate'), /DATEADD/);
        // A moment does move to the business clock.
        assert.match(await groupedBy('activities', 'startAt'), /DATEADD\(MINUTE, 330/);
    });
});
