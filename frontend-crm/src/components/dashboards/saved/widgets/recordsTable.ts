import { isConditionGroup, type ConditionGroup, type ConditionRule } from '@/lib/conditions/conditions';
import { dataDefinition } from '@/components/reports/reportChart';
import { pathsShown } from '@/components/reports/reportPaths';
import { defaultDefinition } from '@/components/reports/reportUi';
import type { DashboardPeople, PeopleChoice, WidgetFilters } from '@/types/dashboard.types';
import { MAX_REPORT_CONDITION_DEPTH, type ReportCatalog, type ReportConditions, type ReportDefinition, type SummaryDefinition, type TableDefinition } from '@/types/report.types';

/** How the records behind a mark of a report dashlet are asked for: the report as a table, narrowed to the page's people and period as the dashlet itself was. */

const DATE_WORDS = /^(before|after|today|yesterday|tomorrow|this_|last_|next_|within_|older_)/;
/** Counted in days from a record's dates. */
const AGES: ReadonlySet<string> = new Set(['ageDays', 'unmodifiedDays']);

const testsDates = ({ conditions }: ConditionGroup, dates: ReadonlySet<string>): boolean =>
    conditions.some((node) => (isConditionGroup(node) ? testsDates(node, dates) : DATE_WORDS.test(node.op) || dates.has(node.field) || AGES.has(node.field)));

/** The report has dates of its own (backend `autoPeriodField`): it tests one of the `dates` of its records, or groups against today. */
export function keepsDates(definition: ReportDefinition, dates: readonly { key: string }[]): boolean {
    const groups = definition.kind === 'summary' ? definition.groups : definition.chartBy ? [definition.chartBy] : [];
    return groups.some(({ bucket }) => bucket === 'due') || Boolean(definition.conditions && testsDates(definition.conditions, new Set(dates.map(({ key }) => key))));
}

/** The owners the page's people stand for; null when they can't be named: somebody who may pick anyone has a team that isn't listed anywhere. */
function ownersOf(choice: PeopleChoice, viewer: string, people: DashboardPeople): string[] | null {
    if (choice.kind === 'user') return [choice.username];
    if (choice.kind === 'team') return people.users.length === people.team ? [viewer, ...people.users.map(({ username }) => username)] : null;
    return [viewer];
}

/** What the page narrowed a dashlet to, as tests on its records: the same ones the server put on the report. */
export function pageTests(reached: WidgetFilters, choice: PeopleChoice, viewer: string, people: DashboardPeople): ConditionRule[] | null {
    const owners = reached.people ? ownersOf(choice, viewer, people) : [];
    if (!owners) return null;
    return [
        ...(owners.length ? [{ field: 'assignedTo', op: 'in' as const, values: owners }] : []),
        ...(reached.period ? [{ field: reached.period.field, op: 'between' as const, value: reached.period.from, value2: reached.period.to }] : []),
    ];
}

const depthOf = ({ conditions }: ConditionGroup): number => 1 + Math.max(0, ...conditions.map((node) => (isConditionGroup(node) ? depthOf(node) : 0)));

/** The report's own conditions with the page's on top; undefined when they are nested too deep to add any. */
function narrowed(own: ReportConditions, tests: readonly ConditionRule[]): ReportConditions | undefined {
    if (!tests.length) return own;
    if (!own?.conditions.length) return { match: 'all', conditions: [...tests] };
    if (own.match === 'all') return { ...own, conditions: [...own.conditions, ...tests] };
    return depthOf(own) < MAX_REPORT_CONDITION_DEPTH ? { match: 'all', conditions: [own, ...tests] } : undefined;
}

/** What a record is called: the first of these fields that its form has. */
const NAMES = ['name', 'subject', 'ticketSubject', 'productName', 'organizationName'] as const;
/** How far it is: `salesStage`, `ticketStatus`. */
const STANDING = /(status|stage)$/i;

/** The column of the date a period goes by: the record's own dates carry a prefix there. */
export const dateColumn = (field: string, columns: readonly { key: string }[]): string | undefined => columns.find(({ key }) => key === field || key === `record.${field}`)?.key;

/** The few columns by which a record of a summary is recognised; those the viewer can't see are left out. */
function listColumns({ columns }: ReportCatalog, { measures }: SummaryDefinition, dated: string | null): string[] {
    const own = columns.filter(({ link }) => !link);
    const standing = own.find(({ key, type }) => type === 'select' && STANDING.test(key))?.key;
    const wanted = ['record.number', NAMES.find((name) => own.some(({ key }) => key === name)), 'organizationName', 'companyName', 'contractTitle', standing, 'assignedTo', measures[0]?.fieldKey, dated && dateColumn(dated, own)];
    return [...new Set(wanted)].flatMap((key) => own.find((column) => column.key === key)?.key ?? []);
}

/**
 * The table that lists the report's records: with a table report's own columns, or the few a record of a summary is known
 * by. `dated`: the date field the page's period goes by. Null when it can't be put together.
 */
export function recordsTable(definition: ReportDefinition, catalog: ReportCatalog, tests: readonly ConditionRule[], dated: string | null): TableDefinition | null {
    const conditions = narrowed(definition.conditions, tests);
    if (conditions === undefined) return null;
    if (definition.kind === 'table') return { ...dataDefinition(definition), conditions };
    const plain = defaultDefinition('table', catalog) as TableDefinition;
    const columns = listColumns(catalog, definition, dated);
    // A summary counts one row for each related record its groupings and totals name: so does the list.
    return { ...plain, columns: columns.length ? columns : plain.columns, conditions, childTotals: definition.childTotals, rowPaths: [...pathsShown(definition)] };
}
