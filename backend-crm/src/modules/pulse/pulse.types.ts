/**
 * What the Pulse screens answer (epic CRM-685): Right now, one person's day, the team, and a person's own day.
 *
 * `backend-crm/src/modules/pulse/pulse.types.ts` and `frontend-crm/src/types/pulseScreens.types.ts` are the same text
 * (validators/contractSync.test.ts compares them): change both together. Nothing is imported here.
 *
 * Days are `YYYY-MM-DD` in the business time zone, moments are ISO instants, durations are seconds.
 */

// ── Shared pieces ────────────────────────────────────────────────────────────

export interface PulsePerson {
    username: string;
    name: string;
    /** `/api/user-photos/<id>`; null without one. */
    photoUrl: string | null;
    role: string;
}

/** Somebody in a list of what was done, who may have left since. */
export interface PulseListedPerson {
    username: string;
    name: string;
    photoUrl: string | null;
    /** False: they no longer sign in. */
    active: boolean;
}

/** A record somebody worked on. `id` and `name` are null when the viewer may not open it, or it is gone. */
export interface PulseRecord {
    module: string;
    id: string | null;
    name: string | null;
}

/** Work with a date: follow-ups, tasks, calls, meetings and tickets. */
export interface PulseDue {
    /** Due today. */
    total: number;
    /** Of those, the ones that are done. */
    done: number;
    /** Open, and past their date. */
    late: number;
}

/** What a daily goal is set for. Meetings count visits too; follow-ups are those made on leads and opportunities. */
export type PulseGoalKey = 'calls' | 'meetings' | 'followUps';

/** What was asked for on a day, or on the days of a period, and what was done on them. */
export interface PulseGoal {
    key: PulseGoalKey;
    target: number;
    done: number;
}

/** Somebody's daily goals. */
export interface PulseGoals {
    /** How much of them is reached, in %: the average, none counting for more than all of it. */
    share: number;
    /** At least one. */
    goals: PulseGoal[];
}

/** Why somebody needs attention: not signed in, idle for long, a lot late, or often not done on time. */
export type PulseFlag = 'missing' | 'idle' | 'late' | 'slipping';

/** A stretch of a day. `busy` = in a call, a meeting or on a visit. */
export interface PulseStretch {
    from: string;
    to: string;
    kind: 'active' | 'idle' | 'busy';
    /** What it was: the subject of the activity. */
    label: string | null;
}

export type PulseBusyKind = 'call' | 'meeting' | 'visit';

/** The hours a day strip shows. */
export interface PulseHours {
    from: string;
    to: string;
}

/** Something a person did in the CRM. */
export interface PulseEvent {
    id: string;
    at: string;
    /** `Updated`, `Status changed`… */
    action: string;
    /** What changed, in a sentence; null when the viewer may not open the record. */
    summary: string | null;
    record: PulseRecord;
}

export interface PulseShare {
    module: string;
    value: number;
}

// ── Right now ────────────────────────────────────────────────────────────────

export type PulseState = 'active' | 'idle' | 'offline' | 'leave';

export interface PulseNowRow {
    person: PulsePerson;
    state: PulseState;
    /** Why they need attention; empty = they don't. */
    flags: PulseFlag[];
    /** What they have open (active and idle). */
    place: { module: string; record: PulseRecord | null } | null;
    /** Active: on this page since. Idle: idle since. Offline: last seen. */
    since: string | null;
    /** The call, meeting or visit they are in now. */
    busy: { kind: PulseBusyKind; title: string | null; until: string } | null;
    /** On leave: the day they are back; null when no day is known. */
    back: string | null;
    day: PulseStretch[];
    activeSeconds: number;
    due: PulseDue;
    /** Today's goals so far; null without any, or away. */
    goals: PulseGoals | null;
    /** The share done on time over the last working days, in %, when that is why they need attention. */
    onTime: number | null;
    /** Somebody reminded them a short while ago. */
    remindedAt: string | null;
}

/** A manager whose people the screen can be narrowed to. */
export interface PulseTeam {
    username: string;
    name: string;
    people: number;
}

export interface PulseNow {
    asOf: string;
    day: string;
    /** False on a weekend or a holiday: nobody is expected. */
    workday: boolean;
    hours: PulseHours;
    /** Those who need attention first. */
    people: PulseNowRow[];
    /** The modules in use, by how many active people have them open. */
    inUse: PulseShare[];
    latest: (PulseEvent & { person: PulsePerson })[];
    teams: PulseTeam[];
}

// ── One person's days ────────────────────────────────────────────────────────

/** `export`, `pdf`, `print` = something they took out of the CRM (`PulseTaken`). */
export type PulseMomentKind = 'change' | 'open' | 'email' | 'signin' | 'export' | 'pdf' | 'print' | PulseBusyKind;

