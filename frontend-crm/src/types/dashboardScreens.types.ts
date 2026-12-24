/**
 * What the built-in tabs of the Dashboard page answer: Today, Sales, Support, Team and Renewals, and the records behind
 * any number on them. A dashlet that has people, days or conditions of its own asks for the same answer about those.
 *
 * `backend-crm/src/modules/dashboards/screens/screen.types.ts` and `frontend-crm/src/types/dashboardScreens.types.ts` are
 * the same text (validators/contractSync.test.ts compares them): change both together. Nothing is imported here.
 *
 * Money is in rupees, days are `YYYY-MM-DD` in the business time zone, moments are ISO instants.
 */

// ── Screens ──────────────────────────────────────────────────────────────────

/** The fixed screens, in tab order. */
export const SCREEN_KEYS = ['today', 'sales', 'support', 'team', 'renewals'] as const;
export type ScreenKey = (typeof SCREEN_KEYS)[number];

export interface ScreenDto {
    key: ScreenKey;
    name: string;
    /** It can be narrowed to some people's records. */
    people: boolean;
    /** It covers a period (else it shows how things stand now). */
    period: boolean;
    /** It has a wall version (`&tv=1`). */
    tv: boolean;
}

/** What every screen says about itself. */
export interface ScreenBase {
    /** When it was counted. */
    asOf: string;
    /** The business day it was counted on. */
    day: string;
    /** There is nothing to count yet: no record of its modules that the viewer can see. */
    empty: boolean;
}

// ── Shared pieces ────────────────────────────────────────────────────────────

export interface PersonDto {
    username: string;
    name: string;
    /** `/api/user-photos/<id>`; null without one. */
    photoUrl: string | null;
    /** Marked as on leave. */
    away: boolean;
}

/** A count or an amount, and the same over the days it is compared with (null = nothing to compare it with). */
export interface FigureDto {
    value: number;
    previous: number | null;
}

/** Records, and what they are worth together. */
export interface CountAmountDto {
    count: number;
    amount: number;
}

/** Days, both included. */
export interface DaysDto {
    from: string;
    to: string;
}

export interface BucketDto extends DaysDto {
    /** `running` holds today; `ahead` hasn't begun. */
    state: 'done' | 'running' | 'ahead';
    /** The same stretch of the period before; null when that period has none. */
    before: DaysDto | null;
}

export type BucketUnit = 'day' | 'week' | 'month' | 'year';

export interface PeriodDto extends DaysDto {
    /** The days a figure's `previous` covers: the period before, as far into it as today is into this one. */
    previous: DaysDto | null;
    /** How long a bar of the charts is, and the bars in order. */
    unit: BucketUnit;
    buckets: BucketDto[];
}

/** One value per bucket of the period: null for a bucket that hasn't begun, or that the period before doesn't have. */
export interface SeriesDto {
    values: (number | null)[];
    previous: (number | null)[] | null;
}

/** One row of a breakdown (a lead source, a person, a category…), the largest first. */
export interface RankRowDto extends FigureDto {
    /** What the records panel is narrowed by; '' = not set. */
    key: string;
    label: string;
    /** The person, in a breakdown by people. */
    person: PersonDto | null;
}

/** A goal and where it stands. */
export interface GoalDto {
    target: number;
    /** Reached by the people who hold the goal, in the months they hold it for. */
    actual: number;
    /** What an even pace would have reached by the end of today. */
    expected: number;
    /** Its months are over: nothing can be added any more. */
    over: boolean;
    /** People who hold it. */
    people: number;
}

export type GoalKey = 'won' | 'leads' | 'activities';

// ── A record as a row ────────────────────────────────────────────────────────

/** A field of a record that somebody added to its row. */
export interface RowCellDto {
    /** Its key, as reports name it. */
    key: string;
    label: string;
    /** Its type (`date`, `amount`, `select`…), which says how to write it. */
    type: string;
    /** As in an export file; '' = nothing. */
    text: string;
}

export type RowModule = 'activities' | 'approvals' | 'contracts' | 'leads' | 'opportunities' | 'quotations' | 'tickets';

/** `bad` = already wrong, `warn` = about to be, `plain` = for information. */
export type RowTone = 'bad' | 'warn' | 'plain';

