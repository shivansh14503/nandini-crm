import { StatusCodes } from 'http-status-codes';
import type { TransactionClient } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { heldText } from '../approvals/approval.core.js';
import { heldByStatus } from '../approvals/approval.status.js';
import { lockRecords } from '../shared/transactions.js';
import {
    BUILT_IN_QUOTE_STAGES,
    CLOSED_QUOTE_STAGE_RULES,
    DRAFT_QUOTE_STAGE,
    QUOTE_STAGE_CATEGORY_KEY,
    QUOTE_STAGE_RULES,
    QUOTE_STAGE_RULE_FOR_SALES_STAGE,
    QUOTE_STAGE_RULE_META_KEY,
    isQuoteStageRule,
    type QuoteStageRule,
} from './quotation.stageOptions.js';

export * from './quotation.stageOptions.js';

/**
 * Automatic Quote Stage changes (Jira CRM-102, CRM-246). Every path that saves a quotation or an opportunity (form,
 * drawer, import, API) runs through these, so the rules hold everywhere:
 *  • a new quotation starts at the "starts here" stage (Draft);
 *  • a new quotation on an opportunity that already has quotations revises them: the earlier ones move to the
 *    "revised" stage (Revised) and the new one starts at Draft;
 *  • when the opportunity's Sales Stage changes to Negotiation / On Hold / Closed Won / Closed Lost, its quotations
 *    (except revised ones) move to the Negotiation / On Hold / Confirmed / Closed Lost stage.
 * Quote Stage is set only by these rules (CRM-246): the form shows it locked and the API ignores a sent value.
 *
 * The Quote Stage options are not locked (CRM-239): an admin may rename, delete, reorder and add them in Admin ›
 * Dropdown Manager. Each built-in option carries its rule in its meta (`quoteStageRule`), which stays with the option
 * when it is renamed (the option's value, and every record holding it, follows the new name). The rules look the
 * option up by that key, never by its name; a rule whose option was deleted does nothing.
 */

/** The Quote Stage options now: the option value of each rule, and the dropdown's default option. */
export interface QuoteStageConfig {
    byRule: ReadonlyMap<QuoteStageRule, string>;
    defaultValue: string | null;
    /** Every active option value, in list order. */
    values: readonly string[];
}

/** The built-in stages, for a database without the dropdown (before the first seed). */
export const BUILT_IN_QUOTE_STAGE_CONFIG: QuoteStageConfig = {
    byRule: new Map(QUOTE_STAGE_RULES.map((rule) => [rule, BUILT_IN_QUOTE_STAGES[rule]])),
    defaultValue: DRAFT_QUOTE_STAGE,
    values: QUOTE_STAGE_RULES.map((rule) => BUILT_IN_QUOTE_STAGES[rule]),
};

function ruleOf(metaJson: string | null): QuoteStageRule | null {
    if (!metaJson) return null;
    try {
        const meta: unknown = JSON.parse(metaJson);
        const rule = meta && typeof meta === 'object' ? (meta as Record<string, unknown>)[QUOTE_STAGE_RULE_META_KEY] : undefined;
        return isQuoteStageRule(rule) ? rule : null;
    } catch {
        return null;
    }
}

/** Builds the config from the dropdown's active options (in list order; the first option of a rule wins). */
export function quoteStageConfigFrom(options: { value: string; metaJson: string | null; isDefault: boolean }[]): QuoteStageConfig {
    const byRule = new Map<QuoteStageRule, string>();
    for (const option of options) {
        const rule = ruleOf(option.metaJson);
        if (rule && !byRule.has(rule)) byRule.set(rule, option.value);
    }
    return { byRule, defaultValue: options.find((o) => o.isDefault)?.value ?? null, values: options.map((o) => o.value) };
}

type StageReader = Pick<TransactionClient, 'dropdownCategory'>;

/** Reads the Quote Stage options (Admin › Dropdown Manager). */
export async function loadQuoteStageConfig(db: StageReader): Promise<QuoteStageConfig> {
    const category = await db.dropdownCategory.findUnique({
        where: { key: QUOTE_STAGE_CATEGORY_KEY },
        select: {
            deletedAt: true,
            options: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }], select: { value: true, metaJson: true, isDefault: true } },
        },
    });
    if (!category || category.deletedAt) return BUILT_IN_QUOTE_STAGE_CONFIG;
    return quoteStageConfigFrom(category.options);
}

/** The stage a new quotation starts at: the "starts here" option, else the dropdown's default, else Draft. */
export const startingQuoteStage = (config: QuoteStageConfig): string => config.byRule.get('draft') ?? config.defaultValue ?? DRAFT_QUOTE_STAGE;

