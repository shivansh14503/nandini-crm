import { prisma, type TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { tallySerialIssue } from '../../validators/tallySerial.js';

/**
 * Tally Serial No on opportunity line items (Jira CRM-390 to CRM-394).
 *
 * - Each line item has its own Tally Serial No (9 digits starting with 7), picked from the organization's serials or
 *   typed (CRM-393). The opportunity-level field is gone; its old value moved to the first line item (migration
 *   20270223090000_line_item_tally_serials), or stays in `Opportunity.tallySerialNo` when there was no line.
 * - A line whose product has Tally Serial Required = Yes (Product Catalog, CRM-391) needs one when the opportunity is
 *   saved as Closed Won.
 * - While an opportunity is Closed Won, its line serials are stored on its organization (`OrganizationTallySerial`,
 *   CRM-392), once per organization. Leaving Closed Won (or being deleted) takes back the serials stored from it,
 *   unless another Closed Won opportunity of the organization still carries them.
 */

export const CLOSED_WON_STAGE = 'Closed Won';
export const isClosedWon = (salesStage: string | null | undefined): boolean => (salesStage ?? '').trim() === CLOSED_WON_STAGE;

/** The Product Catalog's Tally Serial Required value that makes the serial mandatory at Closed Won. */
export const TALLY_SERIAL_REQUIRED = 'Yes';

const serialOf = (value: string | null | undefined): string => (value ?? '').trim();

export interface SerialLine {
    productId?: string | null;
    productName: string;
    tallySerialNo?: string | null;
}

export interface SerialIssue {
    path: string[];
    message: string;
}

export const serialRequiredMessage = (productName: string) => `Tally Serial No is required for ${productName} when Sales Stage is ${CLOSED_WON_STAGE}.`;

/**
 * The line items' Tally Serial No problems (pure). A serial must be 9 digits starting with 7, except one the
 * opportunity already had saved (`saved`: older values typed before the rule keep saving). At Closed Won, a line whose
 * product is in `required` needs one.
 */
export function lineSerialIssues(
    lines: readonly SerialLine[],
    options: { salesStage: string; required: ReadonlySet<string>; saved?: ReadonlySet<string> },
): SerialIssue[] {
    const won = isClosedWon(options.salesStage);
    const issues: SerialIssue[] = [];
    lines.forEach((line, index) => {
        const serial = serialOf(line.tallySerialNo);
        const path = ['lineItems', String(index), 'tallySerialNo'];
        if (serial) {
            const problem = options.saved?.has(serial) ? null : tallySerialIssue(serial);
            if (problem) issues.push({ path, message: problem });
        } else if (won && line.productId && options.required.has(line.productId)) {
            issues.push({ path, message: serialRequiredMessage(line.productName || 'this product') });
        }
    });
    return issues;
}

/** The ids, among `productIds`, of products whose Tally Serial Required is Yes. */
export async function serialRequiredProductIds(tx: Pick<TransactionClient, 'product'>, productIds: readonly string[]): Promise<Set<string>> {
    const ids = [...new Set(productIds.filter(Boolean))];
    if (ids.length === 0) return new Set();
    const rows = await tx.product.findMany({ where: { id: { in: ids }, tallySerialRequired: TALLY_SERIAL_REQUIRED }, select: { id: true } });
    return new Set(rows.map((row) => row.id));
}

/**
 * Refuses a save whose lines break the Tally Serial No rules (`lineSerialIssues`). `opportunityId`: the opportunity
 * being edited, null for a new one. Its saved serials, and those its organization holds, keep saving as they are.
 */
export async function assertLineSerials(
    tx: TransactionClient,
    { opportunityId, organizationId }: { opportunityId: string | null; organizationId: string | null },
    lines: readonly SerialLine[],
    salesStage: string,
): Promise<void> {
    if (lines.length === 0) return;
    const savedRows = opportunityId ? await tx.opportunityLineItem.findMany({ where: { opportunityId }, select: { tallySerialNo: true } }) : [];
    // A serial picked from the organization's list was saved before too.
    const typed = [...new Set(lines.map((line) => serialOf(line.tallySerialNo)).filter(Boolean))];
    const listed = organizationId && typed.length > 0 ? await tx.organizationTallySerial.findMany({ where: { organizationId, serialNo: { in: typed } }, select: { serialNo: true } }) : [];
    const saved = new Set([...savedRows.map((row) => row.tallySerialNo), ...listed.map((row) => row.serialNo)].map(serialOf).filter(Boolean));
    const required = isClosedWon(salesStage) ? await serialRequiredProductIds(tx, lines.map((line) => line.productId ?? '')) : new Set<string>();
    const issues = lineSerialIssues(lines, { salesStage, required, saved });
    if (issues.length > 0) throw HttpError.badRequest(issues[0].message, issues);
}

/** One serial an opportunity stores on its organization: the first line carrying it (or the legacy opportunity value). */
export interface StoredSerial {
    serialNo: string;
    productId: string | null;
    productName: string | null;
}

/**
 * The serials a Closed Won opportunity stores on its organization (pure): each line's serial once, in line order;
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
        const serialNo = serialOf(line.tallySerialNo);
        if (serialNo && !out.has(serialNo)) out.set(serialNo, { serialNo, productId: line.productId || null, productName: line.productName || null });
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
            OR: [{ lineItems: { some: { tallySerialNo: serialNo } } }, { tallySerialNo: serialNo, lineItems: { none: {} } }],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: OPPORTUNITY_SERIAL_SELECT,
    });
    const serial = other ? serialsToStore(other).find((s) => s.serialNo === serialNo) : undefined;
    if (!other || !serial) return;
    await tx.organizationTallySerial.create({ data: { ...serial, organizationId, opportunityId: other.id, createdBy: actor } });
}

/** One of an organization's stored serials (`GET /api/lookups/tally-serials`). */
export interface OrganizationTallySerialDto {
    serialNo: string;
    productId: string;
    productName: string;
    /** The Closed Won opportunity it was stored from ('' when none). */
    opportunityId: string;
    opportunityCode: string;
}

/** The organization's stored serials (CRM-393's list), each once, oldest first. */
export async function organizationTallySerials(organizationId: string): Promise<OrganizationTallySerialDto[]> {
    const rows = await prisma.organizationTallySerial.findMany({
        where: { organizationId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { serialNo: true, productId: true, productName: true, opportunityId: true },
        take: 1000,
    });
    const seen = new Set<string>();
    const unique = rows.filter((row) => (seen.has(row.serialNo) ? false : (seen.add(row.serialNo), true)));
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
 * serial, else the legacy opportunity value.
 */
export function opportunityTallySerial(opportunity: { tallySerialNo?: string | null; lineItems?: readonly { tallySerialNo?: string | null }[] }): string {
    const fromLine = (opportunity.lineItems ?? []).map((line) => serialOf(line.tallySerialNo)).find(Boolean);
    return fromLine ?? serialOf(opportunity.tallySerialNo);
}
