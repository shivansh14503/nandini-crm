/** Pulse (epic CRM-685): backend modules/pulse. */

/** The setting of the Pulse page's Settings tab (backend pulse.setting.ts mirrors the key, the shape and the choices). */
export const PULSE_SETTING_KEY = 'monitoring.pulse';

export interface PulseSettings {
    enabled: boolean;
    record: { pages: boolean; meetings: boolean; businessHoursOnly: boolean; idleAfterMinutes: number };
    /** null = that rule is off. */
    attention: { notSignedInBy: string | null; idleMinutes: number | null; lateItems: number | null; onTimeBelow: number | null };
    /** From how many minutes active on an average working day on use is high, and medium. */
    levels: { highMinutes: number; mediumMinutes: number };
    summary: { enabled: boolean; time: string };
    access: { ownDay: boolean };
    keep: { detailDays: number };
    location: { enabled: boolean; everyMinutes: number; keepDays: number };
}

export const IDLE_AFTER_CHOICES = [2, 5, 10, 15] as const;
export const ATTENTION_IDLE_CHOICES = [10, 15, 20, 30, 45, 60] as const;
export const ATTENTION_LATE_CHOICES = [1, 2, 3, 5, 10] as const;
export const ATTENTION_ON_TIME_CHOICES = [50, 60, 70, 80, 90] as const;
export const LEVEL_HIGH_CHOICES = [90, 120, 180, 240, 300, 360] as const;
export const LEVEL_MEDIUM_CHOICES = [15, 30, 45, 60] as const;
export const DETAIL_DAYS_CHOICES = [30, 60, 90, 180, 365] as const;
export const LOCATION_EVERY_CHOICES = [1, 2, 5, 10, 15, 30, 60] as const;
export const LOCATION_DAYS_CHOICES = [7, 30, 60, 90, 180] as const;

/** GET /api/pulse/me. */
export interface PulseMe {
    enabled: boolean;
    /** The user's activity is recorded: the app sends beats. */
    recording: boolean;
    /** The user's location is recorded once they say yes in their browser: the app asks them. */
    locating: boolean;
    /** Whose activity the user may see on the Pulse page. */
    sees: 'everyone' | 'people' | 'nobody';
    /** They may export it. */
    canExport: boolean;
    /** They may see where those people are, and ping them. */
    locates: boolean;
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

/** POST /api/pulse/print: the browser's Print window was opened. */
export type PulsePrint = Pick<PulseBeat, 'page' | 'record'>;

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
    /** `day` and `places` = one person's day; `ping` = asked where they are; `export` = the Team numbers as an Excel file. */
    screen: 'overview' | 'now' | 'team' | 'usage' | 'exports' | 'signed-in-as' | 'neglected' | 'location' | 'day' | 'places' | 'ping' | 'export';
    person: PulseViewPerson | null;
    /** The manager it was narrowed to. */
    team: PulseViewPerson | null;
    people: number | null;
    rows: number | null;
    from: string | null;
    to: string | null;
    ipAddress: string | null;
}