/** The Quote Stages that end a quotation (for "open records" filters). */
export const closedQuoteStages = (config: QuoteStageConfig): string[] =>
    CLOSED_QUOTE_STAGE_RULES.map((rule) => config.byRule.get(rule)).filter((v): v is string => Boolean(v));

/**
 * SQL: whether the quotation stage `stage` (a column) has moved past the starting stage, i.e. the quotation was sent.
 * Reads the option that starts quotations (`quoteStageRule` draft) in the query, so a renamed Draft still counts as
 * not sent; without that option, the built-in 'Draft' does.
 */
export function quoteSentSql(stage: Prisma.Sql): Prisma.Sql {
    const starting = Prisma.sql`SELECT [o].[value] FROM [dbo].[DropdownOption] AS [o]
        INNER JOIN [dbo].[DropdownCategory] AS [c] ON [c].[id] = [o].[categoryId]
        WHERE [c].[key] = ${QUOTE_STAGE_CATEGORY_KEY} AND [c].[deletedAt] IS NULL
          AND (CASE WHEN ISJSON([o].[metaJson]) = 1 THEN JSON_VALUE([o].[metaJson], ${`$.${QUOTE_STAGE_RULE_META_KEY}`}) END) = ${'draft'}`;
    return Prisma.sql`(ISNULL(${stage}, '') <> '' AND ${stage} <> ${DRAFT_QUOTE_STAGE} AND ${stage} NOT IN (${starting}))`;
}

/** The Quote Stage an opportunity's quotations take at this Sales Stage, or null when the stage sets none. */
export function quoteStageForSalesStage(salesStage: string | null | undefined, config: QuoteStageConfig = BUILT_IN_QUOTE_STAGE_CONFIG): string | null {
    const rule = QUOTE_STAGE_RULE_FOR_SALES_STAGE[(salesStage ?? '').trim()];
    return rule ? (config.byRule.get(rule) ?? null) : null;
}

/** The built-in "this Sales Stage sets that Quote Stage" pairs, with the Quote Stage options as they are now. */
export const builtInQuoteStagePairs = (config: QuoteStageConfig): { from: string; to: string }[] =>
    Object.entries(QUOTE_STAGE_RULE_FOR_SALES_STAGE).flatMap(([from, rule]) => {
        const to = config.byRule.get(rule);
        return to ? [{ from, to }] : [];
    });

/** Moves the given live quotations to `stage`, one audit entry each with the reason. Returns how many moved. */
async function moveQuotations(
    tx: TransactionClient,
    where: { opportunityId?: string; id?: string; excludeId?: string; skipStages: string[] },
    stage: string,
    reason: string,
    user: AuthUser,
): Promise<number> {
    const find = () =>
        tx.quotation.findMany({
            where: {
                ...(where.opportunityId ? { opportunityId: where.opportunityId } : {}),
                ...(where.id ? { id: where.id } : {}),
                isDeleted: false,
                quoteStage: { notIn: where.skipStages },
                ...(where.excludeId ? { id: { not: where.excludeId } } : {}),
            },
            select: { id: true, quoteStage: true },
        });
    const candidates = await find();
    if (candidates.length === 0) return 0;
    // Same lock as a quotation edit, so a concurrent edit can't write back the old stage.
    await lockRecords(tx, 'quotation', candidates.map((q) => q.id));
    const rows = await find();
    if (rows.length === 0) return 0;
    await tx.quotation.updateMany({ where: { id: { in: rows.map((q) => q.id) } }, data: { quoteStage: stage, updatedBy: user.username } });
    await auditService.recordMany(
        tx,
        rows.map((q) => ({
            entityType: 'Quotation' as const,
            entityId: q.id,
            action: 'UPDATE' as const,
            changedBy: user.username,
            changes: { quoteStage: { from: q.quoteStage, to: stage }, reason },
        })),
    );
    return rows.length;
}

/**
 * A new quotation on an opportunity revises the opportunity's earlier quotations: they move to the "revised" stage
 * (none when an admin deleted that option).
 * Call after the new quotation is inserted. Returns how many earlier quotations moved.
 */
export async function reviseEarlierQuotations(tx: TransactionClient, opportunityId: string, newQuotationId: string, quotationCode: string, user: AuthUser): Promise<number> {
    const revised = (await loadQuoteStageConfig(tx)).byRule.get('revised');
    if (!revised) return 0;
    return moveQuotations(tx, { opportunityId, excludeId: newQuotationId, skipStages: [revised] }, revised, `Revised by ${quotationCode}`, user);
}

/**
 * "Revise Quotation" (CRM-235): the revised quotation moves to the "revised" stage (with its opportunity's other
 * quotations, `reviseEarlierQuotations`). Use for a quotation without an opportunity. Returns 1 when it moved.
 */
