import { chartDrawn, chartProblem, chartShape, chartSummary } from '@/components/reports/reportChartRules';
import { pathsShown } from '@/components/reports/reportPaths';
import { DATE_TYPES, defaultDefinition } from '@/components/reports/reportUi';
import { isConditionGroup, type ConditionGroup, type ConditionRule } from '@/lib/conditions/conditions';
import type { ReportWidgetSource, WidgetDto, WidgetReport, WidgetView } from '@/types/dashboard.types';
import { CRM_MODULE_LABELS } from '@/types/formConfig.types';
import type { ReportCatalog, ReportChart, ReportDefinition, ReportKind, ReportModule, SummaryDefinition, TableDefinition } from '@/types/report.types';
import { daysApart } from '../../kit/numbers';
import { formOf, formsBy, steppedBy, type ChartForm } from './chartForms';

/** A dashlet that runs a report definition while it is set up: its own copy of a report, and the setup behind each way to show it. Pure. */

/** What the records of a module are called on a dashlet that has no name of its own (backend `moduleTitle`). */
export const moduleName = (module: ReportModule): string => (module === 'sub-opportunities' ? 'Sub-opportunities' : module === 'products' ? 'Products' : CRM_MODULE_LABELS[module]);

/** What a dashlet shows, and how. */
export type What = Pick<WidgetDto, 'source' | 'view' | 'report' | 'builtin'>;

/** Records of a module by a definition that lives in the dashlet. */
export const ownWhat = (module: ReportModule, definition: ReportDefinition, view: WidgetView): What => ({
    source: { kind: 'own', module, definition },
    view,
    report: { name: moduleName(module), module, kind: definition.kind, chart: chartSummary(definition)?.chart ?? null },
    builtin: null,
});

/** A start without the fields that aren't on the company's form any more; the same object when it has them all. */
export function onForm<D extends ReportDefinition>(definition: D, catalog: ReportCatalog): D {
    const has = (options: readonly { key: string }[]) => (key: string) => options.some((option) => option.key === key);
    if (definition.kind === 'table') {
        const known = has(catalog.columns);
        if (definition.columns.every(known) && (!definition.sortBy || known(definition.sortBy))) return definition;
        const columns = definition.columns.filter(known);
        return { ...definition, columns: columns.length ? columns : (defaultDefinition('table', catalog) as TableDefinition).columns, sortBy: definition.sortBy && known(definition.sortBy) ? definition.sortBy : null };
    }
    const [groups, measures] = [definition.groups.filter(({ fieldKey }) => has(catalog.groupBy)(fieldKey)), definition.measures.filter(({ fieldKey }) => has(catalog.measures)(fieldKey))];
    if (groups.length === definition.groups.length && measures.length === definition.measures.length) return definition;
    return { ...definition, groups: groups.length || !definition.groups.length ? groups : (defaultDefinition('summary', catalog) as SummaryDefinition).groups, measures };
}

/** Paths of related modules are only worth keeping when there are any. */
const counted = ({ rowPaths, ...rest }: SummaryDefinition): SummaryDefinition => (rowPaths?.length ? { ...rest, rowPaths } : rest);

/**
 * What a view is drawn from, and so what is set for it: a list from the definition as it is, a chart and a number from
 * groups and totals, also those of a table report. Null: a chart of a table that says nothing about one.
 */
export function drawnBy(view: WidgetView, definition: ReportDefinition): ReportDefinition | null {
    if (view === 'list' || definition.kind === 'summary') return definition;
    if (view === 'chart') {
        const plotted = chartSummary(definition);
        return plotted && counted(plotted);
    }
    // It counts the rows of the list: one for each related record the columns show.
    return counted({ kind: 'summary', groups: [], measures: [], conditions: definition.conditions, childTotals: definition.childTotals, rowPaths: [...pathsShown(definition)], view: 'both', chart: 'number' });
}

/** The forms the chart of a definition can take on a card, and the one it is drawn in now: a type a report brought along can stand for one of them, or not fit its totals. */
export function chartFormsOf(definition: ReportDefinition, { groupBy }: Pick<ReportCatalog, 'groupBy'>): { value: ReportChart; options: ChartForm[] } {
    const plotted = chartSummary(definition);
    const shape = chartShape(plotted);
    const first = plotted?.groups[0];
    const by = steppedBy(first, DATE_TYPES.has(groupBy.find(({ key }) => key === first?.fieldKey)?.type ?? ''));
    return { value: formOf(chartDrawn(definition.chart, shape), by), options: formsBy(by).filter(({ value }) => chartProblem(value, shape) === null) };
}

/** The setups somebody made of one module's records while the editor is open: trying the other kind loses nothing. */
export interface Setups {
    table?: TableDefinition;
    summary?: SummaryDefinition;
}

/**
 * The setup for another way to show the same records: the present one where it is of that kind, else the one that was made
 * before, else what the present one says, else a start. The conditions, and the totals they may test, go with the records.
 */
export function setupFor(view: WidgetView, kind: ReportKind, definition: ReportDefinition, made: Setups, start: { table: TableDefinition; summary: SummaryDefinition }): ReportDefinition {
    const { conditions, childTotals } = definition;
    if (kind === 'table') return { ...(definition.kind === 'table' ? definition : (made.table ?? start.table)), conditions, childTotals };
    const there = definition.kind === 'summary' ? definition : (made.summary ?? drawnBy(view === 'number' ? 'number' : 'chart', definition));
    const setup = there?.kind === 'summary' ? there : start.summary;
    // A chart, and a list of groups, need something to group by.
    const grouped = view === 'number' || setup.groups.length ? setup : { ...setup, groups: start.summary.groups, measures: setup.measures.length ? setup.measures : start.summary.measures, chart: start.summary.chart };
    return { ...grouped, conditions, childTotals };
}

/** `between` two days of which one is today, as so many days from today on. */
function fromToday(rule: ConditionRule, today: string): ConditionRule {
    const { field, op, value, value2 } = rule;
    if (op !== 'between' || !value || !value2) return rule;
    if (value === today) return { field, op: 'within_next_days', value: String(daysApart(value, value2)) };
    return value2 === today ? { field, op: 'within_last_days', value: String(daysApart(value, value2)) } : rule;
}

/**
 * A standard report as it is meant: the server works out its "next 90 days" anew every day and sends two dates. A copy that
 * kept those would stand still, so they are written as days counted from today.
 */
export function asMeant<D extends ReportDefinition>(definition: D, today: string): D {
    const roll = (group: ConditionGroup): ConditionGroup => ({ ...group, conditions: group.conditions.map((node) => (isConditionGroup(node) ? roll(node) : fromToday(node, today))) });
    return definition.conditions ? { ...definition, conditions: roll(definition.conditions) } : definition;
}

/** The report a dashlet's own copy was made from, while the editor is open. */
export interface Origin {
    source: ReportWidgetSource;
    report: WidgetReport;
    /** The name the dashlet had of its own. */
    title: string | null;
}

/** What it takes to show the report itself again: a name the copy got from the report goes with it. */
export function backTo({ source, report, title }: Origin, widget: WidgetDto): Partial<WidgetDto> {
    const view = widget.view === 'chart' && !report.chart ? 'list' : widget.view;
    return { source, report, view, title: widget.title === report.name ? title : widget.title };
}
