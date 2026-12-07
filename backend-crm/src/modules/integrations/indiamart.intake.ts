import { ENV } from '../../config/env.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import { loadFollowUpContext, insertSystemActivity, type FollowUpContext } from '../activities/activity.system.js';
import { ACTIVITY_RELATED_MODULES, NOTE_TYPE, type ActivityRelatedModule } from '../activities/activity.schedule.js';
import { runActivityPostCommit, type ActivityCommitRow } from '../activities/activity.service.js';
import { SYSTEM_USER } from '../audit/auditUsers.js';
import { loadAutoAssignment, AUTO_ASSIGN } from '../auto-assignment/autoAssign.setting.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { addBusinessMinutes, type BusinessCalendar } from '../business-hours/businessTime.js';
import { resolveAddressPlaces } from '../cities/cityAddresses.js';
import { intakeRecord, type IntakeResult } from '../duplicates/duplicate.intake.js';
import type { DupModule } from '../duplicates/core/rules.js';
import { loadRatingConfig, newLeadRatingColumns } from '../leads/lead.followUp.js';
import { createLeadRecord } from '../leads/lead.service.js';
import { leadInputSchema, NEW_STATUS, type LeadInput } from '../leads/lead.validator.js';
import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { runInTransaction } from '../shared/transactions.js';
import type { IndiamartEnquiry } from './indiamart.client.js';
import { FALLBACK_NAME, INDIAMART_LEAD_SOURCE, mapEnquiry, type MappedEnquiry } from './indiamart.mapper.js';
import { INDIAMART_QUERY_TYPE_LABELS, type IndiamartQueryType, type IndiamartSettings } from './indiamart.settings.js';

/**
 * One IndiaMART enquiry into the CRM (INT-01, Jira CRM-282), through the duplicate rules' channel entry point
 * (`intakeRecord`, DAT-01):
 *
 * - A new lead (Lead Source IndiaMART, Status New, a Call follow-up 30 business minutes on, the enquiry in its
 *   Description), owned as auto-assignment decides (AUT-02) when it is on, else by the card's "Leads go to" person,
 *   who also gets the leads the rules leave with nobody. Rated and given its follow-up activity like any new lead; the
 *   owner is notified. Admin-required form fields aren't enforced: an enquiry is never refused for a field the buyer
 *   didn't fill. A value a lead field can't take (an unknown city, a malformed number) is left out of the field and
 *   stays in the Description.
 * - A warn match with an exact visible record, or a block match: no new lead, a Note on that record (its owner
 *   notified). Warn matches with nothing exact to link to: the lead is created anyway (acknowledged in its audit).
 * - Each enquiry is written to ConnectorItem by IndiaMART's query id in the same transaction as the lead or the note,
 *   so it is handled once however often pulls overlap. A failure is kept with the enquiry for the next pulls to retry.
 *
 * The CRM writes as the system user ("System" in the audit log), with full access.
 */

export const INDIAMART = 'indiamart';
export const INDIAMART_ACTOR: AuthUser = { id: 0, username: SYSTEM_USER, role: SUPER_ADMIN_ROLE };
/** The new lead's first call: this many business minutes after the enquiry is pulled. */
export const FIRST_CALL_MINUTES = 30;
/** Retries of a failed enquiry before it is left for an admin (shown in the run log). */
export const MAX_ATTEMPTS = 5;

export interface IntakeContext {
    settings: IndiamartSettings;
    activeCategories: ReadonlySet<string>;
    autoAssign: boolean;
    followUp: FollowUpContext;
    calendar: BusinessCalendar;
    now: Date;
}

/** Loaded once per pull, outside any transaction. */
export async function loadIntakeContext(settings: IndiamartSettings, now: Date): Promise<IntakeContext> {
    const [options, autoAssignment, followUp, calendar] = await Promise.all([
        prisma.dropdownOption.findMany({ where: { isActive: true, category: { key: 'shared_product_category', deletedAt: null } }, select: { value: true } }),
        loadAutoAssignment(),
        loadFollowUpContext(),
        businessCalendar(now),
    ]);
    return { settings, activeCategories: new Set(options.map((o) => o.value)), autoAssign: autoAssignment.leads.enabled, followUp, calendar, now };
}