export async function markQuotationRevised(tx: TransactionClient, quotationId: string, revisionCode: string, user: AuthUser): Promise<number> {
    const revised = (await loadQuoteStageConfig(tx)).byRule.get('revised');
    if (!revised) return 0;
    return moveQuotations(tx, { id: quotationId, skipStages: [revised] }, revised, `Revised by ${revisionCode}`, user);
}

/**
 * The opportunity's Sales Stage changed: its quotations (except revised ones) follow it when the new stage has a
 * Quote Stage: `pairs` when an admin set them on the built-in rule (CRM-642), else QUOTE_STAGE_RULE_FOR_SALES_STAGE.
 * A Quote Stage that is no longer an option moves nothing. Returns the stage and how many quotations moved.
 */
export async function syncQuotationsToSalesStage(
    tx: TransactionClient,
    opportunityId: string,
    salesStage: string,
    user: AuthUser,
    pairs?: readonly { from: string; to: string }[],
): Promise<{ stage: string | null; moved: number }> {
    const config = await loadQuoteStageConfig(tx);
    const picked = pairs?.find((p) => p.from === salesStage.trim())?.to;
    const stage = pairs ? (picked && config.values.includes(picked) ? picked : null) : quoteStageForSalesStage(salesStage, config);
    if (!stage) return { stage: null, moved: 0 };
    const revised = config.byRule.get('revised');
    const skipStages = revised ? [revised, stage] : [stage];
    await assertQuotationsMayMoveOn(tx, opportunityId, skipStages, stage, config);
    const moved = await moveQuotations(tx, { opportunityId, skipStages }, stage, `Opportunity moved to ${salesStage.trim()}`, user);
    return { stage, moved };
}

/** Rules a quotation may move to while it isn't approved: back to the start, on hold, lost or revised. */
const STAGES_FREE_OF_APPROVAL: readonly QuoteStageRule[] = ['draft', 'on_hold', 'closed_lost', 'revised'];

/**
 * The Quote Stage hold of approvals (CRM-654): a quotation that isn't approved doesn't move on to Negotiation, Confirmed
 * or an admin's own stage with its opportunity, when its approval process holds the Quote Stage. The opportunity's save
 * is refused (409 APPROVAL_REQUIRED) naming the quotation, rather than leaving its quotations behind its Sales Stage.
 */
async function assertQuotationsMayMoveOn(tx: TransactionClient, opportunityId: string, skipStages: string[], stage: string, config: QuoteStageConfig): Promise<void> {
    const rule = QUOTE_STAGE_RULES.find((r) => config.byRule.get(r) === stage);
    if (rule && STAGES_FREE_OF_APPROVAL.includes(rule)) return;
    const moving = await tx.quotation.findMany({ where: { opportunityId, isDeleted: false, quoteStage: { notIn: skipStages } }, select: { id: true, quotationCode: true } });
    const held = await heldByStatus(tx, 'quotations', moving.map((q) => q.id), 'quoteStage');
    if (held.length === 0) return;
    const code = moving.find((q) => q.id === held[0].id)?.quotationCode ?? '';
    const others = held.length > 1 ? ` (and ${held.length - 1} more)` : '';
    throw new HttpError(`${heldText(held[0].state, `quotation ${code}`.trim(), 'quoteStage')}${others}`, StatusCodes.CONFLICT, { code: 'APPROVAL_REQUIRED' });
}

/** Whether a quotation on this opportunity already exists, i.e. a new one is a revision. */
export async function opportunityHasQuotations(tx: TransactionClient, opportunityId: string): Promise<boolean> {
    return (await tx.quotation.count({ where: { opportunityId, isDeleted: false } })) > 0;
}

/**
 * Whether a quotation is an older version (Jira CRM-237): a live quotation revises it, or it is at the "revised"
 * stage (a newer quotation was made for its opportunity). Older versions stay as they were sent: they can't be
 * revised again or edited (only their owner may change, e.g. when a leaver's records move).
 */
export async function quotationSuperseded(tx: Pick<TransactionClient, 'quotation' | 'dropdownCategory'>, quotation: { id: string; quoteStage: string }, config?: QuoteStageConfig): Promise<boolean> {
    const revised = (config ?? (await loadQuoteStageConfig(tx))).byRule.get('revised');
    if (revised && quotation.quoteStage === revised) return true;
    return (await tx.quotation.count({ where: { revisionOfId: quotation.id, isDeleted: false } })) > 0;
}

/** Rules whose stage a quotation can't be revised from (CRM-237 and the decisions of 2026-12-03): won, lost or revised. */
export const NOT_REVISABLE_QUOTE_STAGE_RULES: readonly QuoteStageRule[] = ['confirmed', 'closed_lost', 'revised'];
