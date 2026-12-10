import { isConditionGroup, type ConditionGroup } from '../conditions/core/conditions.js';
import { CRM_MODULES } from '../form-configs/formConfig.defaults.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { exportColumnCatalog, LINKED_RECORDS, type ExportColumn, type LinkedRecords } from '../exports/exportColumns.js';
import { liveFormFields } from '../shared/listQuery/listQuery.js';
import { relatedKey, splitRelatedKey, type RelatedLink } from '../shared/listQuery/relatedSql.js';
import type { ReportDefinition, ReportModule } from './report.definition.js';

/**
 * Fields from related modules in a report (RPT-06, Jira CRM-399): a report on one module can show, test and group by
 * the fields of the records its own records link to, one link away (an opportunity's organization, its Billing City).
 *
 * A link is a live form field that holds another record's id: a built-in one (`RECORD_LINK_FIELDS`) or an
 * admin-created "Record link" field. Its fields are named `rel.<link field key>.<the linked module's own key>` in
 * columns, groupings, the sort and conditions. A reader follows a link only with View on the linked module, and reads
 * only the linked records their role lets them view: any other linked record is as if there were none.
 */

/** A link a module's reports can follow. */
export interface ReportLink {
    /** The linking field's key on the report's module (`organizationName`). */
    key: string;
    /** How the link reads ("Organization"): the field's label, without a closing "Name". */
    label: string;
    /** The linked module. */
    module: ReportModule;
    /** The record's key holding the linked id; with `inValue`, the id is inside the custom field's `{ id, label }`. */
    idKey: string;
    inValue?: boolean;
}

const isReportModule = (module: string): module is ReportModule => (CRM_MODULES as readonly string[]).includes(module);

/**
 * The links of `module` whose linked module `canView` allows, in form order. Pure. A link to a module without a form
 * (Documents) or to a module that varies by record (an activity's Related To) has no fixed fields, so it isn't one.
 */
export function reportLinks(configs: FormConfigsPayload, module: ReportModule, canView: (module: ReportModule) => boolean): ReportLink[] {
    const links: ReportLink[] = [];
    for (const field of liveFormFields(configs, module)) {
        const spec = field.recordLink;
        if (!spec?.module || !isReportModule(spec.module) || !canView(spec.module)) continue;
        const full = field.label.trim() || field.fieldKey;
        const short = full.replace(/\s+name$/i, '');
        const taken = (text: string) => links.some((l) => l.label.toLowerCase() === text.toLowerCase());
        let label = taken(short) ? full : short;
        for (let n = 2; taken(label); n += 1) label = `${full} ${n}`;
        links.push({ key: field.fieldKey, label, module: spec.module, idKey: spec.idKey, ...(spec.inValue ? { inValue: true } : {}) });
    }
    return links;
}

/** A linked module's column as a column of the report: `Organization › Billing City`. */
export function relatedColumn(link: ReportLink, column: ExportColumn): ExportColumn {
    return {
        key: relatedKey(link.key, column.key),
        label: `${link.label} › ${column.label}`,
        group: `${link.label} › ${column.group}`,
        related: { link: link.key, module: link.module, column },
    };
}

/** Every column a module's table report can show: its own export columns, then each link's. */
export function reportColumns(configs: FormConfigsPayload, module: ReportModule, links: readonly ReportLink[]): ExportColumn[] {
    return [...exportColumnCatalog(configs, module), ...links.flatMap((link) => exportColumnCatalog(configs, link.module).map((c) => relatedColumn(link, c)))];
}

const rulesOf = (group: ConditionGroup): string[] => group.conditions.flatMap((node) => (isConditionGroup(node) ? rulesOf(node) : [node.field]));

/** The link keys a definition names, in its columns, sort, groupings (a table report's "Chart by" too) or conditions. */
export function linksUsed(definition: ReportDefinition): Set<string> {
    const keys = [
        ...(definition.kind === 'table'
            ? [...definition.columns, ...(definition.sortBy ? [definition.sortBy] : []), ...(definition.chartBy ? [definition.chartBy.fieldKey] : [])]
            : definition.groups.map((g) => g.fieldKey)),
        ...(definition.conditions ? rulesOf(definition.conditions) : []),
    ];
    return new Set(keys.flatMap((key) => splitRelatedKey(key)?.link ?? []));
}

/** A link as the list engine follows it: with the linked module's table, scope and fields. */
export const asRelatedLink = (link: ReportLink, source: RelatedLink['source']): RelatedLink => ({
    key: link.key,
    label: link.label,
    idKey: link.idKey,
    ...(link.inValue ? { inValue: true } : {}),
    source,
});

/** Record ids are at most this long (NVARCHAR(50)); a longer text in a custom value is no id. */
const MAX_ID_LENGTH = 50;

/** The id a row's link field holds ('' for none). */
export function linkedIdOf(row: Record<string, unknown>, link: Pick<ReportLink, 'key' | 'idKey' | 'inValue'>): string {
    const holder = link.inValue ? (row.customFields as Record<string, unknown> | undefined)?.[link.key] : row;
    const id = holder && typeof holder === 'object' ? (holder as Record<string, unknown>)[link.idKey] : undefined;
    return typeof id === 'string' && id.trim().length <= MAX_ID_LENGTH ? id.trim() : '';
}

/**
 * Puts on each row the records its link fields point to (`LINKED_RECORDS`), for the links `columns` read. `load`
 * answers the linked module's full rows for ids, and only those the reader may view.
 */
export async function attachLinkedRecords<Row>(
    rows: Row[],
    columns: readonly ExportColumn[],
    links: readonly ReportLink[],
    load: (module: ReportModule, ids: string[]) => Promise<unknown[]>,
): Promise<Row[]> {
    const wanted = links.filter((link) => columns.some((c) => c.related?.link === link.key));
    if (wanted.length === 0 || rows.length === 0) return rows;
    const records = rows.map((row) => (row ?? {}) as Record<string, unknown>);
    const found = await Promise.all(
        wanted.map(async (link) => {
            const ids = [...new Set(records.map((row) => linkedIdOf(row, link)).filter(Boolean))];
            const linked = ids.length ? await load(link.module, ids) : [];
            return new Map(linked.map((r) => [String((r as { id?: unknown })?.id ?? '').toLowerCase(), r as Record<string, unknown>]));
        }),
    );
    return records.map((row) => {
        const linked: LinkedRecords = {};
        wanted.forEach((link, i) => {
            linked[link.key] = found[i].get(linkedIdOf(row, link).toLowerCase());
        });
        return { ...row, [LINKED_RECORDS]: linked } as Row;
    });
}
