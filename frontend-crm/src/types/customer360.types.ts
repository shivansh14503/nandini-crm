/**
 * What the 360 tab of an organization shows (Customer 360, epic CRM-716). The server sends what happened, whose it is and when;
 * the page writes the words. A part is null when the viewer's role doesn't open its records.
 *
 * `backend-crm/src/modules/customer-360/customer360.types.ts` and `frontend-crm/src/types/customer360.types.ts` are the same
 * text (validators/contractSync.test.ts compares them): change both together. Nothing is imported here.
 *
 * Money is in rupees, days are `YYYY-MM-DD` in the business time zone, moments are ISO instants.
 */

/** The modules a 360 names records of: permission keys, which the page's links and colours go by too. */
export type Module360 = 'organizations' | 'contacts' | 'opportunities' | 'quotations' | 'contracts' | 'tickets' | 'activities' | 'development-projects' | 'leads';

/** Somebody of ours. */
export interface Person360 {
    username: string;
    name: string;
    /** `/api/user-photos/<id>`; null without one. */
    photoUrl: string | null;
    /** Marked as on leave. */
    away: boolean;
}

export interface Record360 {
    module: Module360;
    id: string;
}

/** The last time somebody of ours talked with the customer, or with one person there. */
export interface Talk360 extends Record360 {
    at: string;
    /** The business day of it. */
    day: string;
    /** Whom of ours; null when nobody is named on it. */
    person: Person360 | null;
}

export interface Numbers360 {
    business: {
        /** Grand Totals of the deals won, ever and since the company's year began. */
        total: number;
        thisYear: number;
        /** How many were won. */
        orders: number;
    } | null;
    contracts: {
        running: number;
        /** What the running ones are worth in a year; null when the role doesn't open the money. */
        yearly: number | null;
        /** Visits of the running ones, used and agreed; null when none has any. */
        visits: Visits360 | null;
    } | null;
    /** Deals not closed yet. */
    deals: { count: number; amount: number } | null;
    tickets: { open: number; late: number } | null;
    talk: Talk360 | null;
}

export interface Visits360 {
    used: number;
    agreed: number;
}

/** What we have to do. `renewal`: quote a contract that ends; `visits`: agreed visits left; `quote`: a quotation that wasn't sent. */
export type OursKind = 'renewal' | 'ticket' | 'activity' | 'followup' | 'project' | 'testing' | 'visits' | 'quote';

export interface Ours360 extends Record360 {
    kind: OursKind;
    /** What the record is about, in its own words; null when it says nothing. */
    title: string | null;
    /** `visits`: how many are left. */
    count: number | null;
    /** `quote`: its Grand Total. */
    amount: number | null;
    /** The icon of its Followup Type (`call`, `visit` …); null for what has none. */
    type: string | null;
    /** `activity`, `followup`: with whom there. */
    contact: string | null;
    owner: Person360 | null;
    /** The business day it is due, and the moment when it has one. Null = no date. */
    day: string | null;
    at: string | null;
    late: boolean;
    /** What the button does. `quote`: make the renewal quotation; `open`: it is the viewer's own. */
    action: 'quote' | 'plan' | 'remind' | 'open';
    /** `renewal`: the open deal the quotation is made from; null when there is none yet. */
    opportunityId: string | null;
    /** When its owner was reminded of it, as long as they aren't reminded again. */
    remindedAt: string | null;
}

/** What the customer has to do. `quote`: answer a quotation; `answers`: answer questions on a project; `ticket`: a ticket that waits for them. */
export type TheirsKind = 'quote' | 'answers' | 'ticket';

export interface Theirs360 extends Record360 {
    kind: TheirsKind;
    title: string | null;
    /** `answers`: how many questions. */
    count: number | null;
    /** `quote`: its Grand Total. */
    amount: number | null;
    /** Who there it is with. */
    contact: { id: string | null; name: string } | null;
    /** The business day they have it since. */
    since: string;
    /** The record an email about it is sent from; null when the viewer may not write one. */
    email: Record360 | null;
}

export interface Contract360 {
    id: string;
    title: string;
    serial: string | null;
    /** What it is worth in a year; null without a value, or when the role doesn't open the money. */
    yearly: number | null;
    from: string | null;
    to: string | null;
    state: 'upcoming' | 'running' | 'ended';
    /** Days until it ends, below 0 once it has; null without an End Date. */
    daysLeft: number | null;
    /** How much of its time is over, 0 to 1; null when a date is missing. */
    through: number | null;
    /** It ends soon, or has ended, and nobody has quoted the next one. */
    warn: boolean;
    /** Whether the next one was quoted. */
    quoted: boolean;
    visits: Visits360 | null;
}

export interface Serial360 {
    serialNo: string;
    product: string | null;
    /** The contracts on it, each until when. */
    contracts: { id: string; title: string; to: string | null; warn: boolean }[];
    /** Development projects on it; null when the role doesn't open them. */
    customizations: number | null;
}

export interface Contact360 {
    id: string;
    name: string;
    designation: string | null;
    main: boolean;
    left: boolean;
    /** Null for one who asked not to be called. */
    phone: string | null;
    /** Whether the viewer may write to them from the CRM. */
    canEmail: boolean;
    talk: Talk360 | null;
}

export interface Customer360Dto {
    asOf: string;
    day: string;
    /** A customer since: the first deal won, or the first day of the first contract. Null while they have neither. */
    since: string | null;
    /** Whose customer it is; null when nobody's. */
    owner: Person360 | null;
    /** The role opens only some records of a module, so the numbers are of those. */
    partial: boolean;
    numbers: Numbers360;
    pending: { ours: Ours360[]; theirs: Theirs360[] };
    contracts: Contract360[] | null;
    serials: Serial360[] | null;
    people: Contact360[] | null;
    /** What the viewer may add from the page. */
    can: { addContact: boolean; addDeal: boolean; plan: boolean };
}

/** What the timeline is narrowed by. */
export const TIMELINE_KINDS = ['talk', 'email', 'ticket', 'deal', 'project'] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export type TimelineEvent =
    | 'activity'
    | 'email'
    | 'ticket_opened'
    | 'ticket_late'
    | 'ticket_closed'
    | 'deal_opened'
    | 'deal_won'
    | 'quoted'
    | 'contract'
    | 'project_opened'
    | 'project_version'
    | 'project_deployed'
    | 'project_closed'
    | 'added';

export interface TimelineItem360 extends Record360 {
    key: string;
    event: TimelineEvent;
    at: string;
    /** The business day of it. */
    day: string;
    /** It has a day but no time. */
    allDay: boolean;
    title: string | null;
    /** `activity`: the icon of its Followup Type. */
    type: string | null;
    /** `activity`: nobody there was reached. */
    missed: boolean;
    /** Whom of ours; null when nobody, or the CRM itself. */
    person: Person360 | null;
    /** Whom of theirs, by name or address. */
    contact: string | null;
    /** What was said or written. */
    text: string | null;
    amount: number | null;
    /** `email`: whether it came in. */
    inbound: boolean;
    /** `project_version`: its number. */
    version: number | null;
    /** `contract`: the days it runs. */
    from: string | null;
    to: string | null;
}

export interface Timeline360Dto {
    asOf: string;
    day: string;
    items: TimelineItem360[];
    /** How many there are of what was asked for, and of each kind. */
    total: number;
    counts: Record<TimelineKind | 'all', number>;
}
