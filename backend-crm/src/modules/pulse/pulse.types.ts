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
    /** Their activity is recorded: they accepted the notice. */
    recorded: boolean;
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
