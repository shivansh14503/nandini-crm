import { ENV } from '../../config/env.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import { loadFollowUpContext, insertSystemActivity, type FollowUpContext } from '../activities/activity.system.js';
import { ACTIVITY_RELATED_MODULES, NOTE_TYPE, type ActivityRelatedModule } from '../activities/activity.schedule.js';
import { runActivityPostCommit, type ActivityCommitRow } from '../activities/activity.service.js';
import { SYSTEM_USER } from '../audit/auditUsers.js';
import { loadAutoAssignment } from '../auto-assignment/autoAssign.setting.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { addBusinessMinutes, type BusinessCalendar } from '../business-hours/businessTime.js';
import { resolveAddressPlaces } from '../cities/cityAddresses.js';
import { intakeRecord, type IntakeResult, type IntakeSource } from '../duplicates/duplicate.intake.js';
import type { DupModule } from '../duplicates/core/rules.js';
import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { runInTransaction } from '../shared/transactions.js';
import { inSaveRule } from '../workflows/workflow.inSave.js';
import { loadRatingConfig, newLeadRatingColumns } from './lead.followUp.js';
import { createLeadRecord } from './lead.service.js';
import type { LeadInput } from './lead.validator.js';

/**
 * A lead from an outside channel (IndiaMART INT-01, web forms SAL-05), through the duplicate rules' channel entry point
 * (`intakeRecord`, DAT-01):
 *
 * - No match: a new lead, owned as auto-assignment decides (AUT-02) when the input's Assigned To is AUTO_ASSIGN, with
 *   the channel's own person as the rules' fallback (`channelOwner`). Rated and given its follow-up activity like any
 *   new lead; the owner is notified. Admin-required form fields aren't enforced: a channel is never refused for a field
 *   the buyer didn't fill. City, state and country are kept only as far as the address masters know them.
 * - A warn match with an exact visible record, or a block match: no new lead, a Note on that record (its owner
 *   notified). Warn matches with nothing exact to link to: the lead is created anyway (acknowledged in its audit).
 * - A block with nothing to link to: skipped, with the rule named.
 *
 * The channel writes its own log row (`record`) in the same transaction as the lead or the note, so an enquiry is
 * handled once. The CRM writes as the system user ("System" in the audit log), with full access.
 */

export const CHANNEL_ACTOR: AuthUser = { id: 0, username: SYSTEM_USER, role: SUPER_ADMIN_ROLE };
/** The new lead's first call: this many business minutes after the enquiry arrives, unless the built-in rule says otherwise. */
export const FIRST_CALL_MINUTES = 30;

export interface ChannelContext {
    /** Lead auto-assignment is on. */
    autoAssign: boolean;
    followUp: FollowUpContext;
    calendar: BusinessCalendar;
    now: Date;
}

/** Loaded once per pull or submission, outside any transaction. */
export async function loadChannelContext(now: Date): Promise<ChannelContext> {
    const [autoAssignment, followUp, calendar] = await Promise.all([loadAutoAssignment(), loadFollowUpContext(), businessCalendar(now)]);
    return { autoAssign: autoAssignment.leads.enabled, followUp, calendar, now };
}

