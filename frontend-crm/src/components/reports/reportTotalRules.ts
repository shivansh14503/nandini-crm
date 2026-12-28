import { isConditionGroup, type ConditionGroup, type ConditionNode } from '@/lib/conditions/conditions';
import {
    childKey,
    MEASURE_FNS,
    type ChildFn,
    type ChildTotal,
    type ReportCatalog,
    type ReportChildModule,
    type ReportConditions,
    type ReportDefinition,
    type ReportMeasureOption,
} from '@/types/report.types';

/**
 * A report's totals of child records (RPT-08, Jira CRM-401), as the builder offers them. Pure, and the same rules as
 * the server's backend-crm/src/modules/reports/report.children.ts: a total can be worked out while its child module
 * still links to the report's module (and the reader can view it) and its number field is still on that form.
 */

/** The picker group of a report's totals (backend CHILD_TOTALS_GROUP). */
export const CHILD_TOTALS_GROUP = 'Related totals';

/** A total the reader can work out. */
export interface ResolvedTotal {
    total: ChildTotal;
    child: ReportChildModule;
    /** `child.<id>`. */
    key: string;
    label: string;
    /** A rupee amount. */
    money: boolean;
}

export const childModuleOf = (catalog: Pick<ReportCatalog, 'children'>, total: Pick<ChildTotal, 'module' | 'link'>): ReportChildModule | undefined =>
    catalog.children.find((c) => c.module === total.module && c.link === total.link);

/** How a total reads when it has no label of its own: "Number of Opportunities", "Sum of Opportunities › Grand Total". */
export function defaultTotalLabel(fn: ChildFn, child: Pick<ReportChildModule, 'label'>, measure: Pick<ReportMeasureOption, 'label'> | undefined): string {
    const name = MEASURE_FNS.find((f) => f.value === fn)?.label;
    return fn === 'count' || !measure || !name ? `Number of ${child.label}` : `${name} of ${child.label} › ${measure.label}`;
}

/** The totals the reader can work out, in the report's order. */
export function resolveTotals(catalog: Pick<ReportCatalog, 'children'>, totals: readonly ChildTotal[]): ResolvedTotal[] {
    return totals.flatMap((total): ResolvedTotal[] => {
        const child = childModuleOf(catalog, total);
        if (!child) return [];
        const measure = total.fn === 'count' ? undefined : child.measures.find((m) => m.key === total.fieldKey);
        if (total.fn !== 'count' && !measure) return [];
        return [{ total, child, key: childKey(total.id), label: total.label ?? defaultTotalLabel(total.fn, child, measure), money: Boolean(measure?.money) }];
    });
}

/** The catalog with the report's totals as columns and as a summary's totals, after the module's own. */
export function catalogWithTotals(catalog: ReportCatalog, totals: readonly ChildTotal[]): ReportCatalog {
    const resolved = resolveTotals(catalog, totals);
    if (resolved.length === 0) return catalog;
    const columns = resolved.map((t) => ({ key: t.key, label: t.label, group: CHILD_TOTALS_GROUP, type: t.money ? 'amount' : 'number' }));
    return { ...catalog, columns: [...catalog.columns, ...columns], measures: [...catalog.measures, ...columns.map((column, i) => ({ ...column, money: resolved[i].money }))] };
}

/** A short id no other total of the report has: `t1`, `t2`, … */
export function newTotalId(totals: readonly Pick<ChildTotal, 'id'>[]): string {
    const taken = new Set(totals.map((t) => t.id));
    for (let n = 1; ; n += 1) if (!taken.has(`t${n}`)) return `t${n}`;
}

/** The tree without the conditions on `key` (and the groups that leaves empty); null when nothing is left. */
export function conditionsWithout(conditions: ReportConditions, key: string): ReportConditions {
    const prune = (group: ConditionGroup): ConditionGroup => ({
        match: group.match,
        conditions: group.conditions.flatMap((node): ConditionNode[] => {
            if (!isConditionGroup(node)) return node.field === key ? [] : [node];
            const inner = prune(node);
            return inner.conditions.length > 0 ? [inner] : [];
        }),
    });
    const next = conditions ? prune(conditions) : null;
    return next && next.conditions.length > 0 ? next : null;
}

/** The setup without a removed total's column, sort and totals. */
export function setupWithout<D extends ReportDefinition>(definition: D, key: string): D {
    if (definition.kind === 'table') {
        return {
            ...definition,
            columns: definition.columns.filter((c) => c !== key),
            sortBy: definition.sortBy === key ? null : definition.sortBy,
            chartMeasure: definition.chartMeasure?.fieldKey === key ? null : definition.chartMeasure,
        };
    }
    return { ...definition, measures: definition.measures.filter((m) => m.fieldKey !== key) };
}
