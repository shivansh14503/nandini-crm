import { ACTIVITY_RELATED_MODULES } from '../activities/activity.schedule.js';
import { CHILD_TOTALS, type ChildTotalValues, type ExportColumn } from '../exports/exportColumns.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { childKey, type ChildTotal } from '../shared/listQuery/childSql.js';
import type { RelatedSource } from '../shared/listQuery/relatedSql.js';
import { CHILD_TOTALS_GROUP, moduleMeasures, type ReportMeasureOption } from './report.catalog.js';
import { moduleTitle, REPORT_MODULES, type ChildTotalDefinition, type ReportModule } from './report.definition.js';
import { moduleLinks, shortLinkLabel } from './report.related.js';
import { MEASURE_FN_LABELS } from './report.run.js';

/**
 * Totals of child records in a report (RPT-08, Jira CRM-401): for each record of the report's module, the number of
 * records of another module that link to it, or the sum / average / lowest / highest of a number field of theirs:
 * each organization's open opportunities and their value, the leads with no follow-up planned.
 *
 * A child module is one whose records link to the report's module: the links of RPT-06 (report.related.ts, form
 * fields and the columns with no field) read the other way round, plus an activity's Related To, which can point to
 * several modules. A
 * reader counts child records only with View on the child module, and only those their role lets them view.
 *
 * A total is kept in the definition (`childTotals`) and named `child.<id>`: a table report's column and sort, a
 * summary's total, and a number field of the report's conditions.
 */

/** Links that point to a module the record names itself: the modules each can point to. */
const VARYING_LINK_MODULES: Partial<Record<ReportModule, readonly string[]>> = { activities: ACTIVITY_RELATED_MODULES };

/** A module whose records link to the report's module, through one field of theirs. */
export interface ReportChild {
    /** The child module. */
    module: ReportModule;
    /** Its linking field's key (`organizationName`). */
    link: string;
    /** "Opportunities"; with several links from one module, "Activities (Related To)". */
    label: string;
    /** The child record's key holding the linked id; with `inValue`, the id is inside the custom field's `{ id, label }`. */
    idKey: string;
    inValue?: boolean;
    /** The child record's column naming the module the link points to (an activity's Related To). */
    moduleKey?: string;
}

/** The child modules of `module` that `canView` allows, in module then form order. Pure. */
export function reportChildren(configs: FormConfigsPayload, module: ReportModule, canView: (module: ReportModule) => boolean): ReportChild[] {
    const found: (Omit<ReportChild, 'label'> & { field: string; named?: string })[] = [];
    for (const child of REPORT_MODULES) {
        if (!canView(child)) continue;
        for (const { key, label, spec, childLabel } of moduleLinks(configs, child)) {
            const varying = Boolean(spec.moduleKey && VARYING_LINK_MODULES[child]?.includes(module));
            if (spec.module !== module && !varying) continue;
            found.push({
                module: child,
                link: key,
                field: shortLinkLabel(label),
                ...(childLabel ? { named: childLabel } : {}),
                idKey: spec.idKey,
                ...(spec.inValue ? { inValue: true } : {}),
                ...(varying && spec.moduleKey ? { moduleKey: spec.moduleKey } : {}),
            });
        }
    }
    return found.map(({ field, named, ...child }) => ({
        ...child,
        label: named ?? (found.filter((other) => other.module === child.module && !other.named).length > 1 ? `${moduleTitle(child.module)} (${field})` : moduleTitle(child.module)),
    }));
}

/** A total of a definition the reader can work out: its child module is one of theirs, and its number field is on that form. */
export interface ReportTotal {
    definition: ChildTotalDefinition;
    child: ReportChild;
    /** `child.<id>`. */
    key: string;
    /** The definition's own label, else "Number of Opportunities" / "Sum of Opportunities › Grand Total". */
    label: string;
    /** A rupee amount. */
    money: boolean;
}

/** How a total reads when its definition gives it no label. */
export function childTotalLabel(fn: ChildTotalDefinition['fn'], child: Pick<ReportChild, 'label'>, measure: Pick<ReportMeasureOption, 'label'> | undefined): string {
    return fn === 'count' || !measure ? `Number of ${child.label}` : `${MEASURE_FN_LABELS[fn]} of ${child.label} › ${measure.label}`;
}

/** The totals of a definition the reader can work out, in its order (the others are dropped, as missing columns are). Pure. */
export function reportTotals(configs: FormConfigsPayload, definitions: readonly ChildTotalDefinition[], children: readonly ReportChild[]): ReportTotal[] {
    const totals: ReportTotal[] = [];
    for (const definition of definitions) {
        const child = children.find((c) => c.module === definition.module && c.link === definition.link);
        if (!child) continue;
        const measure = definition.fn === 'count' ? undefined : moduleMeasures(configs, child.module).find((m) => m.key === definition.fieldKey);
        if (definition.fn !== 'count' && !measure) continue;
        totals.push({
            definition,
            child,
            key: childKey(definition.id),
            label: definition.label ?? childTotalLabel(definition.fn, child, measure),
            money: Boolean(measure?.money),
        });
    }
    return totals;
}

/** A total as a column of a table report. */
export const totalColumn = (total: ReportTotal): ExportColumn => ({ key: total.key, label: total.label, group: CHILD_TOTALS_GROUP, total: { id: total.definition.id, money: total.money } });

/** A total as the list engine works it out: with the child module's table, scope and fields. */
export const asChildTotal = (total: ReportTotal, module: ReportModule, source: RelatedSource): ChildTotal => ({
    id: total.definition.id,
    label: total.label,
    fn: total.definition.fn,
    fieldKey: total.definition.fieldKey,
    conditions: total.definition.conditions,
    link: {
        key: total.child.link,
        idKey: total.child.idKey,
        ...(total.child.inValue ? { inValue: true } : {}),
        ...(total.child.moduleKey ? { moduleKey: total.child.moduleKey, module } : {}),
    },
    source,
});

/**
 * Puts on each row its totals of child records (`CHILD_TOTALS`), for the totals `columns` show. `load` answers the
 * totals `ids` of the records, by record id (lower-cased).
 */
export async function attachChildTotals<Row>(
    rows: Row[],
    columns: readonly ExportColumn[],
    load: (records: string[], ids: ReadonlySet<string>) => Promise<ReadonlyMap<string, ChildTotalValues>>,
): Promise<Row[]> {
    const wanted = new Set(columns.flatMap((c) => c.total?.id ?? []));
    if (wanted.size === 0 || rows.length === 0) return rows;
    const records = rows.map((row) => (row ?? {}) as Record<string, unknown>);
    const idOf = (row: Record<string, unknown>) => String(row.id ?? '');
    const values = await load(records.map(idOf).filter(Boolean), wanted);
    return records.map((row) => ({ ...row, [CHILD_TOTALS]: values.get(idOf(row).toLowerCase()) ?? {} }) as Row);
}
