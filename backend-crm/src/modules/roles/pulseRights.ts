/**
 * What a role may see in Pulse (CRM-711, Admin › Roles › Pulse): whose activity, whether it may take it out as a file,
 * and whether it may see and ping where those people are (CRM-728).
 * Changing the Pulse settings and reading who viewed whose activity is the admin area `pulse` (adminAreas.ts). Pure.
 *
 * Stored in `Roles.pulseView`, `Roles.pulseExport` and `Roles.pulseLocation`. Super Admin always has all of it.
 */

/** `all`: everyone; `team`: the people who report to them, at any depth; `none`: nobody but themselves. */
export const PULSE_VIEWS = ['all', 'team', 'none'] as const;
export type PulseView = (typeof PULSE_VIEWS)[number];

export interface PulseRights {
    view: PulseView;
    export: boolean;
    /** Sees the location of the people it sees, and may ask for it now. */
    location: boolean;
}

export const FULL_PULSE: PulseRights = Object.freeze({ view: 'all', export: true, location: true });
/** What a new role starts with. */
export const TEAM_PULSE: PulseRights = Object.freeze({ view: 'team', export: false, location: false });
export const NO_PULSE: PulseRights = Object.freeze({ view: 'none', export: false, location: false });

/** The rights as stored; a value nobody knows sees nobody, and who sees nobody has nothing to export or locate. */
export function pulseRightsOf(stored: { pulseView: string; pulseExport: boolean; pulseLocation: boolean }): PulseRights {
    const view = PULSE_VIEWS.find((one) => one === stored.pulseView) ?? 'none';
    return view === 'none' ? NO_PULSE : { view, export: stored.pulseExport, location: stored.pulseLocation };
}

const VIEW_TEXT: Record<PulseView, string> = { all: 'Everyone', team: 'People who report to them', none: 'Nobody' };

/** One readable line for the audit log. */
export const describePulseRights = (rights: PulseRights): string => `${VIEW_TEXT[rights.view]}${rights.export ? ', can export' : ''}${rights.location ? ', sees locations' : ''}`;