/** The first call's date and time (business-timezone wall clock), `minutes` business minutes after `now`. */
export function firstCallSlot(calendar: BusinessCalendar, now: Date, minutes = FIRST_CALL_MINUTES): { date: string; time: string } {
    const at = addBusinessMinutes(calendar, now, minutes) ?? new Date(now.getTime() + minutes * 60_000);
    const wall = instantToZonedWallClock(at, ENV.BUSINESS_TIMEZONE);
    return { date: wall.slice(0, 10), time: wall.slice(11, 16) };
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

const matchText = (result: IntakeResult): string => {
    const m = result.matches.find((x) => x.visible && x.id) ?? result.matches[0];
    if (!m) return 'matches an existing record';
    const what = [m.code, m.name].filter(Boolean).join(' ');
    return `${m.ruleLabel}${what ? `: ${what}` : ''}`;
};

export interface ChannelOutcome {
    outcome: 'created' | 'linked' | 'skipped';
    recordModule: string | null;
    recordId: string | null;
    /** Why a skipped enquiry wasn't added (the matching rule and record). */
    reason: string | null;
}

export interface ChannelLeadArgs {
    source: IntakeSource;
    /** The lead to create; Assigned To is AUTO_ASSIGN or the channel's person. */
    input: LeadInput;
    /** The channel's own person: auto-assignment's fallback, and the note's assignee when the record has no owner. */
    channelOwner: string | null;
    ctx: ChannelContext;
    /** The Note added to a matching record instead of a new lead. */
    note: { subject: string; remarks: string };
    /** The channel's log row, written in the same transaction as the lead or the note. */
    record(tx: TransactionClient, outcome: ChannelOutcome): Promise<void>;
}

/** One enquiry: a new lead, a note on the matching record, or skipped (the caller logs a skip). Throws when it can't be saved. */
export async function intakeChannelLead(args: ChannelLeadArgs): Promise<ChannelOutcome> {
    const { input, ctx } = args;
    // The first call is the built-in workflow rule `lead.channelFirstCall` (CRM-643): an admin may turn it off (the lead
    // then arrives without a follow-up), narrow it with conditions on the lead, or change its minutes.
    const firstCall = await inSaveRule(prisma, 'lead.channelFirstCall', { record: () => ({ ...input }) });
    const minutes = typeof firstCall?.settings.minutes === 'number' ? firstCall.settings.minutes : FIRST_CALL_MINUTES;
    const slot = firstCall ? firstCallSlot(ctx.calendar, ctx.now, minutes) : null;
    input.nextFollowupDate = slot?.date;
    input.nextFollowupTime = slot?.time;
    const result = await intakeRecord({
        module: 'leads',
        source: args.source,
        user: CHANNEL_ACTOR,
        onWarn: 'linkElseCreate',
        onBlock: 'link',
        create: async (tx) => {
            await knownPlaces(tx, input);
            const ratingConfig = await loadRatingConfig(tx);
            const rating = newLeadRatingColumns(ratingConfig, instantToZonedWallClock(ctx.now, ENV.BUSINESS_TIMEZONE).slice(0, 10), input.nextFollowupDate);
            const followUpRows: ActivityCommitRow[] = [];
            const lead = await createLeadRecord(tx, input, CHANNEL_ACTOR, rating, { channelOwner: args.channelOwner ?? undefined }, {
                context: ctx.followUp,
                notify: true,
                rows: followUpRows,
                closingStatuses: ratingConfig.closingStatuses,
            });
            if (firstCall && slot) await firstCall.log(tx, lead, `First call set for ${slot.date} ${slot.time}`, CHANNEL_ACTOR);
            await args.record(tx, { outcome: 'created', recordModule: 'leads', recordId: lead.id, reason: null });
            return { id: lead.id, followUpRows };
        },
    });
    if (result.outcome === 'created' && result.record) return { outcome: 'created', recordModule: 'leads', recordId: result.record.id, reason: null };

    if (result.outcome === 'linked' && result.record && linkable(result.record.module)) {
        const target = { module: result.record.module, id: result.record.id };
        const linked: ChannelOutcome = { outcome: 'linked', recordModule: target.module, recordId: target.id, reason: null };
        const row = await runInTransaction(async (tx) => {
            const assignee = (await ownerOf(tx, target.module, target.id)) ?? args.channelOwner;
            if (!assignee) return null;
            const note = await insertSystemActivity(
                tx,
                {
                    followupType: NOTE_TYPE,
                    subject: args.note.subject.slice(0, 200),
                    assignedTo: assignee,
                    relatedModule: target.module,
                    relatedId: target.id,
                    remarks: args.note.remarks,
                },
                SYSTEM_USER,
                ctx.now,
                { activityConfig: ctx.followUp.activityConfig, notify: true },
            );
            await args.record(tx, linked);
            return note;
        });
        if (row) {
            await cacheService.invalidateEntityCaches('activities');
            await runActivityPostCommit([row], SYSTEM_USER);
            return linked;
        }
    }

    // A block with nothing to link to (or a match that can't carry a note): left for an admin, named in the channel's log.
    return { outcome: 'skipped', recordModule: result.record?.module ?? null, recordId: result.record?.id ?? null, reason: `Not added: ${matchText(result)}.` };
}

/** Active Product Category options (for a channel's category rules or its form's choices). */
export async function activeProductCategories(): Promise<string[]> {
    const options = await prisma.dropdownOption.findMany({
        where: { isActive: true, category: { key: 'shared_product_category', deletedAt: null } },
        orderBy: { sortOrder: 'asc' },
        select: { value: true },
    });
    return options.map((o) => o.value);
}

/** "<code> <name>" of the records channel enquiries went to (leads, contacts, organizations still live), by `module:id`. */
export async function channelRecordLabels(rows: readonly { recordModule: string | null; recordId: string | null }[]): Promise<Map<string, string>> {
    const ids = (module: string) => [...new Set(rows.filter((r) => r.recordModule === module && r.recordId).map((r) => r.recordId as string))];
    const [leads, contacts, organizations] = await Promise.all([
        ids('leads').length ? prisma.lead.findMany({ where: { id: { in: ids('leads') }, isDeleted: false }, select: { id: true, leadCode: true, name: true } }) : [],
        ids('contacts').length ? prisma.contact.findMany({ where: { id: { in: ids('contacts') }, isDeleted: false }, select: { id: true, contactCode: true, name: true } }) : [],
        ids('organizations').length
            ? prisma.organization.findMany({ where: { id: { in: ids('organizations') }, isDeleted: false }, select: { id: true, accountCode: true, organizationName: true } })
            : [],
    ]);
    return new Map<string, string>([
        ...leads.map((r) => [`leads:${r.id}`, `${r.leadCode} ${r.name}`] as const),
        ...contacts.map((r) => [`contacts:${r.id}`, `${r.contactCode} ${r.name}`] as const),
        ...organizations.map((r) => [`organizations:${r.id}`, `${r.accountCode} ${r.organizationName}`] as const),
    ]);
}
