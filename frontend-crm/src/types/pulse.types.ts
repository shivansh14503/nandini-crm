/** Pulse (epic CRM-685): backend modules/pulse. */

/** The setting of the Pulse page's Settings tab (backend pulse.setting.ts mirrors the key, the shape and the choices). */
export const PULSE_SETTING_KEY = 'monitoring.pulse';

export interface PulseSettings {
    enabled: boolean;
    record: { pages: boolean; meetings: boolean; businessHoursOnly: boolean; idleAfterMinutes: number };
    /** null = that rule is off. */
    attention: { notSignedInBy: string | null; idleMinutes: number | null; lateItems: number | null; onTimeBelow: number | null };
    summary: { enabled: boolean; time: string };
    access: { ownDay: boolean };
    notice: { text: string };
    keep: { detailDays: number };
}

export const IDLE_AFTER_CHOICES = [2, 5, 10, 15] as const;
export const ATTENTION_IDLE_CHOICES = [10, 15, 20, 30, 45, 60] as const;
export const ATTENTION_LATE_CHOICES = [1, 2, 3, 5, 10] as const;
export const ATTENTION_ON_TIME_CHOICES = [50, 60, 70, 80, 90] as const;
export const DETAIL_DAYS_CHOICES = [30, 60, 90, 180, 365] as const;

/** GET /api/pulse/me. */
export interface PulseMe {
    enabled: boolean;
    /** The user's activity is recorded: the app sends beats. */
    recording: boolean;
    /**
     * What the CRM records about the user; `toAccept` = nothing is recorded before they accept it. `ask` = the app asks them
     * by itself: not the first time they are signed in. Null while Pulse is off.
     */
    notice: { text: string; toAccept: boolean; ask: boolean } | null;
    /** Whose activity the user may see on the Pulse page. */
    sees: 'everyone' | 'people' | 'nobody';
    /** They may export it. */
    canExport: boolean;
    /** They set the daily goals of somebody. */
    setsGoals: boolean;
    /** They change the Pulse settings and read the view log (admin area Pulse). */
    manages: boolean;
    /** The user sees their own day in My Profile. */
    ownDay: boolean;
}

/** The record open on top of a page. */
export interface OpenRecord {
    module: string;
    id: string;
}

/** POST /api/pulse/beat. */
export interface PulseBeat {
    page: string;
    record: OpenRecord | null;
    idleSeconds: number;
}

export interface PulseViewPerson {
    username: string;
    name: string;
    photoUrl: string | null;
}

/** GET /api/pulse/views: somebody looked at the activity of others. */
export interface PulseViewEntry {
    id: string;
    at: string;
    viewer: PulseViewPerson;
    /** The admin who was signed in as the viewer. */
    impersonatedBy: PulseViewPerson | null;
    /** `day` = one person's day; `export` = the Team numbers as an Excel file. */
    screen: 'now' | 'team' | 'usage' | 'neglected' | 'day' | 'export';
    person: PulseViewPerson | null;
    /** The manager it was narrowed to. */
    team: PulseViewPerson | null;
    people: number | null;
    rows: number | null;
    from: string | null;
    to: string | null;
    ipAddress: string | null;
}

/** GET /api/pulse/notice/people. */
export interface NoticePerson {
    username: string;
    name: string;
    photoUrl: string | null;
    acceptedAt: string | null;
}
