import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import type { RecordLinkSpec } from '../form-configs/recordLinkFields.js';
import { LINKED_RECORDS, type ExportColumn, type LinkedRecords } from '../exports/exportColumns.js';
import { liveFormFields } from '../shared/listQuery/listQuery.js';
import { LINKED_IDS, relatedKey, type LinkedIds } from '../shared/listQuery/relatedSql.js';
import { REPORT_MODULES, type ReportModule } from './report.definition.js';

/**
 * Fields from related modules in a report (RPT-06, Jira CRM-399): a report on one module can show, test and group by
 * the fields of the records its own records link to (an opportunity's organization, its Billing City).
 *
 * A link is a live form field that holds another record's id: a built-in one (`RECORD_LINK_FIELDS`) or an
 * admin-created "Record link" field. A reader follows a link only with View on the linked module, and reads only the
 * linked records their role lets them view: any other linked record is as if there were none.
 *
 * Links are followed both ways and any number of steps since CRM-406: report.paths.ts turns them into paths, whose
 * fields are named `rel.<path token>.<the far module's own key>` in columns, groupings, totals, the sort and
 * conditions.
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

const isReportModule = (module: string): module is ReportModule => (REPORT_MODULES as readonly string[]).includes(module);

/**
 * Links a record keeps in a column of its own with no form field to show them (CRM-406): a quotation's opportunity, the
 * records a lead was converted into, an organization's parent. Reports follow them like a form field's link; `key` is
 * the column, which no form field is named after.
 */
const COLUMN_LINKS: Readonly<Partial<Record<ReportModule, readonly { key: string; label: string; module: ReportModule; childLabel?: string }[]>>> = {
    quotations: [{ key: 'opportunityId', label: 'Opportunity', module: 'opportunities' }],
    'sub-opportunities': [{ key: 'opportunityId', label: 'Opportunity', module: 'opportunities', childLabel: 'Sub-opportunities' }],
    leads: [
        { key: 'convertedOrganizationId', label: 'Converted Organization', module: 'organizations', childLabel: 'Converted Leads' },
        { key: 'convertedContactId', label: 'Converted Contact', module: 'contacts', childLabel: 'Converted Leads' },
        { key: 'convertedOpportunityId', label: 'Converted Opportunity', module: 'opportunities', childLabel: 'Converted Leads' },
    ],
    organizations: [{ key: 'parentOrganizationId', label: 'Parent Organization', module: 'organizations', childLabel: 'Child Organizations' }],
};

/** A field or column of a module that holds another record's id. */
export interface ModuleLink {
    key: string;
    /** The field's label ("Organization Name"). */
    label: string;
    spec: RecordLinkSpec;
    /** How the records holding the link read from the record it points to ("Child Organizations"); default: their module's name. */
    childLabel?: string;
}

/** Every link of `module`'s records, in form order, then its column links. Pure. */
export function moduleLinks(configs: FormConfigsPayload, module: ReportModule): ModuleLink[] {
    const links: ModuleLink[] = [];
    for (const field of liveFormFields(configs, module)) {
        if (field.recordLink) links.push({ key: field.fieldKey, label: field.label.trim() || field.fieldKey, spec: field.recordLink });
    }
    for (const link of COLUMN_LINKS[module] ?? []) {
        if (!links.some((l) => l.key === link.key)) links.push({ key: link.key, label: link.label, spec: { idKey: link.key, module: link.module }, ...(link.childLabel ? { childLabel: link.childLabel } : {}) });
    }
    return links;
}

/** How a link reads without its field's closing "Name": "Organization". */
export const shortLinkLabel = (label: string) => label.replace(/\s+name$/i, '');

/**
 * The links of `module` whose linked module `canView` allows, in form order. Pure. A link to a module without a form
 * (Documents) or to a module that varies by record (an activity's Related To) has no fixed fields, so it isn't one.
 */
export function reportLinks(configs: FormConfigsPayload, module: ReportModule, canView: (module: ReportModule) => boolean): ReportLink[] {
    const links: ReportLink[] = [];
    for (const { key, label: full, spec } of moduleLinks(configs, module)) {
        if (!spec.module || !isReportModule(spec.module) || !canView(spec.module)) continue;
        const short = shortLinkLabel(full);
        const taken = (text: string) => links.some((l) => l.label.toLowerCase() === text.toLowerCase());
        let label = taken(short) ? full : short;
        for (let n = 2; taken(label); n += 1) label = `${full} ${n}`;
        links.push({ key, label, module: spec.module, idKey: spec.idKey, ...(spec.inValue ? { inValue: true } : {}) });
    }
    return links;
}

/** A related module's column as a column of the report: `Organization › Billing City`. `path` is the path to that module (report.paths.ts). */
export function relatedColumn(path: { key: string; label: string; module: ReportModule }, column: ExportColumn): ExportColumn {
    return {
        key: relatedKey(path.key, column.key),
        label: `${path.label} › ${column.label}`,
        group: `${path.label} › ${column.group}`,
        related: { link: path.key, module: path.module, column },
    };
}

/**
 * Puts on each row the related records its columns read (`LINKED_RECORDS`, by path token). The rows carry those
 * records' ids (`LINKED_IDS`, from the list engine); `load` answers a module's full rows for ids, and only those the
 * reader may view.
 */
export async function attachLinkedRecords<Row>(
    rows: Row[],
    columns: readonly ExportColumn[],
    load: (module: ReportModule, ids: string[]) => Promise<unknown[]>,
): Promise<Row[]> {
    const wanted = new Map(columns.flatMap((c): [string, ReportModule][] => (c.related ? [[c.related.link, c.related.module as ReportModule]] : [])));
    if (wanted.size === 0 || rows.length === 0) return rows;
    const records = rows.map((row) => (row ?? {}) as Record<string | symbol, unknown>);
    const idOf = (row: Record<string | symbol, unknown>, path: string) => (row[LINKED_IDS] as LinkedIds | undefined)?.[path] ?? '';
    const found = new Map<string, Map<string, Record<string, unknown>>>();
    await Promise.all(
        [...wanted].map(async ([path, module]) => {
            const ids = [...new Set(records.map((row) => idOf(row, path)).filter(Boolean))];
            const linked = ids.length ? await load(module, ids) : [];
            found.set(path, new Map(linked.map((r) => [String((r as { id?: unknown })?.id ?? '').toLowerCase(), r as Record<string, unknown>])));
        }),
    );
    return records.map((row) => {
        const linked: LinkedRecords = {};
        for (const path of wanted.keys()) linked[path] = found.get(path)?.get(idOf(row, path).toLowerCase());
        return { ...row, [LINKED_RECORDS]: linked } as Row;
    });
}
