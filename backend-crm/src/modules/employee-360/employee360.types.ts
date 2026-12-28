/**
 * What the pages of Employee 360 show (epic CRM-744). The server sends what is to do, what was done and whose it is; the pages
 * write the words. A part is null when the viewer's role doesn't open its records, or when the person does no such work.
 *
 * `backend-crm/src/modules/employee-360/employee360.types.ts` and `frontend-crm/src/types/employee360.types.ts` are the same
 * text (validators/contractSync.test.ts compares them): change both together. Nothing is imported here.
 *
 * Money is in rupees, days are `YYYY-MM-DD` in the business time zone, moments are ISO instants, minutes are business minutes.
 */

export interface EmployeeRef {
    username: string;
    name: string;
    /** `/api/user-photos/<id>`; null without one. */
    photoUrl: string | null;
}

export interface DaysAway {
    from: string;
    to: string;
}

/** Heavy or Light is a third more or less open work than the others of the team have on average. */
export type LoadLevel = 'heavy' | 'normal' | 'light';

export interface Load {
    /** Null with nobody to compare with, or for somebody who does no such work. */
    level: LoadLevel | null;
    /** Things open now. */
    open: number;
    /** What the others of the team have on average. */
    others: number | null;
    /** Who the others are: those of the department, or of the role for somebody without a department. */
    team: { by: 'department' | 'role'; name: string };
}

/** Why somebody may need help. `alone`: customers nobody else of ours talks with; `away`: due on their days away. */
export type LoadReasonKind = 'late' | 'risk' | 'onTime' | 'alone' | 'away';
export interface LoadReason {
    kind: LoadReasonKind;
    /** How many; `onTime`: the share in %. */
    count: number;
}

// ── Open work ────────────────────────────────────────────────────────────────

export type WorkModule = 'leads' | 'opportunities' | 'quotations' | 'contracts' | 'tickets' | 'activities' | 'development-projects';
/** `renewal`: quote a contract that ends; `quote`: a quotation that wasn't sent; `testing`: a version of a project to test. */
export type WorkKind = 'activity' | 'followup' | 'ticket' | 'renewal' | 'quote' | 'project' | 'testing';

export interface WorkCounts {
    all: number;
    late: number;
    today: number;
    /** Due from today to Sunday, today's included. */
    week: number;
}

export interface WorkRow {
    module: WorkModule;
    id: string;
    kind: WorkKind;
    /** Whether the viewer may open the record: without that it has no words of its own. */
    open: boolean;
    /** What the record is about, in its own words; null when it says nothing. */
    title: string | null;
    organization: { id: string | null; name: string } | null;
    /** With whom there. */
    contact: string | null;
    /** `quote`: its Grand Total. */
    amount: number | null;
    /** The icon of its Followup Type (`call`, `visit` …); null for what has none. */
    type: string | null;
    /** The business day it is due, and the moment when it has one. Null = no date. */
    day: string | null;
    at: string | null;
    late: boolean;
    /** What the button does. `quote`: make the renewal quotation; `call`: dial `phone`; null: nothing, it isn't the viewer's and isn't late. */
    action: 'remind' | 'quote' | 'call' | 'open' | null;
    phone: string | null;
    /** `renewal`: the open deal the quotation is made from; null when there is none yet. */
    opportunityId: string | null;
    /** When they were reminded of it, as long as they aren't reminded again. */
    remindedAt: string | null;
}

// ── Customers ────────────────────────────────────────────────────────────────

export type CustomerLevel = 'risk' | 'watch' | 'good' | 'new';

export interface CustomerRow {
    id: string;
    name: string;
    /** How they are doing; null for an organization that isn't a customer now. */
    level: CustomerLevel | null;
    reasons: { kind: 'ended' | 'ending' | 'tickets' | 'quiet' | 'main' | 'quote'; serious: boolean; text: string }[];
    /** What their contracts are worth in a year; null without one, or when the role doesn't open the money. */
    yearly: number | null;
    /** The business day of the last talk, whoever had it. */
    talk: string | null;
    /** Talks this person had with them in 90 days. */
    talks: number;
    tickets: { open: number; late: number } | null;
    /** Who else of ours talked with them last, within a year; null = nobody. */
    alsoKnows: string | null;
}

