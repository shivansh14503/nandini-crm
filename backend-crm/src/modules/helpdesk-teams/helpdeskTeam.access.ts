import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { helpdeskTeamsOf, type HelpdeskTeamsOfUser } from '../roles/roleRegistry.js';
import { buildAccessScopeWhere, canAccessRecord, canDo, permissionDeniedMessage, type PermissionAction } from '../shared/accessControl.js';
import { col } from '../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../shared/listQuery/listQuery.js';

/**
 * Who reaches a ticket through its helpdesk team (SVC-01, Jira CRM-435), on top of the role's own rule (owned, created,
 * or a teammate's): a team's members see and edit its tickets nobody has taken yet (Assigned To empty), and its lead
 * sees and edits all of them. Deleting keeps to the role's rule. A role with no View on Tickets gets nothing from this.
 */

/** The actions a team opens up. */
const TEAM_ACTIONS: ReadonlySet<PermissionAction> = new Set(['view', 'edit']);

export interface TicketAccessRow {
    assignedTo?: string | null;
    createdBy?: string | null;
    teamId?: number | null;
}

/** The team half of the rule, for one user's teams. Pure. */
export function reachesThroughTeam(teams: HelpdeskTeamsOfUser, row: TicketAccessRow): boolean {
    if (row.teamId === null || row.teamId === undefined) return false;
    return teams.lead.includes(row.teamId) || (teams.member.includes(row.teamId) && !(row.assignedTo ?? '').trim());
}

export function canAccessTicket(user: AuthUser, row: TicketAccessRow, action: PermissionAction = 'view'): boolean {
    if (canAccessRecord(user, row, 'tickets', action)) return true;
    return TEAM_ACTIONS.has(action) && canDo(user, 'tickets', action) && reachesThroughTeam(helpdeskTeamsOf(user.username), row);
}

/** Throws 403 unless `user` may `action` the ticket. Call it after the not-found check. */
export function assertTicketAccess(user: AuthUser, row: TicketAccessRow, action: PermissionAction = 'view'): void {
    if (canAccessTicket(user, row, action)) return;
    throw HttpError.forbidden(canDo(user, 'tickets', action) ? 'You do not have permission to access or modify this record.' : permissionDeniedMessage('tickets', action));
}

/** Prisma `where` for the tickets `user` may `action` (combine with AND). */
export function ticketScopeWhere(user: AuthUser, action: PermissionAction = 'view'): Prisma.TicketWhereInput {
    const base = buildAccessScopeWhere(user, 'assignedTo', 'tickets', action);
    if (!('OR' in base) || !TEAM_ACTIONS.has(action) || !canDo(user, 'tickets', action)) return base;
    const teams = helpdeskTeamsOf(user.username);
    const through: Prisma.TicketWhereInput[] = [];
    if (teams.lead.length) through.push({ teamId: { in: teams.lead } });
    if (teams.member.length) through.push({ teamId: { in: teams.member }, assignedTo: '' });
    return through.length ? { OR: [...base.OR, ...through] } : base;
}

/** SQL twin of `ticketScopeWhere` for the list engine (`alias` = the Ticket table). */
export function ticketScopeSql(user: AuthUser, alias: string, action: PermissionAction = 'view'): Prisma.Sql {
    const base = accessScopeSql(user, 'tickets', alias, action);
    if (!TEAM_ACTIONS.has(action) || !canDo(user, 'tickets', action)) return base;
    const teams = helpdeskTeamsOf(user.username);
    const through: Prisma.Sql[] = [];
    if (teams.lead.length) through.push(Prisma.sql`${col(alias, 'teamId')} IN (${Prisma.join(teams.lead)})`);
    if (teams.member.length) through.push(Prisma.sql`(${col(alias, 'teamId')} IN (${Prisma.join(teams.member)}) AND ${col(alias, 'assignedTo')} = '')`);
    return through.length ? Prisma.sql`(${base} OR ${Prisma.join(through, ' OR ')})` : base;
}

/** The team queue ("Unassigned in my teams"): tickets with one of the user's teams (member or lead) and nobody on them. */
export function teamQueueSql(user: AuthUser, alias: string): Prisma.Sql {
    const teams = helpdeskTeamsOf(user.username);
    const ids = [...new Set([...teams.member, ...teams.lead])];
    if (ids.length === 0) return Prisma.sql`1 = 0`;
    return Prisma.sql`(${col(alias, 'teamId')} IN (${Prisma.join(ids)}) AND ${col(alias, 'assignedTo')} = '')`;
}
