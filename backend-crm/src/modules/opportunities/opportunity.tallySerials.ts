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
 * - A line whose product has Tally Serial Required = Yes (Product Catalog, CRM-391) shows a serial and needs one at
 *   every save (CRM-445; until then only at Closed Won). The Product Catalog is the only place that decides it.
 * - A line whose product has Multiple Tally Serials = Yes (CRM-443) may hold several, stored comma separated in
 *   `tallySerialNo` ("712345678, 712345679"); any other line holds one.
 * - While an opportunity is Closed Won, its line serials are stored on its organization (`OrganizationTallySerial`,
 *   CRM-392), once per organization. Leaving Closed Won (or being deleted) takes back the serials stored from it,
 *   unless another Closed Won opportunity of the organization still carries them.
 */

export const CLOSED_WON_STAGE = 'Closed Won';
export const isClosedWon = (salesStage: string | null | undefined): boolean => (salesStage ?? '').trim() === CLOSED_WON_STAGE;

/** The Product Catalog's Yes for Tally Serial Required (the line needs a serial) and Multiple Tally Serials. */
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

/** The serial settings (Tally Serial Required, Multiple Tally Serials) of the products among `productIds`. */
export async function productSerialRules(tx: Pick<TransactionClient, 'product'>, productIds: readonly string[]): Promise<{ required: Set<string>; multiple: Set<string> }> {
    const ids = [...new Set(productIds.filter(Boolean))];
    if (ids.length === 0) return { required: new Set(), multiple: new Set() };
    const rows = await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, tallySerialRequired: true, multipleTallySerials: true } });
    return {
        required: new Set(rows.filter((row) => row.tallySerialRequired === TALLY_SERIAL_REQUIRED).map((row) => row.id)),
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

/**
 * Brings the organization serials stored from these opportunities in line with them (CRM-392): a Closed Won
 * opportunity stores each of its serials its organization doesn't hold yet; serials it no longer carries, or all of
 * them once it isn't Closed Won (or is deleted, or moved to another organization), are taken back, and a serial
 * another Closed Won opportunity of the organization still carries is stored from that one instead.
 * Call after every write that can change an opportunity's stage, organization, lines or deletion.
 */
export async function syncOpportunityTallySerials(tx: TransactionClient, opportunityIds: readonly string[], actor: string): Promise<void> {
    for (const opportunityId of new Set(opportunityIds)) {
        const opportunity = await tx.opportunity.findUnique({ where: { id: opportunityId }, select: OPPORTUNITY_SERIAL_SELECT });
        const wanted = opportunity ? serialsToStore(opportunity) : [];
        const organizationId = opportunity?.organizationId ?? null;
        const stored = await tx.organizationTallySerial.findMany({ where: { opportunityId }, select: { id: true, organizationId: true, serialNo: true } });

        // Taken back: no longer carried here (or in another organization now).
        const wantedKeys = new Set(wanted.map((s) => s.serialNo));
        const gone = stored.filter((row) => row.organizationId !== organizationId || !wantedKeys.has(row.serialNo));
        if (gone.length > 0) await tx.organizationTallySerial.deleteMany({ where: { id: { in: gone.map((row) => row.id) } } });

        // Stored: what the organization doesn't hold yet (from any opportunity).
        if (organizationId && wanted.length > 0) {
            const held = await tx.organizationTallySerial.findMany({
                where: { organizationId, serialNo: { in: wanted.map((s) => s.serialNo) } },
                select: { id: true, serialNo: true, opportunityId: true, productId: true, productName: true },
            });
            const heldKeys = new Set(held.map((row) => row.serialNo));
            const missing = wanted.filter((s) => !heldKeys.has(s.serialNo));
            if (missing.length > 0) {
                await tx.organizationTallySerial.createMany({ data: missing.map((s) => ({ ...s, organizationId, opportunityId, createdBy: actor })) });
            }
            // Its own rows follow a line's new product.
            for (const row of held.filter((r) => r.opportunityId === opportunityId)) {
                const now = wanted.find((s) => s.serialNo === row.serialNo);
                if (now && (now.productId !== row.productId || now.productName !== row.productName)) {
                    await tx.organizationTallySerial.update({ where: { id: row.id }, data: { productId: now.productId, productName: now.productName } });
                }
            }
        }

        // A serial taken back that another Closed Won opportunity of the organization still carries stays stored, from it.
        for (const row of gone) await restoreFromOtherOpportunity(tx, row.organizationId, row.serialNo, opportunityId, actor);
    }
}

async function restoreFromOtherOpportunity(tx: TransactionClient, organizationId: string, serialNo: string, excludeId: string, actor: string): Promise<void> {
    const stillHeld = await tx.organizationTallySerial.findFirst({ where: { organizationId, serialNo }, select: { id: true } });
    if (stillHeld) return;
    const other = await tx.opportunity.findFirst({
        where: {
            id: { not: excludeId },
            organizationId,
            isDeleted: false,
            salesStage: CLOSED_WON_STAGE,
            // A line may hold several serials, comma separated (CRM-443); serialsToStore below checks the exact one.
            OR: [{ lineItems: { some: { tallySerialNo: { contains: serialNo } } } }, { tallySerialNo: serialNo, lineItems: { none: {} } }],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: OPPORTUNITY_SERIAL_SELECT,
    });
    const serial = other ? serialsToStore(other).find((s) => s.serialNo === serialNo) : undefined;
    if (!other || !serial) return;
    await tx.organizationTallySerial.create({ data: { ...serial, organizationId, opportunityId: other.id, createdBy: actor } });
}

/** One of an organization's serials (`GET /api/lookups/tally-serials`). */
export interface OrganizationTallySerialDto {
    serialNo: string;
    productId: string;
    productName: string;
    /** The opportunity it comes from: the Closed Won one it was stored from, else the first one whose line holds it ('' when none). */
    opportunityId: string;
    opportunityCode: string;
}

/** Most serials the list offers. */
const MAX_ORGANIZATION_SERIALS = 1000;

/**
 * The organization's serials, each once (CRM-393's list, CRM-448): those stored from its Closed Won opportunities,
 * oldest first, then those on the line items of its other live opportunities, so a line can pick any serial already
 * linked to the organization.
 */
export async function organizationTallySerials(organizationId: string): Promise<OrganizationTallySerialDto[]> {
    const [stored, lines] = await Promise.all([
        prisma.organizationTallySerial.findMany({
            where: { organizationId },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: { serialNo: true, productId: true, productName: true, opportunityId: true },
            take: MAX_ORGANIZATION_SERIALS,
        }),
        prisma.opportunityLineItem.findMany({
            where: { opportunity: { organizationId, isDeleted: false }, AND: [{ tallySerialNo: { not: null } }, { tallySerialNo: { not: '' } }] },
            orderBy: [{ opportunity: { createdAt: 'asc' } }, { opportunityId: 'asc' }, { sortOrder: 'asc' }],
            select: { tallySerialNo: true, productId: true, productName: true, opportunityId: true },
            take: MAX_ORGANIZATION_SERIALS,
        }),
    ]);
    const rows = [
        ...stored.map((row) => ({ ...row, serialNo: serialOf(row.serialNo) })),
        ...lines.flatMap((line) => splitSerials(line.tallySerialNo).map((serialNo) => ({ serialNo, productId: line.productId, productName: line.productName, opportunityId: line.opportunityId }))),
    ];
    const seen = new Set<string>();
    const unique = rows.filter((row) => (!row.serialNo || seen.has(row.serialNo) ? false : (seen.add(row.serialNo), true))).slice(0, MAX_ORGANIZATION_SERIALS);
    const oppIds = [...new Set(unique.map((row) => row.opportunityId).filter((id): id is string => Boolean(id)))];
    const codes = oppIds.length
        ? new Map((await prisma.opportunity.findMany({ where: { id: { in: oppIds } }, select: { id: true, opportunityCode: true } })).map((o) => [o.id, o.opportunityCode]))
        : new Map<string, string>();
    return unique.map((row) => ({
        serialNo: row.serialNo,
        productId: row.productId ?? '',
        productName: row.productName ?? '',
        opportunityId: row.opportunityId ?? '',
        opportunityCode: row.opportunityId ? (codes.get(row.opportunityId) ?? '') : '',
    }));
}

/**
 * The Tally Serial No an opportunity hands to a contract or development project made from it: its first line item's
 * (first) serial, else the legacy opportunity value.
 */
export function opportunityTallySerial(opportunity: { tallySerialNo?: string | null; lineItems?: readonly { tallySerialNo?: string | null }[] }): string {
    const fromLine = (opportunity.lineItems ?? []).map((line) => splitSerials(line.tallySerialNo)[0]).find(Boolean);
    return fromLine ?? serialOf(opportunity.tallySerialNo);
}
