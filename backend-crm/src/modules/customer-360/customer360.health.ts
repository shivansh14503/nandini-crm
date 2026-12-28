import { addDays, daysBetween } from '../../utils/zonedTime.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PermissionModule } from '../roles/permissions.js';
import { canAccessRecord } from '../shared/accessControl.js';
import type { CustomerFacts, Owned } from './customer360.facts.js';
import type { HealthLevel, HealthReason360, HealthReasonKind } from './customer360.types.js';

/**
 * How a customer is doing: At risk, Watch or Good, always with the reasons, by fixed rules (CRM-718). One serious reason makes a
 * customer At risk, any other one Watch. A customer of less than a month is New: nothing can be said of them yet. Pure.
 */

/** Nobody has talked with them for this many days: worth a call, and a serious reason. */
export const QUIET_DAYS = 30;
const SILENT_DAYS = 60;
/** A contract that ends within this many days, and isn't quoted, is a serious reason. From 30 days before the end it is one to watch. */
const ENDS_NOW_DAYS = 7;
/** One late ticket is a reason, this many are a serious one. */
const MANY_LATE = 2;
/** A quotation without an answer for this many days. */
const UNANSWERED_DAYS = 14;
const NEW_DAYS = 30;
/** Who has no contract is a customer for this long after their last deal. */
const CUSTOMER_DAYS = 365;

/** A reason as found: `of` is the record it names, for whether the viewer may see its name. */
export interface FoundReason {
    kind: HealthReasonKind;
    serious: boolean;
    /** Days, or how many tickets; null for a talk that never was. */
    count: number | null;
    name: string | null;
    of: (Owned & { module: PermissionModule }) | null;
}

export interface Health {
    level: HealthLevel;
    reasons: FoundReason[];
}

const ORDER: readonly HealthReasonKind[] = ['ended', 'ending', 'tickets', 'quiet', 'main', 'quote'];

function reasonsOf({ contracts, tickets, talk, main, quotedSince, added }: CustomerFacts, today: string): FoundReason[] {
    const reasons: FoundReason[] = [];
    const say = (kind: HealthReasonKind, count: number | null, serious: boolean, named: Partial<Pick<FoundReason, 'name' | 'of'>> = {}) => reasons.push({ kind, count, serious, name: null, of: null, ...named });
    for (const { title, state, daysLeft, warn, assignedTo, createdBy } of contracts) {
        if (!warn || daysLeft === null) continue;
        const named = { name: title, of: { module: 'contracts' as const, assignedTo, createdBy } };
        if (state === 'ended') say('ended', -daysLeft, true, named);
        else say('ending', daysLeft, daysLeft <= ENDS_NOW_DAYS, named);
    }
    if (tickets.late > 0) say('tickets', tickets.late, tickets.late >= MANY_LATE);
    // What was before they were in the CRM isn't known, so a talk that isn't there is never a serious reason.
    const quiet = daysBetween(talk ?? added, today);
    if (quiet >= QUIET_DAYS) say('quiet', talk === null ? null : quiet, talk !== null && quiet >= SILENT_DAYS);
    else if (main?.talk && daysBetween(main.talk, today) >= QUIET_DAYS) say('main', daysBetween(main.talk, today), false, { name: main.name, of: { module: 'contacts', assignedTo: main.assignedTo, createdBy: main.createdBy } });
    if (quotedSince && daysBetween(quotedSince, today) >= UNANSWERED_DAYS) say('quote', daysBetween(quotedSince, today), false);
    return reasons.sort((a, b) => Number(b.serious) - Number(a.serious) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** Null for an organization that isn't a customer now: it never bought, not for a year and without a contract, or it is Inactive. */
export function healthOf(facts: CustomerFacts, today: string): Health | null {
    const { active, since, contracts, lastWon } = facts;
    if (!active || since === null || (contracts.length === 0 && (lastWon === null || lastWon < addDays(today, -CUSTOMER_DAYS)))) return null;
    if (since > addDays(today, -NEW_DAYS)) return { level: 'new', reasons: [] };
    const reasons = reasonsOf(facts, today);
    return { level: reasons.some(({ serious }) => serious) ? 'risk' : reasons.length ? 'watch' : 'good', reasons };
}

const days = (count: number) => (count === 1 ? '1 day' : `${count} days`);

/** The reason in words, the same on the page and in an exported file. `name` is null for who may not open the record. */
export function reasonText({ kind, count, name }: Pick<FoundReason, 'kind' | 'count' | 'name'>): string {
    const many = count ?? 0;
    switch (kind) {
        case 'ended':
            return `${name ?? 'A contract'} ended ${days(many)} ago`;
        case 'ending':
            return `${name ?? 'A contract'} ends ${many === 0 ? 'today' : `in ${days(many)}`}, not quoted`;
        case 'tickets':
            return many === 1 ? '1 ticket late' : `${many} tickets late`;
        case 'quiet':
            return count === null ? 'No talk logged yet' : `No talk for ${days(many)}`;
        case 'main':
            return `${name ?? 'Main contact'}: no talk for ${days(many)}`;
        case 'quote':
            return `Quote unanswered for ${days(many)}`;
    }
}

/** A reason as `viewer` gets it: a contract or a person is only named to who may open them. */
export const reasonDto = ({ kind, serious, count, name, of }: FoundReason, viewer: AuthUser): HealthReason360 => ({
    kind,
    serious,
    text: reasonText({ kind, count, name: of && canAccessRecord(viewer, of, of.module) ? name : null }),
});
