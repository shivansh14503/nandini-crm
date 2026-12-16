import { prisma, type TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { activeFieldChecks, DEFAULT_FIELD_CHECKS, fieldCheckIssue, TALLY_SERIAL_FIELD, type FieldCheck } from '../form-configs/checks/fieldChecks.js';
import { loadModuleFieldConfig } from '../form-configs/customFieldValidator.js';

/**
 * Tally Serial No on opportunity line items (Jira CRM-390 to CRM-394).
 *
 * - Each line item has its own Tally Serial No, checked like the Tally Serial No field (Form Builder › Validations,
 *   CRM-449: by default 9 digits starting with 7), picked from the organization's serials or
 *   typed (CRM-393). The opportunity-level field is gone; its old value moved to the first line item (migration
 *   20270224090000_line_item_tally_serials), or stays in `Opportunity.tallySerialNo` when there was no line.
 * - A line whose product has Show Tally Serial No = Yes (Product Catalog, CRM-537) shows a serial; when the product's
 *   Tally Serial Required is Yes too (CRM-391), it needs one at every save (CRM-445). Tally Serial Required counts only
 *   while Show Tally Serial No is Yes. The Product Catalog is the only place that decides it.
 * - A line whose product has Multiple Tally Serials = Yes (CRM-443) may hold several, stored comma separated in
 *   `tallySerialNo` ("712345678, 712345679"); any other line holds one.
 * - While an opportunity is Closed Won, its line serials are stored on its organization (`OrganizationTallySerial`,
 *   CRM-392), once per organization. Leaving Closed Won (or being deleted) takes back the serials stored from it,
 *   unless another Closed Won opportunity of the organization still carries them.
 */

export const CLOSED_WON_STAGE = 'Closed Won';
export const isClosedWon = (salesStage: string | null | undefined): boolean => (salesStage ?? '').trim() === CLOSED_WON_STAGE;

/** The Product Catalog's Yes for Show Tally Serial No, Tally Serial Required and Multiple Tally Serials. */
export const TALLY_SERIAL_REQUIRED = 'Yes';

const serialOf = (value: string | null | undefined): string => (value ?? '').trim();

/** The serials a line's `tallySerialNo` holds (comma separated, CRM-443), each once, in order. */
export function splitSerials(value: string | null | undefined): string[] {
    return [...new Set((value ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
}

/** Serials stored on a line: comma separated (CRM-443). */
export const joinSerials = (serials: readonly string[]): string => serials.join(', ');

export interface SerialLine {
    productId?: string | null;
    productName: string;
    tallySerialNo?: string | null;
}

export interface SerialIssue {
    path: string[];
    message: string;
}

export const serialRequiredMessage = (productName: string) => `Tally Serial No is required for ${productName}.`;
export const singleSerialMessage = (productName: string) => `${productName} takes one Tally Serial No (its Multiple Tally Serials is No in the Product Catalog).`;

/** The Product Catalog's serial settings of the lines' products (CRM-391 / CRM-443): ids with each set to Yes. */
export interface SerialRules {
    required: ReadonlySet<string>;
    multiple?: ReadonlySet<string>;
}

/**
 * The line items' Tally Serial No problems (pure). Each serial must pass the Tally Serial No checks (`checks`, by default
 * 9 digits starting with 7), except one the opportunity already had saved (`saved`: older values keep saving). A line
 * whose product is in `required` needs one (CRM-445), and only a product in `multiple` may have more than one (CRM-443).
 */
export function lineSerialIssues(
    lines: readonly SerialLine[],
    options: SerialRules & { saved?: ReadonlySet<string>; checks?: readonly FieldCheck[] },
): SerialIssue[] {
    const checks = options.checks ?? DEFAULT_FIELD_CHECKS[TALLY_SERIAL_FIELD.fieldKey] ?? [];
    const issues: SerialIssue[] = [];
    lines.forEach((line, index) => {
        const serials = splitSerials(line.tallySerialNo);
        const path = ['lineItems', String(index), 'tallySerialNo'];
        const name = line.productName || 'this product';
        if (serials.length === 0) {
            if (line.productId && options.required.has(line.productId)) issues.push({ path, message: serialRequiredMessage(name) });
            return;
        }
        if (serials.length > 1 && !(line.productId && options.multiple?.has(line.productId))) {
            issues.push({ path, message: singleSerialMessage(name) });
            return;
        }
        const problem = serials.map((serial) => (options.saved?.has(serial) ? undefined : fieldCheckIssue(TALLY_SERIAL_FIELD, checks, serial, { today: '' }))).find(Boolean);
        if (problem) issues.push({ path, message: problem });
    });
    return issues;
}

/**
 * The serial settings of the products among `productIds`: `required` = Show Tally Serial No and Tally Serial Required
 * both Yes (CRM-537), `multiple` = Multiple Tally Serials Yes.
 */
export async function productSerialRules(tx: Pick<TransactionClient, 'product'>, productIds: readonly string[]): Promise<{ required: Set<string>; multiple: Set<string> }> {
    const ids = [...new Set(productIds.filter(Boolean))];
    if (ids.length === 0) return { required: new Set(), multiple: new Set() };
    const rows = await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, showTallySerial: true, tallySerialRequired: true, multipleTallySerials: true } });
    return {
        required: new Set(rows.filter((row) => row.showTallySerial === TALLY_SERIAL_REQUIRED && row.tallySerialRequired === TALLY_SERIAL_REQUIRED).map((row) => row.id)),
        multiple: new Set(rows.filter((row) => row.multipleTallySerials === TALLY_SERIAL_REQUIRED).map((row) => row.id)),
    };
}

/**
 * Refuses a save whose lines break the Tally Serial No rules (`lineSerialIssues`). `opportunityId`: the opportunity
 * being edited, null for a new one. Its saved serials, and those its organization holds, keep saving as they are.
 */
export async function assertLineSerials(
    tx: TransactionClient,
    { opportunityId, organizationId }: { opportunityId: string | null; organizationId: string | null },
    lines: readonly SerialLine[],
): Promise<void> {
    if (lines.length === 0) return;
    const savedRows = opportunityId ? await tx.opportunityLineItem.findMany({ where: { opportunityId }, select: { tallySerialNo: true } }) : [];
    // A serial picked from the organization's list was saved before too.
    const typed = [...new Set(lines.flatMap((line) => splitSerials(line.tallySerialNo)))];
    const listed = organizationId && typed.length > 0 ? await tx.organizationTallySerial.findMany({ where: { organizationId, serialNo: { in: typed } }, select: { serialNo: true } }) : [];
    const saved = new Set([...savedRows.flatMap((row) => splitSerials(row.tallySerialNo)), ...listed.map((row) => serialOf(row.serialNo))].filter(Boolean));
    const rules = await productSerialRules(tx, lines.map((line) => line.productId ?? ''));
    const issues = lineSerialIssues(lines, { ...rules, saved, checks: await tallySerialChecks() });
    if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
}

/** The Tally Serial No checks line items use: the Tally Serial No field's (`TALLY_SERIAL_FIELD`), defaults when it has none. */
export async function tallySerialChecks(): Promise<FieldCheck[]> {
    const field = (await loadModuleFieldConfig(TALLY_SERIAL_FIELD.module)).fields.find((f) => f.isSystem && f.fieldKey === TALLY_SERIAL_FIELD.fieldKey);
    return activeFieldChecks(field ?? { ...TALLY_SERIAL_FIELD, isSystem: true });
}

/** One serial an opportunity stores on its organization: the first line carrying it (or the legacy opportunity value). */
export interface StoredSerial {
    serialNo: string;
    productId: string | null;
    productName: string | null;
}

/**
 * The serials a Closed Won opportunity stores on its organization (pure): each of the lines' serials once, in line order;
 * an opportunity without line items stores its legacy `Opportunity.tallySerialNo`.
 */
export function serialsToStore(opportunity: {
    salesStage: string;
    isDeleted: boolean;
    organizationId: string | null;
    tallySerialNo?: string | null;
    lineItems: readonly (SerialLine & { sortOrder?: number })[];
}): StoredSerial[] {
    if (opportunity.isDeleted || !opportunity.organizationId || !isClosedWon(opportunity.salesStage)) return [];
    const out = new Map<string, StoredSerial>();
    const lines = [...opportunity.lineItems].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    for (const line of lines) {
        for (const serialNo of splitSerials(line.tallySerialNo)) {
            if (!out.has(serialNo)) out.set(serialNo, { serialNo, productId: line.productId || null, productName: line.productName || null });
        }
    }
    const legacy = serialOf(opportunity.tallySerialNo);
    if (lines.length === 0 && legacy) out.set(legacy, { serialNo: legacy, productId: null, productName: null });
    return [...out.values()];
}

const OPPORTUNITY_SERIAL_SELECT = {
    id: true,
    organizationId: true,
    salesStage: true,
    isDeleted: true,
    tallySerialNo: true,
    lineItems: { select: { productId: true, productName: true, tallySerialNo: true, sortOrder: true } },
} as const;

/** A row of `OrganizationTallySerial` as the sync sees it. */
export interface SerialRow {
    id: string;
    organizationId: string;
    serialNo: string;
    opportunityId: string | null;
    productId: string | null;
    productName: string | null;
}

/** An opportunity as the sync reads it (`OPPORTUNITY_SERIAL_SELECT`). */
export type SerialOpportunity = Parameters<typeof serialsToStore>[0] & { id: string };

/** A Closed Won opportunity that may store a serial taken back from another, with its creation order. */
export type RestoreCandidate = SerialOpportunity & { createdAt: Date };

/** What a sync writes: rows to delete, rows to create (`id` is a placeholder) and rows whose product follows a line's. */
export interface SerialSyncPlan {
    deleteIds: string[];
    create: Omit<SerialRow, 'id'>[];
    update: { id: string; productId: string | null; productName: string | null }[];
}

const NEW_ROW = 'new:';
const rowKey = (organizationId: string, serialNo: string) => `${organizationId}\u0000${serialNo}`;

/**
 * The writes that bring the organization serials of `ids` in line with their opportunities (pure; code review P5).
 * Works through the opportunities one by one, in order, on an in-memory copy of the serial rows, so each sees the
 * rows the earlier ones stored or took back, exactly as one query round per opportunity did:
 * - its rows it no longer carries (or all of them once it isn't Closed Won, is deleted or moved) are taken back;
 * - the serials its organization doesn't hold yet are stored from it, and its own rows follow a line's new product;
 * - a serial it took back that another Closed Won opportunity of the organization still carries (`candidates`, oldest
 *   first) is stored again from that one.
 *
 * `rows` must hold every row stored from one of `ids` and every row of the involved organizations with one of the
 * serials involved; `candidates` the live Closed Won opportunities of those organizations whose lines (or legacy
 * value) may carry a serial taken back.
 */
export function planSerialSync(
    ids: readonly string[],
    opportunities: ReadonlyMap<string, SerialOpportunity>,
    rows: readonly SerialRow[],
    candidates: readonly RestoreCandidate[],
): SerialSyncPlan {
    const live = new Map(rows.map((row) => [row.id, { ...row }]));
    let created = 0;
    const deleted = new Set<string>();
    const touched = new Set<string>();
    const byKey = () => {
        const held = new Set<string>();
        for (const row of live.values()) held.add(rowKey(row.organizationId, row.serialNo));
        return held;
    };
    const ordered = [...candidates].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    for (const opportunityId of new Set(ids)) {
        const opportunity = opportunities.get(opportunityId);
        const wanted = opportunity ? serialsToStore(opportunity) : [];
        const organizationId = opportunity?.organizationId ?? null;
        const stored = [...live.values()].filter((row) => row.opportunityId === opportunityId);

        // Taken back: no longer carried here (or in another organization now).
        const wantedKeys = new Set(wanted.map((s) => s.serialNo));
        const gone = stored.filter((row) => row.organizationId !== organizationId || !wantedKeys.has(row.serialNo));
        for (const row of gone) {
            live.delete(row.id);
            if (!row.id.startsWith(NEW_ROW)) deleted.add(row.id);
        }

        // Stored: what the organization doesn't hold yet (from any opportunity); its own rows follow a line's product.
        if (organizationId && wanted.length > 0) {
            const held = byKey();
            for (const serial of wanted) {
                if (!held.has(rowKey(organizationId, serial.serialNo))) {
                    const id = `${NEW_ROW}${created++}`;
                    live.set(id, { id, organizationId, opportunityId, ...serial });
                    continue;
                }
                for (const row of live.values()) {
                    if (row.organizationId !== organizationId || row.serialNo !== serial.serialNo || row.opportunityId !== opportunityId) continue;
                    if (row.productId !== serial.productId || row.productName !== serial.productName) {
                        row.productId = serial.productId;
                        row.productName = serial.productName;
                        touched.add(row.id);
                    }
                }
            }
        }

        // A serial taken back that another Closed Won opportunity of the organization still carries stays stored, from it.
        for (const row of gone) {
            if (byKey().has(rowKey(row.organizationId, row.serialNo))) continue;
            for (const other of ordered) {
                if (other.id === opportunityId || other.organizationId !== row.organizationId) continue;
                const serial = serialsToStore(other).find((s) => s.serialNo === row.serialNo);
                if (!serial) continue;
                const id = `${NEW_ROW}${created++}`;
                live.set(id, { id, organizationId: row.organizationId, opportunityId: other.id, ...serial });
                break;
            }
        }
    }

    const plan: SerialSyncPlan = { deleteIds: [...deleted], create: [], update: [] };
    for (const row of live.values()) {
        if (row.id.startsWith(NEW_ROW)) {
            const { id: _id, ...data } = row;
            plan.create.push(data);
        } else if (touched.has(row.id)) {
            plan.update.push({ id: row.id, productId: row.productId, productName: row.productName });
        }
    }
    return plan;
}

/** Largest `IN (…)` list one query sends (SQL Server takes at most 2,100 parameters). */
const IN_CHUNK = 1000;

function chunks<T>(items: readonly T[], size = IN_CHUNK): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

const SERIAL_ROW_SELECT = { id: true, organizationId: true, serialNo: true, opportunityId: true, productId: true, productName: true } as const;

/**
 * Brings the organization serials stored from these opportunities in line with them (CRM-392): a Closed Won
 * opportunity stores each of its serials its organization doesn't hold yet; serials it no longer carries, or all of
 * them once it isn't Closed Won (or is deleted, or moved to another organization), are taken back, and a serial
 * another Closed Won opportunity of the organization still carries is stored from that one instead.
 * Call after every write that can change an opportunity's stage, organization, lines or deletion.
 *
 * Set-based (code review P5): a few reads for the whole batch, the changes worked out in memory (`planSerialSync`),
 * then one delete, one insert and grouped updates, in chunks, instead of 3 to 6+ queries per opportunity.
 */
export async function syncOpportunityTallySerials(tx: TransactionClient, opportunityIds: readonly string[], actor: string): Promise<void> {
    const ids = [...new Set(opportunityIds)];
    if (ids.length === 0) return;

    const opportunities = new Map<string, SerialOpportunity>();
    const storedRows: SerialRow[] = [];
    for (const part of chunks(ids)) {
        const [opps, stored] = await Promise.all([
            tx.opportunity.findMany({ where: { id: { in: part } }, select: OPPORTUNITY_SERIAL_SELECT }),
            tx.organizationTallySerial.findMany({ where: { opportunityId: { in: part } }, select: SERIAL_ROW_SELECT }),
        ]);
        for (const opp of opps) opportunities.set(opp.id, opp);
        storedRows.push(...stored);
    }

    // Every row of the involved organizations with one of the serials involved.
    const organizationIds = [...new Set([...[...opportunities.values()].map((o) => o.organizationId), ...storedRows.map((r) => r.organizationId)].filter((id): id is string => Boolean(id)))];
    const serials = [...new Set([...[...opportunities.values()].flatMap((o) => serialsToStore(o).map((s) => s.serialNo)), ...storedRows.map((r) => r.serialNo)])];
    const rows = new Map(storedRows.map((row) => [row.id, row]));
    if (organizationIds.length > 0 && serials.length > 0) {
        for (const orgPart of chunks(organizationIds, 500)) {
            for (const serialPart of chunks(serials, 1500)) {
                const held = await tx.organizationTallySerial.findMany({ where: { organizationId: { in: orgPart }, serialNo: { in: serialPart } }, select: SERIAL_ROW_SELECT });
                for (const row of held) rows.set(row.id, row);
            }
        }
    }

    // Opportunities that may store a serial taken back: only needed when a row can go.
    const mayGo = storedRows.filter((row) => {
        const opp = opportunities.get(row.opportunityId ?? '');
        return !opp || opp.organizationId !== row.organizationId || !serialsToStore(opp).some((s) => s.serialNo === row.serialNo);
    });
    const candidates: RestoreCandidate[] = [];
    if (mayGo.length > 0) {
        const goneOrgs = [...new Set(mayGo.map((row) => row.organizationId))];
        const goneSerials = [...new Set(mayGo.map((row) => row.serialNo))];
        for (const orgPart of chunks(goneOrgs, 500)) {
            for (const serialPart of chunks(goneSerials, 200)) {
                candidates.push(
                    ...(await tx.opportunity.findMany({
                        where: {
                            organizationId: { in: orgPart },
                            isDeleted: false,
                            salesStage: CLOSED_WON_STAGE,
                            // A line may hold several serials, comma separated (CRM-443); planSerialSync checks the exact one.
                            OR: [
                                ...serialPart.map((serialNo) => ({ lineItems: { some: { tallySerialNo: { contains: serialNo } } } })),
                                { tallySerialNo: { in: serialPart }, lineItems: { none: {} } },
                            ],
                        },
                        select: { ...OPPORTUNITY_SERIAL_SELECT, createdAt: true },
                    })),
                );
            }
        }
    }

    const plan = planSerialSync(ids, opportunities, [...rows.values()], [...new Map(candidates.map((c) => [c.id, c])).values()]);
    for (const part of chunks(plan.deleteIds)) await tx.organizationTallySerial.deleteMany({ where: { id: { in: part } } });
    for (const part of chunks(plan.create, 200)) await tx.organizationTallySerial.createMany({ data: part.map((row) => ({ ...row, organizationId: row.organizationId, createdBy: actor })) });
    // Rows whose product changed, grouped by the product they now have.
    const byProduct = new Map<string, { productId: string | null; productName: string | null; ids: string[] }>();
    for (const row of plan.update) {
        const key = JSON.stringify([row.productId, row.productName]);
        const group = byProduct.get(key) ?? { productId: row.productId, productName: row.productName, ids: [] };
        group.ids.push(row.id);
        byProduct.set(key, group);
    }
    for (const group of byProduct.values()) {
        for (const part of chunks(group.ids)) {
            await tx.organizationTallySerial.updateMany({ where: { id: { in: part } }, data: { productId: group.productId, productName: group.productName } });
        }
    }
}

/** One of an organization's serials (`GET /api/lookups/tally-serials`). */
export interface OrganizationTallySerialDto {
    serialNo: string;
    productId: string;
    productName: string;
    /** The opportunity it comes from: the Closed Won one it was stored from, else the first one whose line holds it ('' when none). */
    opportunityId: string;
    opportunityCode: string;
    /** Where the serial was found, for the list's second line: an opportunity, contract or project number ('' when none). */
    source: string;
}

/** Most serials the list offers. */
const MAX_ORGANIZATION_SERIALS = 1000;

/** A serial found on one of the organization's records, before each serial is kept once. */
export interface FoundSerial {
    /** One serial, or several comma separated (a multi-serial line). */
    serialNo: string | null;
    productId?: string | null;
    productName?: string | null;
    opportunityId?: string | null;
    /** The record's number when it isn't an opportunity (contract, development project). */
    source?: string;
}

/**
 * Each serial once, in the order found (CRM-448 / CRM-569): the first record holding it gives its product and source.
 * A later record fills in a product or opportunity the first one lacked (e.g. a contract's serial also on a line).
 */
export function mergeFoundSerials(found: readonly FoundSerial[], limit = MAX_ORGANIZATION_SERIALS): FoundSerial[] {
    const bySerial = new Map<string, FoundSerial>();
    for (const row of found) {
        for (const serialNo of splitSerials(row.serialNo)) {
            const known = bySerial.get(serialNo);
            if (!known) {
                if (bySerial.size < limit) bySerial.set(serialNo, { ...row, serialNo });
                continue;
            }
            if (!known.productId && row.productId) Object.assign(known, { productId: row.productId, productName: row.productName });
            if (!known.opportunityId && !known.source && row.opportunityId) known.opportunityId = row.opportunityId;
        }
    }
    return [...bySerial.values()];
}

/**
 * Every serial linked to the organization, each once (CRM-393's list, CRM-448, CRM-569): those stored from its Closed
 * Won opportunities (oldest first), then those on its live opportunities' line items (and an opportunity's own legacy
 * serial), then its contracts' and development projects', so a line or a contract can pick any serial the
 * organization already has, or type a new one.
 */
export async function organizationTallySerials(organizationId: string): Promise<OrganizationTallySerialDto[]> {
    const hasSerial = { AND: [{ tallySerialNo: { not: null } }, { tallySerialNo: { not: '' } }] };
    const [stored, lines, legacy, contracts, projects] = await Promise.all([
        prisma.organizationTallySerial.findMany({
            where: { organizationId },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { serialNo: true, productId: true, productName: true, opportunityId: true },
            take: MAX_ORGANIZATION_SERIALS,
        }),
        prisma.opportunityLineItem.findMany({
            where: { opportunity: { organizationId, isDeleted: false }, ...hasSerial },
            orderBy: [{ opportunity: { createdAt: 'asc' } }, { opportunityId: 'asc' }, { sortOrder: 'asc' }],
            select: { tallySerialNo: true, productId: true, productName: true, opportunityId: true },
            take: MAX_ORGANIZATION_SERIALS,
        }),
        prisma.opportunity.findMany({
            where: { organizationId, isDeleted: false, ...hasSerial },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, tallySerialNo: true },
            take: MAX_ORGANIZATION_SERIALS,
        }),
        prisma.contract.findMany({
            where: { organizationId, isDeleted: false, ...hasSerial },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { tallySerialNo: true, contractNumber: true, contractTitle: true, opportunityId: true },
            take: MAX_ORGANIZATION_SERIALS,
        }),
        prisma.developmentProject.findMany({
            where: { organizationId, isDeleted: false, ...hasSerial },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { tallySerialNo: true, projectNumber: true },
            take: MAX_ORGANIZATION_SERIALS,
        }),
    ]);
    const unique = mergeFoundSerials([
        ...stored,
        ...lines.map((line) => ({ serialNo: line.tallySerialNo, productId: line.productId, productName: line.productName, opportunityId: line.opportunityId })),
        ...legacy.map((opp) => ({ serialNo: opp.tallySerialNo, opportunityId: opp.id })),
        ...contracts.map((c) => ({ serialNo: c.tallySerialNo, productName: c.contractTitle, opportunityId: c.opportunityId, source: c.contractNumber })),
        ...projects.map((p) => ({ serialNo: p.tallySerialNo, source: p.projectNumber })),
    ]);
    const oppIds = [...new Set(unique.map((row) => row.opportunityId).filter((id): id is string => Boolean(id)))];
    const codes = oppIds.length
        ? new Map((await prisma.opportunity.findMany({ where: { id: { in: oppIds } }, select: { id: true, opportunityCode: true } })).map((o) => [o.id, o.opportunityCode]))
        : new Map<string, string>();
    return unique.map((row) => {
        const opportunityCode = row.opportunityId ? (codes.get(row.opportunityId) ?? '') : '';
        return {
            serialNo: row.serialNo ?? '',
            productId: row.productId ?? '',
            productName: row.productName ?? '',
            opportunityId: row.opportunityId ?? '',
            opportunityCode,
            source: row.source || opportunityCode,
        };
    });
}

/**
 * The Tally Serial No an opportunity hands to a contract or development project made from it: its first line item's
 * (first) serial, else the legacy opportunity value.
 */
export function opportunityTallySerial(opportunity: { tallySerialNo?: string | null; lineItems?: readonly { tallySerialNo?: string | null }[] }): string {
    const fromLine = (opportunity.lineItems ?? []).map((line) => splitSerials(line.tallySerialNo)[0]).find(Boolean);
    return fromLine ?? serialOf(opportunity.tallySerialNo);
}
