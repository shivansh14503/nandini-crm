import { isConditionGroup, type ConditionGroup } from '@/lib/conditions/conditions';
import {
    MAX_PATH_LINKS,
    PATH_SEPARATOR,
    pathAndAncestors,
    pathOfKey,
    type ReportConditions,
    type ReportDefinition,
    type ReportHop,
    type ReportLinkGraph,
    type ReportModule,
} from '@/types/report.types';

/**
 * Paths of related modules in a report (Jira CRM-406), as the builder's module tree walks them. Pure, and the same
 * rules as the server's backend-crm/src/modules/reports/report.paths.ts: from the report's module a link is followed
 * either way, and again from there, up to MAX_PATH_LINKS links.
 */

/** A module of the tree: the report's own (`path` null) or the one at the end of a path. */
export interface PathNode {
    path: string | null;
    /** "Quotations"; the report's module for the root. */
    label: string;
    module: ReportModule;
    /** Its link leads to many records. */
    many: boolean;
    /** How many links it is from the report's module. */
    depth: number;
}

/** The modules one link further than `node`, in the server's order; none once the path is as long as it may be. */
export function childNodes(graph: ReportLinkGraph, node: PathNode): PathNode[] {
    if (node.depth >= MAX_PATH_LINKS) return [];
    return (graph[node.module] ?? []).map((hop: ReportHop) => ({
        path: node.path === null ? hop.hop : `${node.path}${PATH_SEPARATOR}${hop.hop}`,
        label: hop.label,
        module: hop.module,
        many: hop.many,
        depth: node.depth + 1,
    }));
}

const rulesOf = (group: ConditionGroup): string[] => group.conditions.flatMap((node) => (isConditionGroup(node) ? rulesOf(node) : [node.field]));

const pathsOf = (keys: readonly (string | null | undefined)[]): string[] => keys.flatMap((key) => pathOfKey(key) ?? []);

/**
 * The paths a definition's rows list: those its columns, sort, groupings and totals name (a table report's chart
 * ones too), and its `rowPaths`, each with the paths it hangs from. One row per record of each.
 */
export function pathsShown(definition: ReportDefinition): Set<string> {
    const keys =
        definition.kind === 'table'
            ? [...definition.columns, definition.sortBy, definition.chartBy?.fieldKey, definition.chartMeasure?.fieldKey]
            : [...definition.groups.map((g) => g.fieldKey), ...definition.measures.map((m) => m.fieldKey)];
    return new Set([...pathsOf(keys), ...(definition.rowPaths ?? [])].flatMap(pathAndAncestors));
}

/** The paths a report's conditions test. */
export const conditionPaths = (conditions: ReportConditions): string[] => (conditions ? pathsOf(rulesOf(conditions)).flatMap(pathAndAncestors) : []);
