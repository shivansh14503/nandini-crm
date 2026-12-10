import { isConditionGroup, type ConditionGroup } from '../conditions/core/conditions.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import {
    CHILD_SEPARATOR,
    MAX_PATH_LINKS,
    PATH_SEPARATOR,
    parentPath,
    pathAndAncestors,
    splitRelatedKey,
    type ChildLink,
    type RelatedLink,
} from '../shared/listQuery/relatedSql.js';
import { reportChildren } from './report.children.js';
import { REPORT_MODULES, type ReportDefinition, type ReportModule } from './report.definition.js';
import { reportLinks } from './report.related.js';

/**
 * Paths of related modules in a report (Jira CRM-406): from the report's module, a link is followed either way, to the
 * record a field points to (an opportunity's Organization) or to the records that point here (its Quotations), and
 * again from there, up to MAX_PATH_LINKS links. The report builder shows them as a tree of modules.
 *
 * A path is named by its token, its links joined by `>`: a field followed forwards is its key (`organizationName`), a
 * field followed backwards is `<module>:<field key>` (`quotations:opportunityId`). The fields of the module at its end
 * are `rel.<token>.<that module's own key>`, in columns, the sort, groupings, totals and conditions. A path of one
 * forward link is RPT-06's `rel.<link field key>.<key>`, so reports saved before nesting read as they did.
 *
 * A reader follows a path only with View on every module along it, and reads only the records their role lets them
 * view (the list engine reads each module through its own access scope).
 */

/** One link out of a module, as the tree offers it. */
export interface ReportHop {
    /** Its part of a path token. */
    hop: string;
    /** "Organization" (the linking field), or "Quotations" (the module whose records point here). */
    label: string;
    /** The module it leads to. */
    module: ReportModule;
    /** It leads to many records: a report that shows them lists one row for each. */
    many: boolean;
    link: ChildLink;
}

/** The links out of `module` to modules `canView` allows: the records its fields point to, then the modules whose records point here. Pure. */
export function reportHops(configs: FormConfigsPayload, module: ReportModule, canView: (module: ReportModule) => boolean): ReportHop[] {
    const forwards = reportLinks(configs, module, canView).map(
        (link): ReportHop => ({
            hop: link.key,
            label: link.label,
            module: link.module,
            many: false,
            link: { key: link.key, idKey: link.idKey, ...(link.inValue ? { inValue: true } : {}) },
        }),
    );
    const backwards = reportChildren(configs, module, canView).map(
        (child): ReportHop => ({
            hop: `${child.module}${CHILD_SEPARATOR}${child.link}`,
            label: child.label,
            module: child.module,
            many: true,
            link: {
                key: child.link,
                idKey: child.idKey,
                ...(child.inValue ? { inValue: true } : {}),
                ...(child.moduleKey ? { moduleKey: child.moduleKey, module } : {}),
            },
        }),
    );
    return [...forwards, ...backwards];
}

/** Every module's links for a reader: what the builder's module tree is drawn from. */
export function reportLinkGraph(configs: FormConfigsPayload, canView: (module: ReportModule) => boolean): Partial<Record<ReportModule, Pick<ReportHop, 'hop' | 'label' | 'module' | 'many'>[]>> {
    return Object.fromEntries(
        REPORT_MODULES.filter(canView).map((module) => [module, reportHops(configs, module, canView).map(({ hop, label, module: to, many }) => ({ hop, label, module: to, many }))]),
    );
}

/** A path a reader can follow. */
export interface ReportPath {
    /** Its token. */
    key: string;
    /** The path it hangs from; null when it starts at the report's module. */
    parent: string | null;
    /** "Organization › Contacts". */
    label: string;
    /** The module at its end. */
    module: ReportModule;
    /** Its last link leads to many records. */
    many: boolean;
    link: ChildLink;
}

/**
 * The paths `tokens` name that the reader can follow, each with the paths it hangs from, parents first. A token that no
 * longer leads anywhere (its field left the form, the reader can't view a module on the way, it is too long) is dropped.
 */
export function resolvePaths(configs: FormConfigsPayload, module: ReportModule, tokens: Iterable<string>, canView: (module: ReportModule) => boolean): ReportPath[] {
    const hops = new Map<ReportModule, ReportHop[]>();
    const hopsOf = (from: ReportModule) => hops.get(from) ?? hops.set(from, reportHops(configs, from, canView)).get(from)!;
    const resolved = new Map<string, ReportPath | null>();
    const resolve = (token: string): ReportPath | null => {
        const seen = resolved.get(token);
        if (seen !== undefined) return seen;
        const parent = parentPath(token);
        const from = parent === null ? null : resolve(parent);
        const hop = parent !== null && !from ? undefined : hopsOf(from ? from.module : module).find((h) => h.hop === token.slice(parent === null ? 0 : parent.length + PATH_SEPARATOR.length));
        const path: ReportPath | null = hop ? { key: token, parent, label: from ? `${from.label} › ${hop.label}` : hop.label, module: hop.module, many: hop.many, link: hop.link } : null;
        resolved.set(token, path);
        return path;
    };
    for (const token of tokens) {
        if (token.split(PATH_SEPARATOR).length <= MAX_PATH_LINKS) resolve(token);
    }
    return [...resolved.values()].filter((p): p is ReportPath => p !== null).sort((a, b) => a.key.split(PATH_SEPARATOR).length - b.key.split(PATH_SEPARATOR).length);
}

const rulesOf = (group: ConditionGroup): string[] => group.conditions.flatMap((node) => (isConditionGroup(node) ? rulesOf(node) : [node.field]));

const pathsOf = (keys: readonly (string | null | undefined)[]): string[] => keys.flatMap((key) => (key ? (splitRelatedKey(key)?.link ?? []) : []));

/**
 * The paths a definition's rows list: those its columns, sort, groupings and totals name (a table report's chart
 * ones too), and its `rowPaths`. One row per record of each, so a record with three quotations is three rows.
 */
export function pathsShown(definition: ReportDefinition): Set<string> {
    const keys =
        definition.kind === 'table'
            ? [...definition.columns, definition.sortBy, definition.chartBy?.fieldKey, definition.chartMeasure?.fieldKey]
            : [...definition.groups.map((g) => g.fieldKey), ...definition.measures.map((m) => m.fieldKey)];
    return new Set([...pathsOf(keys), ...(definition.rowPaths ?? [])].flatMap(pathAndAncestors));
}

/** Every path a definition names: the ones its rows list and the ones only its conditions test. */
export function pathsUsed(definition: ReportDefinition): Set<string> {
    return new Set([...pathsShown(definition), ...pathsOf(definition.conditions ? rulesOf(definition.conditions) : []).flatMap(pathAndAncestors)]);
}

/** A path as the list engine follows it: with the table, scope and fields of the module at its end. */
export const asRelatedLink = (path: ReportPath, source: RelatedLink['source']): RelatedLink => ({
    key: path.key,
    parent: path.parent,
    label: path.label,
    many: path.many,
    link: path.link,
    source,
});