/**
 * How a row stands. The words come from its `at` / `day` and the clock, so "2 h left" keeps being true:
 * `late` past its moment · `due` its moment is ahead · `paused` its clock is stopped · `quiet` untouched since `day` ·
 * `expires` / `lapsed` a quotation's Valid Until ahead / behind · `ends` / `ended` a contract's End Date ahead / behind ·
 * `unbilled` won on `day` (null = not closed yet) and not billed · `waits` for the viewer since `at` · `done` finished.
 */
export type RowState = 'late' | 'due' | 'paused' | 'quiet' | 'expires' | 'lapsed' | 'ends' | 'ended' | 'unbilled' | 'waits' | 'done';

/**
 * What the viewer can do from the row (calling and WhatsApp follow from `contact`): `done` / `move` a planned activity,
 * `followup` record the follow-up on its lead or opportunity (the record's own form), `plan` a new activity on the
 * record, `take` / `assign` a ticket nobody has, `review` an approval.
 */
export type RowAction = 'done' | 'move' | 'followup' | 'plan' | 'take' | 'assign' | 'review';

export interface RecordRowDto {
    /** `module:id`, unique in its list. */
    key: string;
    module: RowModule;
    id: string;
    title: string;
    /** Its number, stage, organization…, already joined; null when there is nothing to add. */
    detail: string | null;
    /** An activity's Followup Type. */
    type: string | null;
    /** Whose it is; null = nobody's. */
    owner: PersonDto | null;
    /** Null when it carries no amount. */
    amount: number | null;
    /** The moment it goes by; null for a whole day (`day`) and for none. */
    at: string | null;
    day: string | null;
    state: RowState | null;
    tone: RowTone;
    /** Who to call: null without a number, or when the contact asked not to be called. */
    contact: { name: string | null; phone: string } | null;
    actions: RowAction[];
    /** The fields added to the list, in order; left out when there are none. */
    cells?: RowCellDto[];
}

/** The first rows of a set, and the whole set's totals. */
export interface RecordListDto extends CountAmountDto {
    rows: RecordRowDto[];
}

// ── Today ────────────────────────────────────────────────────────────────────

/** `today`: planned for the days that are asked for, which are today unless a dashlet asks for others. */
export type QueueGroup = 'late' | 'today' | 'waiting';

/** What the queue holds, and can be narrowed to: `followups` are those of leads and opportunities. */
export const QUEUE_KINDS = ['activities', 'followups', 'tickets', 'approvals', 'renewals'] as const;
export type QueueKind = (typeof QUEUE_KINDS)[number];

export interface QueueRowDto extends RecordRowDto {
    group: QueueGroup;
    /** A contract that `renewals` counts, whatever else brings it up. */
    renewal: boolean;
}

export interface OwnGoalDto extends GoalDto {
    key: GoalKey;
    label: string;
    money: boolean;
}

/**
 * `POST /screens/today`: the viewer's own day, or other days of theirs. On days without today in them nothing is late or
 * waits: the queue is what is planned for them, with the tickets due and the contracts that end on them. A figure of a kind
 * of work that wasn't asked for (`kinds`) is null.
 */
export interface TodayScreenDto extends ScreenBase {
    /** The days `today` and the queue are about. */
    days: DaysDto;
    /** Rows of the `late` group, listed or not. */
    late: number;
    /** What the calendar holds for those days, and how much of it is done. */
    today: { done: number; total: number };
    /** Their open tickets, and those of them in the `late` group; of other days than today the late ones and the ones due on them. Null when their role doesn't list tickets. */
    tickets: { open: number; late: number } | null;
    /** Approvals waiting for them; null while approvals are off, and on days without today. */
    approvals: number | null;
    /** Their contracts ending in the next 30 days, or on the days asked for; null when their role doesn't list contracts. */
    renewals: number | null;
    /**
     * Late first, then what is planned, day by day (what its time passed, the rest by time, what is done), then what waits;
     * `late`, `today` and `waiting` rows follow each other.
     */
    queue: QueueRowDto[];
    /** Rows past the ones listed. */
    more: number;
    /** This month's own goals. */
    goals: OwnGoalDto[];
    /** What is planned on each of the seven days after today; on each of the days when others are asked for, 31 at most. */
    week: { day: string; count: number }[];
}