/** The first call's date and time (business-timezone wall clock). */
export function firstCallSlot(calendar: BusinessCalendar, now: Date): { date: string; time: string } {
    const at = addBusinessMinutes(calendar, now, FIRST_CALL_MINUTES) ?? new Date(now.getTime() + FIRST_CALL_MINUTES * 60_000);
    const wall = instantToZonedWallClock(at, ENV.BUSINESS_TIMEZONE);
    return { date: wall.slice(0, 10), time: wall.slice(11, 16) };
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

/** City, state and country only as far as the address masters know them (an unknown city keeps its state). */
async function knownPlaces(tx: TransactionClient, input: LeadInput): Promise<void> {
    const tries: (keyof LeadInput)[][] = [[], ['primaryCity'], ['primaryCity', 'primaryState'], ['primaryCity', 'primaryState', 'primaryCountry', 'primaryPostalCode']];
    for (const drop of tries) {
        const probe: Record<string, unknown> = { primaryCity: input.primaryCity, primaryState: input.primaryState, primaryCountry: input.primaryCountry };
        for (const key of drop) probe[key] = undefined;
        try {
            await resolveAddressPlaces(tx, 'lead', probe);
            for (const key of drop) (input as Record<string, unknown>)[key] = undefined;
            return;
        } catch {
            // Try with less.
        }
    }
}

const linkable = (module: DupModule): module is DupModule & ActivityRelatedModule => (ACTIVITY_RELATED_MODULES as readonly string[]).includes(module);

async function ownerOf(tx: TransactionClient, module: DupModule & ActivityRelatedModule, id: string): Promise<string | null> {
    const select = { assignedTo: true } as const;
    const row =
        module === 'leads'
            ? await tx.lead.findFirst({ where: { id, isDeleted: false }, select })
            : module === 'contacts'
              ? await tx.contact.findFirst({ where: { id, isDeleted: false }, select })
              : module === 'organizations'
                ? await tx.organization.findFirst({ where: { id, isDeleted: false }, select })
                : null;
    return row?.assignedTo?.trim() || null;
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

const matchText = (result: IntakeResult): string => {
    const m = result.matches.find((x) => x.visible && x.id) ?? result.matches[0];
    if (!m) return 'matches an existing record';
    const what = [m.code, m.name].filter(Boolean).join(' ');
    return `${m.ruleLabel}${what ? `: ${what}` : ''}${m.deleted ? ' (deleted)' : ''}`;
};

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
    const input = leadInputFor(mapped, ctx.autoAssign ? AUTO_ASSIGN : (owner as string), firstCallSlot(ctx.calendar, ctx.now));

    const result = await intakeRecord({
        module: 'leads',
        source: 'indiamart',
        user: INDIAMART_ACTOR,
        onWarn: 'linkElseCreate',
        onBlock: 'link',
        create: async (tx) => {
            await knownPlaces(tx, input);
            const ratingConfig = await loadRatingConfig(tx);
            const rating = newLeadRatingColumns(ratingConfig, instantToZonedWallClock(ctx.now, ENV.BUSINESS_TIMEZONE).slice(0, 10), input.nextFollowupDate);
            const followUpRows: ActivityCommitRow[] = [];
            const lead = await createLeadRecord(tx, input, INDIAMART_ACTOR, rating, { channelOwner: owner ?? undefined }, {
                context: ctx.followUp,
                notify: true,
                rows: followUpRows,
                closingStatuses: ratingConfig.closingStatuses,
            });
            await writeItem(tx, existing, { runId, mapped, outcome: { outcome: 'created', recordModule: 'leads', recordId: lead.id, error: null } });
            return { id: lead.id, followUpRows };
        },
    });
    if (result.outcome === 'created' && result.record) return { outcome: 'created', recordModule: 'leads', recordId: result.record.id, error: null };

    if (result.outcome === 'linked' && result.record && linkable(result.record.module)) {
        const target = { module: result.record.module, id: result.record.id };
        const row = await runInTransaction(async (tx) => {
            const assignee = (await ownerOf(tx, target.module, target.id)) ?? owner;
            if (!assignee) return null;
            const note = await insertSystemActivity(
                tx,
                {
                    followupType: NOTE_TYPE,
                    subject: `IndiaMART enquiry: ${mapped.summary}`.slice(0, 200),
                    assignedTo: assignee,
                    relatedModule: target.module,
                    relatedId: target.id,
                    remarks: mapped.lead.description,
                },
                SYSTEM_USER,
                ctx.now,
                { activityConfig: ctx.followUp.activityConfig, notify: true },
            );
            await writeItem(tx, existing, { runId, mapped, outcome: { outcome: 'linked', recordModule: target.module, recordId: target.id, error: null } });
            return note;
        });
        if (row) {
            await cacheService.invalidateEntityCaches('activities');
            await runActivityPostCommit([row], SYSTEM_USER);
            return { outcome: 'linked', recordModule: target.module, recordId: target.id, error: null };
        }
    }

    // A block with nothing to link to (or a match that can't carry a note): left for an admin, named in the run log.
    const outcome: ItemOutcome = { outcome: 'skipped', recordModule: result.record?.module ?? null, recordId: result.record?.id ?? null, error: `Not added: ${matchText(result)}.` };
    await writeItem(prisma, existing, { runId, mapped, outcome });
    return outcome;
}
