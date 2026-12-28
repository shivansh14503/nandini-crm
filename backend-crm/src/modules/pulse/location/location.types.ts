/**
 * What Pulse › Location answers (CRM-728): where people are, and one person's places on a day.
 *
 * `backend-crm/src/modules/pulse/location/location.types.ts` and `frontend-crm/src/types/pulseLocation.types.ts` are the
 * same text (validators/contractSync.test.ts compares them): change both together. Nothing is imported here.
 *
 * Days are `YYYY-MM-DD` in the business time zone, moments are ISO instants, distances are metres.
 */

/**
 * What a browser says about giving its location: allowed, refused, it would ask (not answered yet, or allowed for one time
 * only), opened over plain http:// (where browsers give none), or the device has none to give.
 */
export const LOCATION_SIGNALS = ['granted', 'denied', 'prompt', 'insecure', 'unavailable'] as const;
export type LocationSignal = (typeof LOCATION_SIGNALS)[number];

/** POST /api/pulse/location/check: the open CRM tells what its browser says, and hears whether its place is wanted. */
export interface LocationCheck {
    /** False: locations aren't recorded; the web app stops asking until GET /api/pulse/me says otherwise. */
    on: boolean;
    /** The person went on from the message that says their location is recorded. */
    noticed: boolean;
    /** Send the place now. */
    wanted: boolean;
    /** What the message says: how often, and for how many days it is kept. */
    everyMinutes: number;
    keepDays: number;
}

export interface LocationPerson {
    username: string;
    name: string;
    /** `/api/user-photos/<id>`; null without one. */
    photoUrl: string | null;
    role: string;
}

export interface LocationPlace {
    at: string;
    latitude: number;
    longitude: number;
    /** The device is somewhere within this many metres. */
    accuracy: number;
    /** Somebody pinged for it; false = the automatic update. */
    asked: boolean;
}

export interface LocationRow {
    person: LocationPerson;
    /** The last known place. */
    place: LocationPlace | null;
    /** They went on from the message that says their location is recorded. */
    noticed: boolean;
    /** What their browser said last; null = the CRM wasn't open since locations are recorded. */
    signal: LocationSignal | null;
    /** The CRM is open now. */
    open: boolean;
    /** It is in front: a browser gives no location to a tab behind another one. */
    inFront: boolean;
    /** A ping that still waits for its answer. */
    pingedAt: string | null;
}

/** GET /api/pulse/location. */
export interface LocationScreen {
    asOf: string;
    today: string;
    /** Locations are recorded (Pulse › Settings). */
    on: boolean;
    everyMinutes: number;
    /** Business hours: nothing is recorded, and nobody can be pinged, outside them. */
    openNow: boolean;
    /** When they begin again; null while open, or when that isn't known. */
    opensAt: string | null;
    teams: { username: string; name: string; people: number }[];
    /** Those with a place first, then by name. */
    people: LocationRow[];
}

/** GET /api/pulse/location/people/:username. */
export interface LocationDay {
    person: LocationPerson;
    day: string;
    today: string;
    /** The first day there can be anything of. */
    firstDay: string;
    /** In order of time. */
    places: LocationPlace[];
}
