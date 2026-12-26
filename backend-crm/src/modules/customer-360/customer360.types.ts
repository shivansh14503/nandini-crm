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
    /** The main contact, and nobody has talked with them for a month. */
    quiet: boolean;
}

/** `new`: a customer for less than a month, of whom nothing can be said yet. */
export const HEALTH_LEVELS = ['risk', 'watch', 'good', 'new'] as const;
export type HealthLevel = (typeof HEALTH_LEVELS)[number];

/** Why: a contract that ended, one that ends, late tickets, nobody talked with them, nor with their main contact, a quotation without an answer. */
export const HEALTH_REASONS = ['ended', 'ending', 'tickets', 'quiet', 'main', 'quote'] as const;
export type HealthReasonKind = (typeof HEALTH_REASONS)[number];

export interface HealthReason360 {
    kind: HealthReasonKind;
    /** One of these alone makes the customer At risk. */
    serious: boolean;
    /** In words, as an exported file has it too. */
    text: string;
}

/** How the customer is doing. It goes by all of their records, so it is the same for everybody who looks. */
export interface Health360 {
    level: HealthLevel;
    /** The serious ones first. */
    reasons: HealthReason360[];
    /** What it was at the end of last month (`YYYY-MM`), when it was something else. */
    was: { level: HealthLevel; month: string } | null;
}

/** One of the company's years: what was won in it, and the tickets opened. Null for what the role doesn't open. */
export interface Year360 {
    /** Its first day. */
    from: string;
    business: number | null;
    tickets: number | null;
}

export interface Years360 {
    /** At most the last five, from the first with something in it to this one. */
    list: Year360[];
    /** Tickets for every ₹1 lakh won, this year and the one before; null without business this year, or when the role opens only some of the records. */
    perLakh: { now: number; before: number | null } | null;
}

export interface NotBought360 {
    /** Whom the customer is compared with: those with the same Nature of Business; all customers (null) when these are too few. */
    nature: string | null;
    /** How many of them bought anything. */
    customers: number;
    /** What several of them bought and this customer didn't, by Product Category, the most bought first. */
    products: {
        category: string;
        label: string;
        /** How many of them bought it. */
        customers: number;
        /** It is offered already: on an open quotation or deal. `record` is null when the viewer doesn't open it. */
        offered: { as: 'quotation' | 'deal'; record: Record360 | null } | null;
    }[];
}

export interface Customer360Dto {
    asOf: string;
    day: string;
    /** Null for an organization that isn't a customer now. */
    health: Health360 | null;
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
    /** Null when there is nothing to count, and for a new customer. */
    years: Years360 | null;
    /** Null when nothing can be said. */
    notBought: NotBought360 | null;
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

/** What the Customer health list is narrowed by: `attention` = At risk and Watch. */
export const HEALTH_VIEWS = ['attention', ...HEALTH_LEVELS] as const;
export type HealthView = (typeof HEALTH_VIEWS)[number];

export interface CustomerHealthRow {
    id: string;
    name: string;
    level: HealthLevel;
    reasons: HealthReason360[];
    /** What their contracts are worth in a year; null when the role doesn't open the money, or the contracts. */
    yearly: number | null;
    /** The contract that ends first and isn't renewed, or has ended. */
    nextEnd: { day: string; daysLeft: number } | null;
    /** Null when the role doesn't open tickets. */
    tickets: { open: number; late: number } | null;
    /** The business day of the last talk. */
    talk: string | null;
    owner: Person360 | null;
}

export interface CustomerHealthDto {
    asOf: string;
    day: string;
    /** All of the customers, or the chosen owner's. */
    total: number;
    counts: Record<HealthView, number>;
    /** What the contracts of those At risk are worth in a year; null when the role doesn't open the money. */
    atRisk: number | null;
    /** Contracts that end within 30 days and aren't renewed; null when the role doesn't open contracts. */
    ending: { count: number; notQuoted: number } | null;
    /** Customers nobody has talked with for a month. */
    quiet: number;
    /** Contracts that end in this month (`YYYY-MM`) and the next five and aren't renewed: with the next one quoted, and without. */
    months: { month: string; quoted: number; open: number }[] | null;
    /** How many of those that need attention have which reason, the most common first. */
    why: { kind: HealthReasonKind; count: number }[];
    /** How many each owner has that need attention, who has the most first; whichever owner is chosen. */
    owners: { person: Person360 | null; count: number }[];
    /** Everybody who owns a customer, by name. */
    people: Person360[];
    rows: CustomerHealthRow[];
    /** How many there are of what was asked for. */
    found: number;
    can: { export: boolean };
}
