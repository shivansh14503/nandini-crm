/** Helpdesk teams (SVC-01; email to ticket SVC-02). Mirrors backend-crm/src/modules/helpdesk-teams/helpdeskTeam.service.ts. */

export const HELPDESK_TEAM_EMAIL_MAX_LENGTH = 120;

export interface HelpdeskTeamMember {
    id: number;
    username: string;
    name: string;
    isActive: boolean;
}

export interface HelpdeskTeam {
    id: number;
    name: string;
    /** False: the Security Group is archived, so the team is off until the group is restored. */
    isActive: boolean;
    leadId: number | null;
    leadName: string;
    email: string | null;
    /** SVC-02: mail to `email` opens tickets in the team's queue and replies join their tickets. */
    emailToTicket: boolean;
    /** SVC-02: the sender of a new email ticket gets an acknowledgement with its number. */
    emailAcknowledge: boolean;
    /** The mail connection that reads `email` (null: none serves its domain, or no address). */
    mailConnection: HelpdeskMailConnection | null;
    /** Where the reading of the support mailbox stands (null while Email to ticket is off). */
    mailbox: HelpdeskMailbox | null;
    members: HelpdeskTeamMember[];
    /** Open tickets with the team, and how many of them nobody has taken. */
    openTickets: number;
    unassignedTickets: number;
}

export type HelpdeskMailConnection = 'google' | 'microsoft' | 'fake';

export interface HelpdeskMailbox {
    status: 'idle' | 'ok' | 'error';
    /** Mail received from this moment on is read. */
    startedAt: string;
    lastRunAt: string | null;
    lastSuccessAt: string | null;
    /** What went wrong on the last run (null while it works). */
    lastError: string | null;
    ticketsOpened: number;
    repliesAdded: number;
    skipped: number;
}

export interface HelpdeskTeamsAdmin {
    teams: HelpdeskTeam[];
    /** Active Security Groups that aren't teams yet. */
    groups: { id: number; name: string }[];
    /** Active people a Team Lead can be. */
    people: HelpdeskTeamMember[];
}

export interface HelpdeskTeamPayload {
    leadId: number | null;
    email: string | null;
    emailToTicket: boolean;
    emailAcknowledge: boolean;
}

export interface HelpdeskTeamOption {
    id: number;
    name: string;
}

/** The ticket form's Helpdesk Team options and the teams the signed-in user is in or leads. */
export interface HelpdeskTeamOptions {
    teams: HelpdeskTeamOption[];
    mine: number[];
}