// ── Sales ────────────────────────────────────────────────────────────────────

/** `won` the value of the deals won, `deals` how many; the rest count new records. */
export type SalesMetricKey = 'won' | 'leads' | 'opportunities' | 'quotations' | 'deals';

export interface SalesMetricDto extends FigureDto {
    key: SalesMetricKey;
    money: boolean;
    series: SeriesDto;
    sources: RankRowDto[];
    people: RankRowDto[];
    /** A deal's value is split over its categories by its line items; a count counts a record once in each of them. */
    categories: RankRowDto[];
}

export interface PipelineStageDto extends CountAmountDto {
    /** The Sales Stage as stored. */
    key: string;
    label: string;
    /** Its deals that nobody has touched for two weeks and that have nothing planned. */
    quiet: CountAmountDto;
}

/** `POST /screens/sales`. A part the viewer's role doesn't list is left out (null, or missing from `metrics`). */
export interface SalesScreenDto extends ScreenBase {
    period: PeriodDto;
    /** Only the picked people's records are counted. */
    narrowed: boolean;
    metrics: SalesMetricDto[];
    /** The people's won goal; null without one, when the period isn't made of whole months, or when only some of the deals are counted. */
    goal: GoalDto | null;
    /** The open deals, stage by stage, whatever the period. */
    pipeline: (CountAmountDto & { stages: PipelineStageDto[] }) | null;
    quiet: RecordListDto | null;
    /** Open quotations whose Valid Until is this week ahead, or lapsed in the last one. */
    expiring: RecordListDto | null;
}

// ── Support ──────────────────────────────────────────────────────────────────

/** How long something took, in business minutes, over the tickets it can be measured for. */
export interface MedianDto {
    /** Null when nothing was measured. */
    value: number | null;
    previous: number | null;
    /** Tickets measured; how many of them had a target for it (an SLA policy may set only one of the two); and how many of those made it. */
    count: number;
    aimed: number;
    inTime: number;
}

export interface TicketLoadDto {
    /** Null = tickets nobody has. */
    person: PersonDto | null;
    open: number;
    late: number;
    soon: number;
}

/** `POST /screens/support`. */
export interface SupportScreenDto extends ScreenBase {
    period: PeriodDto;
    narrowed: boolean;
    open: number;
    late: number;
    soon: number;
    unassigned: number;
    /** An SLA policy measures tickets; without one there are no response times. */
    timed: boolean;
    response: MedianDto;
    resolution: MedianDto;
    /**
     * Open tickets, the least time left first. It holds the first rows of each of open, late, due soon and unassigned, so
     * the list can be filtered to any of them.
     */
    queue: RecordRowDto[];
    load: TicketLoadDto[];
    opened: FigureDto & { series: SeriesDto };
    closed: FigureDto & { series: SeriesDto };
    /** More were opened than closed on each of the last three finished bars. */
    growing: boolean;
    /** The tickets opened in the period, by what they are about, who opened them and how urgent. */
    natures: RankRowDto[];
    organizations: RankRowDto[];
    priorities: RankRowDto[];
}

// ── Team ─────────────────────────────────────────────────────────────────────

/** A figure of one person, and their goal for it (null = none). */
export interface TeamCellDto extends FigureDto {
    target: number | null;
    /** What counts towards the goal: the figure of the months it stands for only. */
    actual: number | null;
    expected: number | null;
}

/** `behind` their pace to a goal · `overdue` five or more late items · `silent` nothing done on the last two working days. */
export type TeamFlag = 'behind' | 'overdue' | 'silent';

export interface TeamRowDto {
    person: PersonDto;
    /** Null where the viewer's role doesn't list the module. */
    won: (TeamCellDto & { deals: number }) | null;
    leads: TeamCellDto | null;
    activities: TeamCellDto | null;
    /** Activities done on each of `workdays`. */
    days: number[] | null;
    overdue: number | null;
    openDeals: number | null;
    tickets: { open: number; late: number } | null;
    flags: TeamFlag[];
}

