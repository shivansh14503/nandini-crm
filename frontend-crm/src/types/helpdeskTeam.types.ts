/** Helpdesk teams (SVC-01). Mirrors backend-crm/src/modules/helpdesk-teams/helpdeskTeam.service.ts. */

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
    members: HelpdeskTeamMember[];
    /** Open tickets with the team, and how many of them nobody has taken. */
    openTickets: number;
    unassignedTickets: number;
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
