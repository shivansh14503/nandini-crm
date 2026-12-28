/**
 * What a role may see in Pulse (CRM-711, Admin › Roles › Pulse): whose activity, and whether it may take it out as a file.
 * Changing the Pulse settings and reading who viewed whose activity is the admin area `pulse` (adminAreas.ts). Pure.
 *
 * Stored in `Roles.pulseView` and `Roles.pulseExport`. Super Admin always sees everyone and exports.
 */

/** `all`: everyone; `team`: the people who report to them, at any depth; `none`: nobody but themselves. */
export const PULSE_VIEWS = ['all', 'team', 'none'] as const;
export type PulseView = (typeof PULSE_VIEWS)[number];

export interface PulseRights {
    view: PulseView;
    export: boolean;
}

export const FULL_PULSE: PulseRights = Object.freeze({ view: 'all', export: true });
/** What a new role starts with. */
export const TEAM_PULSE: PulseRights = Object.freeze({ view: 'team', export: false });
export const NO_PULSE: PulseRights = Object.freeze({ view: 'none', export: false });

/** The rights as stored; a value nobody knows sees nobody, and who sees nobody has nothing to export. */
export function pulseRightsOf(stored: { pulseView: string; pulseExport: boolean }): PulseRights {
    const view = PULSE_VIEWS.find((one) => one === stored.pulseView) ?? 'none';
    return view === 'none' ? NO_PULSE : { view, export: stored.pulseExport };
}

const VIEW_TEXT: Record<PulseView, string> = { all: 'Everyone', team: 'People who report to them', none: 'Nobody' };

/** One readable line for the audit log. */
export const describePulseRights = (rights: PulseRights): string => `${VIEW_TEXT[rights.view]}${rights.export ? ', can export' : ''}`;
