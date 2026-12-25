import { z } from 'zod';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import { parseTimeOfDay } from '../../validators/notInPast.js';
import { CLOSED_LOST_STAGE, CLOSED_SALES_STAGES } from './opportunity.validator.js';

/**
 * An opportunity's Customer Response follows its Sales Stage (docs/api-plan.md, Opportunities):
 *  - each response option lists the stages it may be picked at (`opportunityStages` in its meta; none = every open stage
 *    and Closed Lost);
 *  - a response with `noFollowUp` (Do Not Contact) is kept but clears the next follow-up;
 *  - Closed Won / Closed Lost take no follow-up and need no response: Closed Won clears it, Closed Lost keeps the one the
 *    deal was lost on (the "Lost reasons" report counts by it), or the one sent with the save, which must fit Closed Lost
 *    like any other stage (CRM-708);
 *  - any other recorded response needs a next follow-up (date and time) later than now;
 *  - an edit without a response changes details only (CRM-608, as leads): the next follow-up can't change, no history.
 * Admins set both keys in Form Builder › Opportunities › Response Rules. Pure functions; `loadResponseRules` reads them.
 */

export const OPPORTUNITY_STAGES_META_KEY = 'opportunityStages';
export const NO_FOLLOW_UP_META_KEY = 'noFollowUp';
/** Stages that end the deal: no follow-up, no response asked for. */
export const CLOSED_STAGES: ReadonlySet<string> = new Set(CLOSED_SALES_STAGES);

/**
 * Whether the deal is closed (Closed Won / Closed Lost, ignoring case and spaces): besides taking no follow-up, a closed
 * opportunity takes no new quotation and no sub-opportunity (CRM-585). Same as the frontend's `isClosedStage`.
 */
export const isClosedStage = (stage: string | null | undefined): boolean => {
    const value = (stage ?? '').trim().toLowerCase();
    return [...CLOSED_STAGES].some((closed) => closed.toLowerCase() === value);
};

/** Meta validation (Form Builder saves): a list of Sales Stage values, and an on / off switch. */
export const opportunityStagesSchema = z.array(z.string().trim().min(1).max(200)).max(100);

/** Stages a response may be picked at; null = every open stage and Closed Lost (the key is absent or malformed). */
export function allowedStagesFromMeta(meta: unknown): string[] | null {
    if (!meta || typeof meta !== 'object') return null;
    const parsed = opportunityStagesSchema.safeParse((meta as Record<string, unknown>)[OPPORTUNITY_STAGES_META_KEY]);
    return parsed.success ? parsed.data : null;
}

export const noFollowUpFromMeta = (meta: unknown): boolean =>
    Boolean(meta && typeof meta === 'object' && (meta as Record<string, unknown>)[NO_FOLLOW_UP_META_KEY] === true);

export interface ResponseRule {
    /** null = every open stage and Closed Lost. */
    stages: string[] | null;
    noFollowUp: boolean;
}