/** `POST /screens/team`. */
export interface TeamScreenDto extends ScreenBase {
    /** Null = every date (a saved dashboard without a period): nothing to compare with, no goals. */
    period: PeriodDto | null;
    narrowed: boolean;
    /** The last seven working days, today included when it is one, the oldest first. */
    workdays: string[];
    /** The whole team's figures; null where the role doesn't list the module. */
    won: FigureDto | null;
    leads: FigureDto | null;
    activities: FigureDto | null;
    overdue: number | null;
    goals: Partial<Record<GoalKey, GoalDto>>;
    /** The people with any goal, and how many of them are behind on one. */
    withGoal: number;
    behind: number;
    people: TeamRowDto[];
}

// ── Renewals ─────────────────────────────────────────────────────────────────

/** `own`: the days a dashlet asked for, which take the place of the others. */
export type RenewalWindowKey = 'ended' | 'd30' | 'd60' | 'd90' | 'own';

export interface RenewalWindowDto extends DaysDto, CountAmountDto {
    key: RenewalWindowKey;
    /** Contracts without a Contract Value: counted, but not in `amount`. */
    unvalued: number;
}

/** How long ago the deal was won; `open` = billable but not closed yet. */
export type UnbilledAge = 'open' | 'week' | 'month' | 'older';

/** `POST /screens/renewals`. A part the viewer's role doesn't list is null. */
export interface RenewalsScreenDto extends ScreenBase {
    narrowed: boolean;
    contracts: {
        windows: RenewalWindowDto[];
        /** By End Date. It holds the first rows of each window, so the list can be filtered to any of them. */
        rows: RecordRowDto[];
        /** What ends in each month, from this one, for a year. */
        months: (DaysDto & CountAmountDto)[];
    } | null;
    unbilled:
        | (CountAmountDto & {
              ages: (CountAmountDto & { key: UnbilledAge })[];
              /** The largest amounts first; `amount` is what is left to bill. It holds the first rows of each age. */
              rows: RecordRowDto[];
          })
        | null;
    /** Whose they are: the contracts ending within 90 days or ended, and the amounts to bill. Each only for people whose contracts, or deals, the viewer sees in full. */
    people: { person: PersonDto | null; ending: CountAmountDto; unbilled: CountAmountDto }[];
}

/** What each screen answers. */
export interface ScreenDtos {
    today: TodayScreenDto;
    sales: SalesScreenDto;
    support: SupportScreenDto;
    team: TeamScreenDto;
    renewals: RenewalsScreenDto;
}

// ── The records behind a number ──────────────────────────────────────────────

export const RECORD_SETS = [
    'won',
    'leads',
    'opportunities',
    'quotations',
    'open-deals',
    'quiet-deals',
    'expiring-quotes',
    'open-tickets',
    'late-tickets',
    'soon-tickets',
    'pressing-tickets',
    'unassigned-tickets',
    'opened-tickets',
    'closed-tickets',
    'answered-tickets',
    'resolved-tickets',
    'activities-done',
    'overdue-work',
    'ended-contracts',
    'ending-contracts',
    'unbilled-deals',
] as const;
export type RecordSetKey = (typeof RECORD_SETS)[number];

/** What a set can be narrowed by: one row of a breakdown, one stage, one age. */
export const RECORD_FIELDS = ['owner', 'source', 'category', 'stage', 'nature', 'organization', 'priority', 'age'] as const;
export type RecordField = (typeof RECORD_FIELDS)[number];

/** `POST /records` answers a page of the set behind a number: the same records the number counts. */
export interface RecordsDto extends CountAmountDto {
    /** When they were counted. */
    asOf: string;
    /** The records carry amounts (`amount` is their total). */
    money: boolean;
    page: number;
    limit: number;
    rows: RecordRowDto[];
}

// ── Needs attention ──────────────────────────────────────────────────────────

export const ATTENTION_KINDS = ['tickets', 'overdue', 'approvals', 'deals'] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

export interface AttentionGroupDto extends RecordListDto {
    kind: AttentionKind;
    /** The set that lists all of it; null for approvals, which have a page of their own. */
    set: RecordSetKey | null;
}

/** `POST /attention`: what is slipping, the kinds the viewer's role shows, the most pressing kind first. */
export interface AttentionDto extends Omit<ScreenBase, 'empty'> {
    groups: AttentionGroupDto[];
}
