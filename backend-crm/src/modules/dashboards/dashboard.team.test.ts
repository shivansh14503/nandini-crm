import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isConditionGroup, type ConditionGroup, type ConditionRule } from '../conditions/core/conditions.js';
import { DEFAULT_FIELDS, MODULE_TABS } from '../form-configs/formConfig.defaults.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { reportCatalog } from '../reports/report.catalog.js';
import { unknownDefinitionKeys } from '../reports/report.service.js';
import type { SummaryRow } from '../reports/report.run.js';
import { periodFieldsOf } from './dashboard.filters.js';
import { TEAM_BOARD_QUERIES, TEAM_BOARDS, tallyTeam, teamBoardSchema, type ColumnRows } from './dashboard.team.js';

/** The team widgets (Jira CRM-598): what each board counts reads on the built-in forms, and how people are put side by side. */

const configs = {
    categories: [],
    fieldsByModule: Object.fromEntries(
        Object.keys(MODULE_TABS).map((module) => [
            module,
            DEFAULT_FIELDS.filter((f) => f.module === module).map(
                (f) =>
                    ({
                        ...f,
                        id: `${module}.${f.fieldKey}`,
                        tabLabel: null,
                        sectionKey: f.sectionLabel,
                        isSystem: true,
                        isActive: true,
                        isVisibleInForm: true,
                        isDeleted: false,
                        dropdownCategoryId: null,
                        dropdownCategoryKey: f.dropdownCategoryKey ?? null,
                    }) as unknown as FormFieldDefinitionDto,
            ),
        ]),
    ),
    moduleTabs: MODULE_TABS,
    moduleSettings: {},
} as unknown as FormConfigsPayload;

const rulesOf = (group: ConditionGroup | null | undefined): ConditionRule[] => (group?.conditions ?? []).flatMap((node) => (isConditionGroup(node) ? rulesOf(node) : [node]));

const row = (owner: string, label: string, count: number, value: number | null = null, second?: string): SummaryRow => ({
    keys: [{ value: owner, label }, ...(second ? [{ value: second, label: second }] : [])],
    count,
    values: value === null ? [] : [value],
});
const counted: ColumnRows['cell'] = (r) => ({ count: r.count, value: r.count });

describe('team boards', () => {
    it('count only fields the built-in forms have, by a date the module has', () => {
        for (const board of TEAM_BOARDS) {
            const keys = TEAM_BOARD_QUERIES[board].flatMap((query) => query.columns.map((column) => column.key));
            assert.equal(new Set(keys).size, keys.length, `${board}: a column key twice`);
            for (const query of TEAM_BOARD_QUERIES[board]) {
                const where = `${board} › ${query.module}`;
                assert.deepEqual(unknownDefinitionKeys(query.definition, reportCatalog(configs, query.module)), [], where);
                const fieldKeys = new Set(DEFAULT_FIELDS.filter((f) => f.module === query.module).map((f) => f.fieldKey));
                for (const rule of rulesOf(query.definition.conditions)) assert.ok(fieldKeys.has(rule.field), `${where}: filter on ${rule.field}`);
                if (query.periodField) {
                    assert.ok(
                        periodFieldsOf(configs, query.module).some((field) => field.key === query.periodField),
                        `${where}: no date ${query.periodField}`,
                    );
                }
            }
        }
    });

    it('takes a board with the page’s people and period, everyone of all time when left out', () => {
        assert.deepEqual(teamBoardSchema.parse({ board: 'workload' }), { board: 'workload', people: { kind: 'everyone' }, period: { preset: 'all' } });
        assert.equal(teamBoardSchema.safeParse({ board: 'made-up' }).success, false);
    });

    it('puts each person’s figures side by side, the largest first column first', () => {
        const won: ColumnRows = { cell: (r) => ({ count: r.count, value: r.values[0] ?? 0 }), rows: [row('asha', 'Asha Rao', 2, 500), row('ravi', 'Ravi Shah', 3, 900)] };
        const leads: ColumnRows = { cell: counted, rows: [row('asha', 'Asha Rao', 7), row('meera', 'Meera Iyer', 4)] };
        assert.deepEqual(tallyTeam([won, leads], []), [
            { username: 'ravi', name: 'Ravi Shah', cells: [{ count: 3, value: 900 }, { count: 0, value: 0 }] },
            { username: 'asha', name: 'Asha Rao', cells: [{ count: 2, value: 500 }, { count: 7, value: 7 }] },
            { username: 'meera', name: 'Meera Iyer', cells: [{ count: 0, value: 0 }, { count: 4, value: 4 }] },
        ]);
    });

    it('counts a record of several owners for each of them, and leaves records of nobody out', () => {
        const deals: ColumnRows = { cell: counted, rows: [row('asha, ravi', 'Asha Rao, Ravi Shah', 2), row('Asha', 'Asha Rao', 1), row('', '(Empty)', 9)] };
        assert.deepEqual(
            tallyTeam([deals], []).map((p) => [p.username, p.name, p.cells[0].count]),
            [
                ['asha', 'Asha Rao', 3],
                ['ravi', 'Ravi Shah', 2],
            ],
        );
    });

    it('reads a column from the rows it is about (overdue of the due groups) and adds the rest up', () => {
        const rows = [row('asha', 'Asha Rao', 2, null, '1-overdue'), row('asha', 'Asha Rao', 5, null, '2-today'), row('ravi', 'Ravi Shah', 1, null, '4-later')];
        const overdue: ColumnRows = { cell: (r) => (r.keys[1]?.value === '1-overdue' ? counted(r) : null), rows };
        const open: ColumnRows = { cell: counted, rows };
        assert.deepEqual(
            tallyTeam([overdue, open], []).map((p) => [p.username, p.cells[0].value, p.cells[1].value]),
            [
                ['asha', 2, 7],
                ['ravi', 0, 1],
            ],
        );
    });

    it('lists the picked people even with nothing to count, by name', () => {
        const leads: ColumnRows = { cell: counted, rows: [row('ravi', 'Ravi Shah', 1)] };
        const seeds = [
            { username: 'zoya', name: 'Zoya Khan' },
            { username: 'Ravi', name: 'Ravi Shah' },
            { username: 'asha', name: 'Asha Rao' },
        ];
        assert.deepEqual(
            tallyTeam([leads], seeds).map((p) => p.name),
            ['Ravi Shah', 'Asha Rao', 'Zoya Khan'],
        );
    });
});
