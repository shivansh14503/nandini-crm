import type { AuditEntry } from '@/hooks/queries/useAuditLogs';
import { parseTimeOfDay } from '@/utils/pastDates';
import { businessWallClock, fmtDay, fmtShortDay, fmtTime } from '@/utils/formats';
import { isClosedStage } from '@/utils/opportunityResponseRules';

/** One item of a record's follow-up history. */
export interface FollowUpEvent {
    id: string;
    /** `rated`: the Rating changed on its own (the nightly ageing of a lead). */
    kind: 'created' | 'followUp' | 'converted' | 'rated';
    /** ISO timestamp of the change. */
    at: string;
    author: string;
    /** Customer response picked on this follow-up. */
    response?: string;
    remarks?: string;
    /** Follow-up slot before this change (follow-ups only). */
    previous?: string;
    /** Follow-up slot after this change ('' when none). */
    next: string;
    /** The next follow-up stayed the same. */
    retained?: boolean;
    /** Leads: the Rating before and after ('' when none). */
    rating?: { from: string; to: string };
    /** Leads: unanswered calls in a row after this follow-up (shown when > 0). */
    unansweredCalls?: number;
    /** This change closed the record: a lead with that status, an opportunity at that Sales Stage. */
    closedAs?: string;
    /** An earlier change was undone: what holds again. */
    undone?: boolean;
    /** Why the Rating is what it is. */
    reason?: string;
}

/** The `followUp` block of a FOLLOW_UP history row (backend lead.followUp.ts FollowUpSummary; opportunities: OpportunityFollowUpSummary). */
interface FollowUpSummary {
    response?: string;
    remarks?: string;
    previous?: { date?: string; time?: string };
    next?: { date?: string; time?: string };
    decision?: 'keep' | 'new' | 'closed';
    status?: { from?: string; to?: string };
    rating?: { from?: string; to?: string };
    unansweredCalls?: number;
    reason?: string;
}

const FOLLOW_UP_FIELDS = ['nextFollowupDate', 'nextFollowupTime', 'customerResponse', 'remarks'] as const;
type FollowUpField = (typeof FOLLOW_UP_FIELDS)[number];
type FollowUpState = Record<FollowUpField, string>;

const str = (value: unknown) => (value === null || value === undefined ? '' : String(value).trim());

/**
 * A `{ from, to }` change pair. One side may be missing: JSON drops an `undefined` value, so a field that was
 * filled in for the first time arrives as `{ to }` and one that was cleared as `{ from }` (same rule as the
 * backend's audit.format.ts `isDiff`). A missing side reads as '' through `str`.
 */
const isDiff = (value: unknown): value is { from?: unknown; to?: unknown } => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0 && keys.length <= 2 && keys.every((key) => key === 'from' || key === 'to');
};

/** `2026-11-16` + `11:10 AM` → `16 Nov 2026 · 11:10 am` (the company formats once saved); '' when no date. */
export function formatSlot(date: string, time: string): string {
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return '';
    const day = fmtDay(date, { legacy: 'D MMM YYYY' });
    const minutes = parseTimeOfDay(time);
    if (minutes === null) return day;
    return `${day} · ${fmtTime(minutes, { legacy: 'h:mm a' })}`;
}

/** ISO timestamp → `14 Nov, 10:11 am` on the business clock (year added when it isn't the current one); '' when invalid. */
export function formatEventTime(iso: string): string {
    const wall = businessWallClock(iso);
    if (!wall) return '';
    const day = wall.slice(0, 10);
    const sameYear = wall.slice(0, 4) === businessWallClock(new Date())?.slice(0, 4);
    const date = sameYear ? fmtShortDay(day) : fmtDay(day, { legacy: 'D MMM YYYY' });
    return `${date}, ${fmtTime(wall, { legacy: 'h:mm a' })}`;
}

/**
 * Rebuilds the follow-up history from the record's audit rows (newest first in, newest first out): its creation,
 * every update (or undo of one) that touched the follow-up fields or closed an opportunity, and a lead's conversion. Previous slots come from each diff's
 * `from` values, so the history stays right even when older rows are past the audit endpoint's limit.
 */