/** One thing a person did. */
export interface PulseMoment {
    id: string;
    kind: PulseMomentKind;
    at: string;
    /** When it ended: a record they had open, a call, a meeting, a visit. */
    to: string | null;
    /** `Updated`, `Status changed`… for a change. */
    action: string | null;
    /** What changed, an email's subject, or what a file was; null when the viewer may not read it. */
    text: string | null;
    record: PulseRecord | null;
}

/** A field somebody changed, with what was in it before and after; null = it was empty. */
export interface PulseChangedField {
    label: string;
    before: string | null;
    after: string | null;
}

/** Something somebody did signed in as somebody else. */
export interface PulseSignedInAsMoment extends PulseMoment {
    /** What they changed in a record, field by field; empty for anything else, and when the viewer may not open the record. */
    fields: PulseChangedField[];
}

/** Somebody was signed in as somebody else for a while ("Sign in as" in Admin › Users). */
export interface PulseSignedInAs {
    id: string;
    /** Who it was. */
    by: PulseListedPerson;
    /** Whose account they were in. */
    as: PulseListedPerson;
    from: string;
    /** When they went back to their own account; null when they haven't, or it ended by itself. */
    to: string | null;
    /** They are still signed in as them. */
    active: boolean;
    /** It ends by itself at this moment, or did so by then at the latest. */
    endsBy: string;
    /** How many records and settings they changed. */
    changes: number;
    /** How much they exported, made a PDF of or printed. */
    taken: number;
    /** What they did, the newest first; only the last hundred. */
    moments: PulseSignedInAsMoment[];
}

/** A number beside what is usual for the person on a day; `usual` is null until there are enough days to tell. */
export interface PulseFigure {
    value: number;
    usual: number | null;
}

/** One a daily goal can be set for. */
export interface PulseGoalFigure extends PulseFigure {
    /** The day's goal, or those of the days added up; null without one. */
    goal: number | null;
}

/** Something still to do today. */
export interface PulseTask {
    record: PulseRecord;
    /** Its Followup Type; null for a ticket. */
    type: string | null;
    /** The day it is due, and the moment when it has one. */
    due: string;
    at: string | null;
    late: boolean;
    remindedAt: string | null;
}

/** What was open for a while: a record, or another page of the module. */
export interface PulseOpen {
    from: string;
    to: string;
    module: string;
    /** Null for a page that shows no record. */
    record: PulseRecord | null;
}

/** One day of a person along its hours, and what they got done on it. */
export interface PulseDayRow {
    day: string;
    workday: boolean;
    hours: PulseHours;
    /** Without any for a day whose details are deleted. */
    stretches: PulseStretch[];
    activeSeconds: number;
    /** Null when Pulse leaves them out (a setting). Meetings count visits too. */
    calls: number | null;
    meetings: number | null;
    followUps: number;
    emails: number;
    changes: number;
}

/** What one person did on a day, or on several. */
export interface PulsePersonDay {
    asOf: string;
    today: string;
    /** The days it is about, at most 92; one day when both are the same. */
    period: PulseDays;
    person: PulsePerson;
    /** The details of days before this one are deleted: only how long they were active is left. */
    detailsFrom: string;
    /** The first day anything can be known of. */
    firstDay: string;
    /** What they are doing now; null when the days are over. */
    now: PulseNowRow | null;
    /**
     * The days, the newest first: of several the working days and the days off with something on them, all along the same
     * hours; one day always has its row.
     */
    rows: PulseDayRow[];
    /** What was open when, in order; empty for several days. */
    open: PulseOpen[];
    /** The newest first; of several days only the last few hundred. */
    moments: PulseMoment[];
    /** How many there were. */
    momentsTotal: number;
    /**
     * When they were signed in as somebody else, or somebody else was as them, the newest first and at most 50: only what the viewer sees of
     * both people. What was changed then counts in nobody's numbers.
     */
    signedInAs: PulseSignedInAs[];
    /** How many times it was in all. */
    signedInAsTotal: number;
    /**
     * All added up over the days. Usual = by this time of day, for today; null for several days. Meetings count visits too;
     * calls and meetings are null when Pulse leaves them out (a setting).
     */
    calls: PulseGoalFigure | null;
    meetings: PulseGoalFigure | null;
    /** Made on leads and opportunities. */
    followUps: PulseGoalFigure;
    emails: PulseFigure;
    changes: PulseFigure;
    activeSeconds: PulseFigure;
    /** Each record once a day. */
    recordsOpened: number;
    /** Today: done and late as they stand now. A day before: done on time, and late when they weren't. */
    due: PulseDue;
    /** What is left of today, what is late first; empty for other days than today alone. */
    tasks: PulseTask[];
    /** Active seconds by module, and by record. */
    modules: PulseShare[];
    records: { record: PulseRecord; seconds: number }[];
    /** Active seconds on the last working days up to the one asked for; empty for several days. */
    days: { day: string; activeSeconds: number }[];
}