export interface ResponseRules {
    /** Active options of the list the opportunities Customer Response field is linked to, by value (lower case). */
    responses: ReadonlyMap<string, ResponseRule & { value: string }>;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Whether the response may be picked at the stage. Closed Won takes none; Closed Lost takes the ones ticked for it. */
export function isResponseAllowed(rule: ResponseRule, stage: string): boolean {
    if (CLOSED_STAGES.has(stage) && stage !== CLOSED_LOST_STAGE) return false;
    return rule.stages === null || rule.stages.some((s) => same(s, stage));
}

type Db = TransactionClient | typeof prisma;

const parseMeta = (json: string | null): unknown => {
    if (!json) return null;
    try {
        return JSON.parse(json);
    } catch {
        return null;
    }
};

/** Reads the rules from the list the opportunities Customer Response field is linked to. */
export async function loadResponseRules(db: Db): Promise<ResponseRules> {
    const field = await db.formFieldDefinition.findUnique({
        where: { module_fieldKey: { module: 'opportunities', fieldKey: 'customerResponse' } },
        select: { dropdownCategoryId: true },
    });
    const options = field?.dropdownCategoryId
        ? await db.dropdownOption.findMany({ where: { categoryId: field.dropdownCategoryId, isActive: true }, select: { value: true, metaJson: true } })
        : [];
    const responses = new Map<string, ResponseRule & { value: string }>();
    for (const option of options) {
        const meta = parseMeta(option.metaJson);
        responses.set(option.value.toLowerCase(), { value: option.value, stages: allowedStagesFromMeta(meta), noFollowUp: noFollowUpFromMeta(meta) });
    }
    return { responses };
}

export interface FollowUpState {
    salesStage: string;
    customerResponse?: string | null;
    nextFollowupDate?: string | null;
    nextFollowupTime?: string | null;
}

export interface FollowUpPlan {
    customerResponse: string;
    nextFollowupDate: string | null;
    nextFollowupTime: string;
    /** No follow-up is kept by this save (closed stage, or a "no follow-up" response): skip its required check. */
    followUpCleared: boolean;
}

const fieldError = (path: string, message: string) => HttpError.badRequest(message, [{ path: [path], message }]);

/**
 * What a save stores for the response and the next follow-up, or a 400 on the offending field. `values`: the record as it
 * will be, so with the stored response when none is sent.
 * `responseRecorded`: the save sends a non-empty Customer Response (a follow-up is being recorded); otherwise the
 * stored response stays as it is (an edit of other details, or a stage change from elsewhere).
 * `now` is the business-timezone wall clock, `YYYY-MM-DDTHH:mm`.
 */
export function planOpportunityFollowUp(values: FollowUpState, responseRecorded: boolean, rules: ResponseRules, now: string): FollowUpPlan {
    const stage = values.salesStage.trim();
    const date = (values.nextFollowupDate ?? '').trim().slice(0, 10);
    const time = (values.nextFollowupTime ?? '').trim();
    const response = (values.customerResponse ?? '').trim();

    const closed = CLOSED_STAGES.has(stage);
    const cleared = { nextFollowupDate: null, nextFollowupTime: '', followUpCleared: true };
    if (closed && stage !== CLOSED_LOST_STAGE) return { customerResponse: '', ...cleared };
    if (!responseRecorded || !response) return { customerResponse: response, ...(closed ? cleared : { nextFollowupDate: date || null, nextFollowupTime: time, followUpCleared: false }) };

    const rule = rules.responses.get(response.toLowerCase());
    if (!rule) throw fieldError('customerResponse', `"${response}" is not a Customer Response option.`);
    if (!isResponseAllowed(rule, stage)) throw fieldError('customerResponse', `"${rule.value}" can't be picked at Sales Stage ${stage}. Pick another Customer Response.`);
    if (closed || rule.noFollowUp) return { customerResponse: rule.value, ...cleared };

    if (!date) throw fieldError('nextFollowupDate', 'Select the next follow-up date.');
    const minutes = parseTimeOfDay(time);
    if (!time || minutes === null) throw fieldError('nextFollowupTime', 'Select the next follow-up time.');
    const slot = `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    if (slot <= now) throw fieldError('nextFollowupTime', 'The next follow-up must be later than now. Pick a later date or time.');
    return { customerResponse: rule.value, nextFollowupDate: date, nextFollowupTime: time, followUpCleared: false };
}

/** What an undo may put back: no follow-up on a deal whose response takes none by now, and no time without its day. */
export function planUndoneFollowUp(plan: FollowUpPlan, rules: ResponseRules): FollowUpPlan {
    const takesNone = rules.responses.get(plan.customerResponse.toLowerCase())?.noFollowUp;
    return plan.nextFollowupDate && !takesNone ? plan : { ...plan, nextFollowupDate: null, nextFollowupTime: '', followUpCleared: true };
}

/** A next follow-up as stored: `YYYY-MM-DD` and a time of day ('' when none). */
export interface FollowUpSlot {
    date: string;
    time: string;
}

/** Same day and same time of day (`11:00 AM` = `11:00`); two empty slots are the same. */
export const sameFollowUpSlot = (a: FollowUpSlot, b: FollowUpSlot): boolean =>
    a.date.trim().slice(0, 10) === b.date.trim().slice(0, 10) && parseTimeOfDay(a.time) === parseTimeOfDay(b.time);

/**
 * The `followUp` block of an opportunity's FOLLOW_UP history row (same shape as a lead's, without the Rating), read by
 * the record's Follow-up history (frontend `followUpEvents.ts`).
 */
export interface OpportunityFollowUpSummary {
    response: string;
    remarks: string;
    previous: FollowUpSlot;
    next: FollowUpSlot;
    decision: 'keep' | 'new';
    stage: { from: string; to: string };
}

/** Remarks belong to a recorded follow-up (or to closing the deal): typed without a response, the save is refused. */
export const REMARKS_NEED_RESPONSE = 'Pick a Customer Response to record these remarks.';

export interface OpportunityEditFollowUpInput {
    /** The edit sends a non-empty Customer Response (it records a follow-up, unless it closes the deal). */
    responseRecorded: boolean;
    plan: FollowUpPlan;
    remarks: string;
    /** The edit undoes an earlier one: it puts back what was recorded then. */
    undoing?: boolean;
    /** The saved follow-up and Sales Stage, before this edit. */
    previous: FollowUpSlot;
    stage: { from: string; to: string };
}

/**
 * The follow-up rules of an opportunity edit (CRM-608, the lead flow of CRM-605): an edit without a Customer Response
 * changes details only, so it can't move the next follow-up (a closed stage still clears it) and writes no follow-up
 * history; an edit with one returns the history block of its FOLLOW_UP row. Null when nothing is recorded, as by an undo,
 * which may move the follow-up back.
 */
export function opportunityEditFollowUp({ responseRecorded, plan, remarks, undoing = false, previous, stage }: OpportunityEditFollowUpInput): OpportunityFollowUpSummary | null {
    const next: FollowUpSlot = { date: plan.nextFollowupDate ?? '', time: plan.nextFollowupTime };
    if (!responseRecorded || !plan.customerResponse || CLOSED_STAGES.has(stage.to.trim())) {
        if (!undoing && !plan.followUpCleared && !sameFollowUpSlot(previous, next)) {
            throw fieldError('customerResponse', 'Pick a Customer Response to change the next follow-up.');
        }
        return null;
    }
    const kept = !plan.followUpCleared && sameFollowUpSlot(previous, next);
    return { response: plan.customerResponse, remarks, previous, next, decision: kept ? 'keep' : 'new', stage };
}
