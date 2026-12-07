import { prisma, type TransactionClient } from '../../config/prisma.js';
import { AUTO_ASSIGN } from '../auto-assignment/autoAssign.setting.js';
import { activeProductCategories, firstCallSlot, intakeChannelLead, loadChannelContext, type ChannelContext } from '../leads/lead.channel.js';
import { leadInputSchema, NEW_STATUS, type LeadInput } from '../leads/lead.validator.js';
import type { IndiamartEnquiry } from './indiamart.client.js';
import { FALLBACK_NAME, INDIAMART_LEAD_SOURCE, mapEnquiry, type MappedEnquiry } from './indiamart.mapper.js';
import { INDIAMART_QUERY_TYPE_LABELS, type IndiamartQueryType, type IndiamartSettings } from './indiamart.settings.js';

/**
 * One IndiaMART enquiry into the CRM (INT-01, Jira CRM-282), as a channel lead (leads/lead.channel.ts: a new lead, or a
 * note on the matching record, through the duplicate rules):
 *
 * - The lead: Lead Source IndiaMART, Status New, a Call follow-up 30 business minutes on, the enquiry in its
 *   Description; owned as auto-assignment decides when it is on, else by the card's "Leads go to" person, who also gets
 *   the leads the rules leave with nobody. A value a lead field can't take (an unknown city, a malformed number) is
 *   left out of the field and stays in the Description.
 * - Each enquiry is written to ConnectorItem by IndiaMART's query id in the same transaction as the lead or the note,
 *   so it is handled once however often pulls overlap. A failure is kept with the enquiry for the next pulls to retry.
 */

export const INDIAMART = 'indiamart';
/** Retries of a failed enquiry before it is left for an admin (shown in the run log). */
export const MAX_ATTEMPTS = 5;

export interface IntakeContext extends ChannelContext {
    settings: IndiamartSettings;
    activeCategories: ReadonlySet<string>;
}

/** Loaded once per pull, outside any transaction. */
export async function loadIntakeContext(settings: IndiamartSettings, now: Date): Promise<IntakeContext> {
    const [categories, channel] = await Promise.all([activeProductCategories(), loadChannelContext(now)]);
    return { ...channel, settings, activeCategories: new Set(categories) };
}

/** Fields a value may be dropped from when the lead rules refuse it (it stays in the Description). */
const DROPPABLE = ['mobile', 'otherPhone', 'emailAddress', 'organizationName', 'primaryAddress', 'primaryPostalCode', 'productCategory'] as const;

/**
 * The lead create input for an enquiry. A refused optional value is dropped (a refused name becomes "IndiaMART
 * Buyer") and the input is checked again; anything else refused throws.
 */
export function leadInputFor(mapped: MappedEnquiry, assignedTo: string, slot: { date: string; time: string }): LeadInput {
    const lead = mapped.lead;
    const raw: Record<string, unknown> = {
        name: lead.name,
        mobile: lead.mobile,
        otherPhone: lead.otherPhone,
        emailAddress: lead.emails.map((email, i) => ({ email, isPrimary: i === 0 })),
        organizationName: lead.organizationName,
        primaryAddress: lead.primaryAddress,
        primaryCity: lead.primaryCity,
        primaryState: lead.primaryState,
        primaryPostalCode: lead.primaryPostalCode,
        primaryCountry: lead.primaryCountry,
        productCategory: lead.productCategory,
        description: lead.description,
        leadSource: INDIAMART_LEAD_SOURCE,
        status: NEW_STATUS,
        followupType: 'Call',
        nextFollowupDate: slot.date,
        nextFollowupTime: slot.time,
        remarks: 'Enquiry from IndiaMART',
        assignedTo,
        customFields: {},
    };
    for (let attempt = 0; attempt <= DROPPABLE.length; attempt += 1) {
        const parsed = leadInputSchema.safeParse(raw);
        if (parsed.success) return parsed.data;
        const fields = new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? '')));
        let dropped = false;
        for (const field of fields) {
            if (field === 'name' && raw.name !== FALLBACK_NAME) {
                raw.name = FALLBACK_NAME;
                dropped = true;
            } else if ((DROPPABLE as readonly string[]).includes(field)) {
                raw[field] = field === 'emailAddress' || field === 'productCategory' ? [] : undefined;
                dropped = true;
            }
        }
        if (!dropped) throw new Error(`invalid_enquiry: ${parsed.error.issues[0]?.message ?? 'the lead values were refused'}`);
    }
    return leadInputSchema.parse(raw);
}