// ── The team ─────────────────────────────────────────────────────────────────

/** Days, both included. */
export interface PulseDays {
    from: string;
    to: string;
}

/** One person's work in one column of the grid. */
export interface PulseCell {
    /** Due on its days, and how much of it was done by then. Today's counts only in a column of its own. */
    total: number;
    onTime: number;
    /** Average active time on the days they were active. */
    activeSeconds: number;
    /** On leave all of it. */
    away: boolean;
}

/** What was done over the period. */
export interface PulseWork {
    /** The share done by its date, in %, of what was due before today; null when nothing was. */
    onTime: number | null;
    followUps: number;
    /** The daily goals of the days before today, added up; null without any. */
    goals: PulseGoals | null;
    /** Null when Pulse leaves them out (a setting). Meetings count visits too. */
    calls: number | null;
    meetings: number | null;
    emails: number;
    /** Average active time a person had on the days they were active. */
    activeSeconds: number;
}

export interface PulseTeamRow extends PulseWork {
    person: PulsePerson;
    cells: PulseCell[];
    /** Open and past its date now. */
    late: number;
    /** Little done on time, or a lot late, by the limits of the settings. */
    needsHelp: boolean;
    remindedAt: string | null;
}

export interface PulseTeamWork {
    asOf: string;
    today: string;
    /** Up to today. */
    period: PulseDays;
    /** The days before it that `before` is about; while the period runs, the last of them only up to this time of day. */
    previous: PulseDays | null;
    /** The grid's columns: a day each, a week each for a long period. Days off only when something happened on them. */
    columns: PulseDays[];
    people: PulseTeamRow[];
    total: PulseWork & { cells: PulseCell[] };
    before: PulseWork | null;
    /** People active in each clock hour, on average, by day of the week (0 = Monday); null = still to come. */
    byHour: { hours: number[]; days: { weekday: number; people: (number | null)[] }[] };
    modules: PulseShare[];
    /** From how much done on time (in %) somebody doesn't need attention; null = that rule is off. */
    onTimeBelow: number | null;
    teams: PulseTeam[];
}

// ── CRM usage ────────────────────────────────────────────────────────────────

/**
 * How much somebody uses the CRM, by their average active time on a working day (`PulseLevelLimits`). Inactive = they didn't
 * use it on any of the days; who only signed in or changed something is low.
 */
export type PulseUsageLevel = 'high' | 'medium' | 'low' | 'inactive';

/** From how many minutes a working day on somebody's use is high, and medium: a setting. */
export interface PulseLevelLimits {
    highMinutes: number;
    mediumMinutes: number;
}

export interface PulseUsageRow {
    person: PulsePerson;
    /** Null when it can't be told: on leave, or no day is over yet. */
    level: PulseUsageLevel | null;
    /** The days they used the CRM (opened it, signed in or changed something), out of the working days they were there. */
    days: number;
    of: number;
    /** Average active time on those working days, the ones without any included: what the level goes by. */
    activeSeconds: number;
    /** Things they created, changed or deleted. */
    changes: number;
    /** Whenever that was; null = never. */
    lastSeen: string | null;
    onLeave: boolean;
    /** They haven't set a password yet. */
    invited: boolean;
    /** Modules they used, and those their role opens that they didn't. */
    modules: string[];
    unused: string[];
}

export interface PulseUsage {
    asOf: string;
    today: string;
    /** Up to today. */
    period: PulseDays;
    /** The first day Pulse recorded anything, when that is later than the period begins: nothing counts from before it. */
    since: string | null;
    limits: PulseLevelLimits;
    /** Who uses it least first. */
    people: PulseUsageRow[];
    /** How many of the people who can open a module used it, the least used first; null while Pulse doesn't record pages (a setting). */
    modules: { module: string; people: number; of: number }[] | null;
    teams: PulseTeam[];
}

// ── The overview ─────────────────────────────────────────────────────────────

/** What was done in the CRM. Imports count in `imported` alone. Meetings count visits too. */
export type PulseWorkKind = 'created' | 'changed' | 'imported' | 'followUps' | 'calls' | 'meetings' | 'emails';