export interface Customers {
    /** `owner`: the customers they own, who needs us most first. `talks`: they own none; who talks to them most. */
    by: 'owner' | 'talks';
    counts: Record<CustomerLevel, number> | null;
    rows: CustomerRow[];
}

// ── What was done ────────────────────────────────────────────────────────────

export interface Goal {
    key: 'won' | 'leads' | 'activities';
    label: string;
    /** `goal` and `actual` are rupee amounts. */
    money: boolean;
    goal: number;
    actual: number;
}

export interface Deals {
    count: number;
    amount: number;
    /** The stages that have any, in the admin's order. */
    stages: { key: string; label: string; count: number; amount: number }[];
    /** Those nothing has happened on for two weeks or longer, the longest first. */
    quiet: { id: string; open: boolean; title: string | null; organization: string | null; amount: number; days: number }[];
}

export interface Product {
    key: string;
    label: string;
    won: number;
    /** Won and lost. */
    closed: number;
    /** What the others of the team won of theirs, in %; null when they closed none. */
    others: number | null;
}

export interface Topic {
    key: string;
    label: string;
    solved: number;
    minutes: number;
    others: number | null;
}

export interface Solved {
    now: number;
    /** By the same day of last month. */
    before: number;
    months: { month: string; solved: number; late: number }[];
    /** The usual wait for a first reply this month; null with none. */
    reply: { minutes: number | null; others: number | null };
    /** Over 90 days; the ones with the most tickets first. */
    topics: Topic[];
}

export type DoneKind = 'calls' | 'meetings' | 'visits' | 'tasks';

export interface Employee360Dto {
    asOf: string;
    day: string;
    /** It is the viewer's own page. */
    self: boolean;
    person: EmployeeRef & {
        role: string;
        jobTitle: string | null;
        department: string | null;
        phone: string | null;
        email: string | null;
        /** `open`: the viewer may open their page too. */
        reportsTo: (EmployeeRef & { open: boolean }) | null;
        /** The day their account was made. */
        since: string;
        /** The admin's On leave switch: away without a day they are back. */
        onLeave: boolean;
        /** Days out of office that aren't over. */
        away: DaysAway | null;
    };
    load: Load;
    reasons: LoadReason[];
    work: { counts: WorkCounts; rows: WorkRow[] };
    customers: Customers | null;
    /** The running month: `day` of its `days` have begun. */
    month: { key: string; day: number; days: number };
    goals: Goal[];
    /** Won, by month, the oldest first; the last is the running one. */
    won: { now: number; goal: number | null; months: { month: string; amount: number }[] } | null;
    deals: Deals | null;
    /** Closed deals of a year by Product Category, the ones with the most first. */
    products: Product[] | null;
    solved: Solved | null;
    /** How much was done by its day, in %: this month up to yesterday, and last month. */
    onTime: { now: number | null; before: number | null };
    /** Visits of this month, made and due; null when none is. */
    visits: { made: number; due: number } | null;
    /** Done this month, and by the same day of last month. */
    done: Record<DoneKind, { now: number; before: number }>;
    /** Until which day of last month `before` counts. */
    beforeTo: string;
    /** From Pulse, for who may see their activity there; never on somebody's own page. */
    activity: {
        /** Active seconds on a working day, over the days of the chart that are over, and over the weeks before. */
        average: number | null;
        usual: number | null;
        /** The last working days, today last. */
        days: { day: string; activeSeconds: number }[];
    } | null;
    can: { setGoals: boolean };
}

// ── While they are away ──────────────────────────────────────────────────────

/** What can be handed over: what has a day it is due. */
export type HandedModule = Exclude<WorkModule, 'quotations'>;

/** `shared`: it has another owner besides; `testing`: only who made the project can test it; `rights`: the viewer may not change the record. */
export type StaysReason = 'shared' | 'testing' | 'rights';