export interface ItemOutcome {
    outcome: 'created' | 'linked' | 'skipped' | 'failed';
    recordModule: string | null;
    recordId: string | null;
    error: string | null;
}

interface ExistingItem {
    id: string;
    attempts: number;
}

interface ItemWrite {
    runId: string;
    mapped: MappedEnquiry;
    outcome: ItemOutcome;
    payloadJson?: string | null;
}

/** Writes (or, for a retried enquiry, rewrites) the enquiry's ConnectorItem row. */
export async function writeItem(db: TransactionClient | typeof prisma, existing: ExistingItem | null, w: ItemWrite): Promise<void> {
    const data = {
        runId: w.runId,
        receivedAt: w.mapped.receivedAt ?? new Date(),
        kind: w.mapped.kind?.slice(0, 10) ?? null,
        senderName: w.mapped.senderName,
        summary: w.mapped.summary,
        outcome: w.outcome.outcome,
        recordModule: w.outcome.recordModule,
        recordId: w.outcome.recordId,
        error: w.outcome.error?.slice(0, 300) ?? null,
        payloadJson: w.payloadJson ?? null,
    };
    if (existing) await db.connectorItem.update({ where: { id: existing.id }, data: { ...data, attempts: existing.attempts + 1 } });
    else await db.connectorItem.create({ data: { ...data, connector: INDIAMART, externalId: w.mapped.externalId } });
}

/** Handles one enquiry: a lead, a note on the matching record, or skipped. Throws when it can't be saved (caller retries). */
export async function handleEnquiry(enquiry: IndiamartEnquiry, ctx: IntakeContext, runId: string, existing: ExistingItem | null): Promise<ItemOutcome> {
    const mapped = mapEnquiry(enquiry, ctx.settings.productMap, ctx.activeCategories);
    const kind = mapped.kind as IndiamartQueryType | null;
    if (kind && kind in INDIAMART_QUERY_TYPE_LABELS && !ctx.settings.queryTypes.includes(kind)) {
        const outcome: ItemOutcome = { outcome: 'skipped', recordModule: null, recordId: null, error: `Not taken: ${INDIAMART_QUERY_TYPE_LABELS[kind].toLowerCase()} are switched off.` };
        await writeItem(prisma, existing, { runId, mapped, outcome });
        return outcome;
    }
    const owner = ctx.settings.owner;
    if (!ctx.autoAssign && !owner) throw new Error('no_owner: pick who gets IndiaMART leads on the IndiaMART card (or switch auto-assignment on).');
    const result = await intakeChannelLead({
        source: 'indiamart',
        input: leadInputFor(mapped, ctx.autoAssign ? AUTO_ASSIGN : (owner as string), firstCallSlot(ctx.calendar, ctx.now)),
        channelOwner: owner,
        ctx,
        note: { subject: `IndiaMART enquiry: ${mapped.summary}`, remarks: mapped.lead.description },
        record: (tx, o) => writeItem(tx, existing, { runId, mapped, outcome: { outcome: o.outcome, recordModule: o.recordModule, recordId: o.recordId, error: null } }),
    });
    const outcome: ItemOutcome = { outcome: result.outcome, recordModule: result.recordModule, recordId: result.recordId, error: result.reason };
    // A skip is logged here (a lead or a note was logged in its own transaction).
    if (result.outcome === 'skipped') await writeItem(prisma, existing, { runId, mapped, outcome });
    return outcome;
}