export function buildFollowUpEvents(entries: AuditEntry[]): FollowUpEvent[] {
    const state: FollowUpState = { nextFollowupDate: '', nextFollowupTime: '', customerResponse: '', remarks: '' };
    const events: FollowUpEvent[] = [];
    /** An opportunity at Closed Won / Closed Lost. */
    let closed = false;

    for (const entry of [...entries].reverse()) {
        const changes = (entry.changes ?? {}) as Record<string, unknown>;
        const stage = entry.action === 'CREATE' ? str(changes.salesStage) : isDiff(changes.salesStage) ? str(changes.salesStage.to) : '';
        if (stage) closed = isClosedStage(stage);
        const base = { id: entry.id, at: entry.createdAt, author: entry.changedBy };

        if (entry.action === 'CREATE') {
            for (const field of FOLLOW_UP_FIELDS) state[field] = str(changes[field]);
            const rating = str(changes.rating);
            events.push({
                ...base,
                kind: 'created',
                response: state.customerResponse || undefined,
                remarks: state.remarks || undefined,
                next: formatSlot(state.nextFollowupDate, state.nextFollowupTime),
                rating: rating ? { from: '', to: rating } : undefined,
                reason: str(changes.ratingReason) || undefined,
            });
            continue;
        }

        if (entry.action === 'CONVERT') {
            const rating = isDiff(changes.rating) ? { from: str(changes.rating.from), to: str(changes.rating.to) } : undefined;
            events.push({ ...base, kind: 'converted', next: formatSlot(state.nextFollowupDate, state.nextFollowupTime), rating });
            state.nextFollowupDate = '';
            state.nextFollowupTime = '';
            continue;
        }

        // A lead or opportunity follow-up: its own summary says it all (it is written even when nothing else changed).
        if (entry.action === 'FOLLOW_UP' && changes.followUp && typeof changes.followUp === 'object') {
            const f = changes.followUp as FollowUpSummary;
            for (const field of FOLLOW_UP_FIELDS) if (isDiff(changes[field])) state[field] = str((changes[field] as { to?: unknown }).to);
            state.nextFollowupDate = str(f.next?.date);
            state.nextFollowupTime = str(f.next?.time);
            const previous = formatSlot(str(f.previous?.date), str(f.previous?.time));
            events.push({
                ...base,
                kind: 'followUp',
                response: str(f.response) || undefined,
                remarks: str(f.remarks) || undefined,
                previous,
                next: formatSlot(state.nextFollowupDate, state.nextFollowupTime),
                retained: f.decision === 'keep',
                rating: f.rating ? { from: str(f.rating.from), to: str(f.rating.to) } : undefined,
                unansweredCalls: typeof f.unansweredCalls === 'number' ? f.unansweredCalls : undefined,
                closedAs: f.decision === 'closed' ? str(f.status?.to) || 'Closed' : undefined,
                reason: str(f.reason) || undefined,
            });
            continue;
        }

        const undone = entry.action === 'REVERT';
        if (entry.action !== 'UPDATE' && entry.action !== 'STATUS_CHANGE' && !undone) continue;
        const touched = FOLLOW_UP_FIELDS.filter((field) => isDiff(changes[field]));
        const closedAs = closed && stage ? stage : undefined;
        if (touched.length === 0 && !closedAs) {
            // The Rating moving on by itself (the nightly ageing).
            if (isDiff(changes.rating)) {
                events.push({
                    ...base,
                    kind: 'rated',
                    next: formatSlot(state.nextFollowupDate, state.nextFollowupTime),
                    rating: { from: str(changes.rating.from), to: str(changes.rating.to) },
                    reason: isDiff(changes.ratingReason) ? str(changes.ratingReason.to) : undefined,
                });
            }
            continue;
        }

        const before = { ...state };
        for (const field of touched) {
            const diff = changes[field] as { from?: unknown; to?: unknown };
            before[field] = str(diff.from);
            state[field] = str(diff.to);
        }
        const previous = formatSlot(before.nextFollowupDate, before.nextFollowupTime);
        const next = formatSlot(state.nextFollowupDate, state.nextFollowupTime);
        events.push({
            ...base,
            kind: 'followUp',
            // The values in effect after this follow-up, picked again or not. A closed deal is no longer followed up: the
            // answer a lost one keeps shows only where it was picked.
            response: closed && !isDiff(changes.customerResponse) ? undefined : state.customerResponse || undefined,
            remarks: state.remarks || undefined,
            previous,
            next,
            retained: previous !== '' && previous === next,
            closedAs,
            undone,
        });
    }

    return events.reverse();
}