/** Everybody the viewer sees, together. */
export interface PulseOverview {
    asOf: string;
    today: string;
    /** Up to today. */
    period: PulseDays;
    /** As in `PulseUsage`. */
    since: string | null;
    limits: PulseLevelLimits;
    /** How many there are, how many of them used the CRM (opened it, signed in or changed something), and how many are on leave. */
    people: { total: number; used: number; onLeave: number };
    /** All of their active time, and the average a person had on a working day. */
    activeSeconds: number;
    averageSeconds: number;
    levels: Record<PulseUsageLevel, number>;
    /** The working days, and the days off with something on them. */
    days: { day: string; workday: boolean; activeSeconds: number; people: number }[];
    /** What was done, the most first, and by how many people; without what Pulse leaves out (a setting). */
    work: { kind: PulseWorkKind; count: number; people: number }[];
    taken: PulseTakenCounts;
    teams: PulseTeam[];
}

// ── Exports and prints ───────────────────────────────────────────────────────

/** How something left the CRM: an exported file, the PDF of a record, or a page that was printed. */
export type PulseTakenKind = 'export' | 'pdf' | 'print';
export type PulseTakenCounts = Record<PulseTakenKind, number>;

/** The same thing taken out again and again: the list of a module, a report, a PDF template. */
export interface PulseTakenThing {
    kind: PulseTakenKind;
    module: string;
    /** The report or the PDF template; null for a list or a page. */
    name: string | null;
}

/** Something that left the CRM. */
export interface PulseTaken extends PulseTakenThing {
    id: string;
    at: string;
    person: PulseListedPerson;
    /** Whom they were signed in as. */
    signedInAs: string | null;
    /** How many records the file had; null for a PDF or a page. */
    rows: number | null;
    /** The record of a PDF or a printed page; null without one. */
    record: PulseRecord | null;
}

export interface PulseExports {
    asOf: string;
    today: string;
    /** Up to today. */
    period: PulseDays;
    /** How many of each kind, of the person and the thing asked for. */
    counts: PulseTakenCounts;
    /** Who took how much of the kind and the thing asked for, the most first. `rows` = records in their files. */
    people: (PulseListedPerson & PulseTakenCounts & { rows: number })[];
    /** What was taken out most, of the kind and the person asked for, and by how many people. */
    things: (PulseTakenThing & { count: number; people: number })[];
    /** One page of those asked for, the newest first. */
    taken: PulseTaken[];
    /** How many were asked for in all. */
    total: number;
    /** Where the next page begins; null on the last. */
    next: number | null;
    teams: PulseTeam[];
}

// ── Signed in as others ──────────────────────────────────────────────────────

export interface PulseSignedInAsList {
    asOf: string;
    today: string;
    /** Up to today. */
    period: PulseDays;
    /** Who was signed in as others, and as whom, how often; each goes by the pick of the other one. */
    by: (PulseListedPerson & { count: number })[];
    as: (PulseListedPerson & { count: number })[];
    /** One page of those asked for, the newest first. */
    times: PulseSignedInAs[];
    /** How many were asked for in all. */
    total: number;
    /** Where the next page begins; null on the last. */
    next: number | null;
    teams: PulseTeam[];
}

// ── Neglected records ────────────────────────────────────────────────────────

/** What the list can be narrowed to: a module, those whose last follow-up went by, and those with none planned. */
export type PulseNeglectedKind = 'leads' | 'opportunities' | 'missed' | 'unplanned';

export interface PulseNeglectedOwner {
    username: string;
    name: string;
    photoUrl: string | null;
    /** False: they no longer sign in. */
    active: boolean;
}

/** An open lead or opportunity nothing has happened on for days. */
export interface PulseNeglectedRow {
    record: PulseRecord;
    /** Whose it is. */
    owners: PulseNeglectedOwner[];
    /** Its Status or Sales Stage, and what an opportunity is worth; null when the viewer may not open it. */
    stage: string | null;
    amount: number | null;
    /** The day of the last that happened on it, or of its last follow-up when that is later. */
    since: string;
    /** The day that follow-up was due; null = none was planned. */
    missed: string | null;
    remindedAt: string | null;
}

export interface PulseNeglected {
    asOf: string;
    today: string;
    /** Untouched for at least so many days. */
    days: number;
    /** How many of each kind, of the owner asked for. */
    counts: Record<PulseNeglectedKind, number>;
    /** Who has how many of the kind asked for, the most first. */
    owners: (PulseNeglectedOwner & { count: number })[];
    /** One page of those asked for, neglected longest first. */
    records: PulseNeglectedRow[];
    /** How many were asked for in all. */
    total: number;
    /** Where the next page begins; null on the last. */
    next: number | null;
    teams: PulseTeam[];
}

// ── Daily goals ──────────────────────────────────────────────────────────────

/** The people whose daily goals the viewer sets, by name, with the goals they have today (null = none), one per metric. */
export interface PulseDailyGoals {
    metrics: { key: PulseGoalKey; label: string; money: boolean; max: number }[];
    people: { username: string; name: string; photoUrl: string | null; targets: (number | null)[] }[];
}