/** Why somebody is suggested. `free`: at the time it is; `same`: they take another thing of this customer; `room`: a light load; `least`: the least open of the team. */
export type SuggestedReason = 'talked' | 'solved' | 'fastest' | 'won' | 'same' | 'free' | 'room' | 'least';

export interface Suggested {
    username: string;
    why: SuggestedReason;
    /** `solved`, `won`: how many of this kind; `won`: and of which product. */
    count: number | null;
    label: string | null;
}

export type AwayItem = Pick<WorkRow, 'id' | 'kind' | 'open' | 'title' | 'organization' | 'contact' | 'type' | 'day' | 'at' | 'late'> & { module: HandedModule };

export interface DueWhileAway extends AwayItem {
    /** Why it can't be handed over; null when it can. */
    stays: StaysReason | null;
    /** Null when it stays, or when nobody of the team suits. */
    suggested: Suggested | null;
}

/** Something another person does meanwhile. */
export interface HandedOver extends AwayItem {
    /** Of the hand-over. */
    handOver: number;
    deputy: EmployeeRef;
    /** It is done or closed: it stays with who did it. */
    done: boolean;
    /** The day it goes back to its owner. */
    back: string;
}

/** Somebody the viewer may assign records to. */
export interface Deputy extends EmployeeRef {
    /** Of the same team. */
    team: boolean;
    /** Whose records they can edit. */
    modules: HandedModule[];
    /** Things open now. */
    open: number;
    onLeave: boolean;
    away: DaysAway | null;
}

export interface WhileAwayDto {
    day: string;
    /** The days this is about: their days out of office, or the days asked for. */
    days: DaysAway;
    /** They are their days out of office: when those change, so does the day things go back. */
    ownDays: boolean;
    /** The first working day after them. */
    back: string;
    /** On leave without an end: things go back once that ends. */
    onLeave: boolean;
    due: DueWhileAway[];
    handed: HandedOver[];
    deputies: Deputy[];
}

export interface HandOverResult {
    results: {
        module: HandedModule;
        id: string;
        handed: boolean;
        /** Why it wasn't handed over, or what didn't go with it. */
        note: string | null;
    }[];
}

export interface UndoResult {
    /** Things that are with their owner again. */
    returned: number;
    /** Why the others aren't; empty when all are. */
    notes: string[];
}

// ── All employees ────────────────────────────────────────────────────────────

/** Somebody in the list of employees. */
export interface EmployeeRow {
    /** `job`: their job title, or their role. */
    person: EmployeeRef & { job: string };
    load: Load;
    late: number;
    reasons: LoadReason[];
    /** They need help: a heavy load, several things late, or too little done on time. */
    help: boolean;
    /** They can take more on: a light load, nothing late, and at work. */
    room: boolean;
    /** Their customers, and how many of them need attention; null for who owns none, or when the viewer's role opens none. */
    customers: { need: number; total: number } | null;
    /** How far their goals of the month are, in %, each counted up to all of it; null without goals. */
    goals: number | null;
    onTime: number | null;
    onLeave: boolean;
    /** Days away that begin within the month ahead, or have begun; `due`: what falls due on them and nobody has yet; `handed`: what others do meanwhile. */
    away: (DaysAway & { due: number; handed: number }) | null;
    /** The product they win most of, or the topic they solve most of, when they do it no worse than the others. */
    goodAt: string | null;
}

export interface EmployeesDto {
    asOf: string;
    day: string;
    /** Who needs help first, then by how much they have to do. */
    rows: EmployeeRow[];
    /** The managers among them, to show one team. */
    teams: { username: string; name: string; people: number }[];
    month: Employee360Dto['month'];
    totals: {
        /** Not at work today. */
        away: number;
        open: number;
        late: number;
        /** Null when the viewer's role doesn't show their deals. */
        won: { now: number; goal: number | null } | null;
        onTime: Employee360Dto['onTime'];
        customers: EmployeeRow['customers'];
    };
    /** What is late, by kind, the most first. */
    lateKinds: { kind: WorkKind; count: number }[];
    can: { setGoals: boolean; export: boolean };
}
