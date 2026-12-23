import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { helpdeskTeamsOf } from '../roles/roleRegistry.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { freshMailboxRow } from '../email-to-ticket/emailToTicket.constants.js';
import { mailProviderFor } from '../email-to-ticket/emailToTicket.provider.js';
import { applyAccessChange } from '../users/userEmail.service.js';
import type { HelpdeskTeamSaveInput } from './helpdeskTeam.validator.js';

/**
 * Helpdesk teams (SVC-01, Jira CRM-435): Security Groups marked as teams that tickets can sit with. Membership stays
 * on Admin › Security Groups (one membership for access and assignment); this adds the team's lead and support
 * address, on Admin › Service setup › Helpdesk Teams. Writes share the Security Groups lock and audit entity.
 */

/** The lock every Security Groups write takes (securityGroup.service.ts). */
const LOCK_KEY = 'security-groups';

export interface HelpdeskTeamMemberDto {
    id: number;
    username: string;
    name: string;
    isActive: boolean;
}

export interface HelpdeskTeamDto {
    id: number;
    name: string;
    /** False = the group is archived: the team is off until it is restored. */
    isActive: boolean;
    leadId: number | null;
    /** Empty when the team has no lead (or the lead no longer exists). */
    leadName: string;
    email: string | null;
    /** SVC-02: mail to `email` opens tickets in the team's queue and replies join their tickets. */
    emailToTicket: boolean;
    /** SVC-02: the sender of a new email ticket gets an acknowledgement. */
    emailAcknowledge: boolean;
    /** The mail connection that reads `email` (null: none serves its domain, or no address). */
    mailConnection: 'google' | 'microsoft' | 'fake' | null;
    /** Where the reading of the support mailbox stands (null while the switch is off). */
    mailbox: HelpdeskMailboxDto | null;
    members: HelpdeskTeamMemberDto[];
    /** Open tickets with the team, and how many of them nobody has taken. */
    openTickets: number;
    unassignedTickets: number;
}

export interface HelpdeskMailboxDto {
    /** idle (not read yet) | ok | error */
    status: string;
    /** Mail received from this moment on is read. */
    startedAt: string;
    lastRunAt: string | null;
    lastSuccessAt: string | null;
    /** The admin sentence of the last problem (null while it works). */
    lastError: string | null;
    ticketsOpened: number;
    repliesAdded: number;
    skipped: number;
}

export interface HelpdeskTeamsAdminDto {
    teams: HelpdeskTeamDto[];
    /** Active Security Groups that aren't teams yet. */
    groups: { id: number; name: string }[];
    /** Active people a team's lead can be. */
    people: HelpdeskTeamMemberDto[];
}

const nameOf = (user: { username: string; fullName: string }) => user.fullName.trim() || user.username;
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const fieldError = (message: string, status: number, code: string, path: string) => new HttpError(message, status, { code, errors: [{ message, path: [path] }] });
const notFound = () => HttpError.notFound('Security group not found.');
const openWhere = { isDeleted: false, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } };

/**
 * 400 TEAM_QUEUE_NOT_EMPTY while open tickets wait in the team's queue with nobody on them: they would be left where
 * no one sees them. Called before a team is removed, archived or its group deleted.
 */
export async function assertTeamQueueEmpty(tx: TransactionClient, teamId: number, what: string): Promise<void> {
    const waiting = await tx.ticket.count({ where: { ...openWhere, teamId, assignedTo: '' } });
    if (waiting === 0) return;
    throw new HttpError(
        `${waiting} open ${waiting === 1 ? 'ticket is' : 'tickets are'} waiting in this team's queue. Assign ${waiting === 1 ? 'it' : 'them'} to a person before ${what}.`,
        StatusCodes.BAD_REQUEST,
        { code: 'TEAM_QUEUE_NOT_EMPTY' },
    );
}

export const helpdeskTeamService = {
    /** Admin › Service setup › Helpdesk Teams: every team with its members and ticket counts, and what a team can be made from. */
    async adminList(): Promise<HelpdeskTeamsAdminDto> {
        const [groups, people, open, unassigned] = await Promise.all([
            prisma.securityGroup.findMany({
                select: {
                    id: true,
                    name: true,
                    isActive: true,
                    isHelpdeskTeam: true,
                    teamLeadId: true,
                    teamEmail: true,
                    emailToTicket: true,
                    emailAcknowledge: true,
                    helpdeskMailbox: {
                        select: { mailbox: true, status: true, startedAt: true, lastRunAt: true, lastSuccessAt: true, lastErrorMessage: true, ticketsOpened: true, repliesAdded: true, skipped: true },
                    },
                    members: { select: { user: { select: { id: true, username: true, fullName: true, isActive: true } } } },
                },
            }),
            prisma.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { id: true, username: true, fullName: true, isActive: true } }),
            prisma.ticket.groupBy({ by: ['teamId'], where: { ...openWhere, teamId: { not: null } }, _count: { _all: true } }),
            prisma.ticket.groupBy({ by: ['teamId'], where: { ...openWhere, teamId: { not: null }, assignedTo: '' }, _count: { _all: true } }),
        ]);
        const toMember = (u: { id: number; username: string; fullName: string; isActive: boolean }): HelpdeskTeamMemberDto => ({ id: u.id, username: u.username, name: nameOf(u), isActive: u.isActive });
        const leads = groups.flatMap((g) => (g.isHelpdeskTeam && g.teamLeadId !== null ? [g.teamLeadId] : []));
        const leadRows = leads.length ? await prisma.user.findMany({ where: { id: { in: leads } }, select: { id: true, username: true, fullName: true } }) : [];
        const leadName = new Map(leadRows.map((u) => [u.id, nameOf(u)]));
        const count = (rows: { teamId: number | null; _count: { _all: number } }[]) => new Map(rows.map((r) => [r.teamId, r._count._all]));
        const openBy = count(open);
        const unassignedBy = count(unassigned);
        const addresses = [...new Set(groups.flatMap((g) => (g.isHelpdeskTeam && g.teamEmail ? [g.teamEmail] : [])))];
        const connections = new Map(await Promise.all(addresses.map(async (a) => [a, await mailProviderFor(a).catch(() => null)] as const)));
        const iso = (d: Date | null) => (d ? d.toISOString() : null);
        return {
            teams: groups
                .filter((g) => g.isHelpdeskTeam)
                .map((g) => ({
                    id: g.id,
                    name: g.name,
                    isActive: g.isActive,
                    leadId: g.teamLeadId !== null && leadName.has(g.teamLeadId) ? g.teamLeadId : null,
                    leadName: (g.teamLeadId !== null && leadName.get(g.teamLeadId)) || '',
                    email: g.teamEmail,
                    emailToTicket: g.emailToTicket,
                    emailAcknowledge: g.emailAcknowledge,
                    mailConnection: g.teamEmail ? (connections.get(g.teamEmail) ?? null) : null,
                    mailbox:
                        g.emailToTicket && g.helpdeskMailbox && g.helpdeskMailbox.mailbox === g.teamEmail
                            ? {
                                  status: g.helpdeskMailbox.status,
                                  startedAt: g.helpdeskMailbox.startedAt.toISOString(),
                                  lastRunAt: iso(g.helpdeskMailbox.lastRunAt),
                                  lastSuccessAt: iso(g.helpdeskMailbox.lastSuccessAt),
                                  lastError: g.helpdeskMailbox.status === 'error' ? g.helpdeskMailbox.lastErrorMessage : null,
                                  ticketsOpened: g.helpdeskMailbox.ticketsOpened,
                                  repliesAdded: g.helpdeskMailbox.repliesAdded,
                                  skipped: g.helpdeskMailbox.skipped,
                              }
                            : null,
                    members: g.members.map((m) => toMember(m.user)).sort(byName),
                    openTickets: openBy.get(g.id) ?? 0,
                    unassignedTickets: unassignedBy.get(g.id) ?? 0,
                }))
                .sort(byName),
            groups: groups
                .filter((g) => g.isActive && !g.isHelpdeskTeam)
                .map((g) => ({ id: g.id, name: g.name }))
                .sort(byName),
            people: people.map(toMember).sort(byName),
        };
    },

    /** Makes the group a helpdesk team (when it isn't one) and sets its lead and support address. */
    async save(actor: AuthUser, id: number, input: HelpdeskTeamSaveInput): Promise<HelpdeskTeamsAdminDto> {
        await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const group = await tx.securityGroup.findUnique({
                where: { id },
                select: { id: true, isActive: true, isHelpdeskTeam: true, teamLeadId: true, teamEmail: true, emailToTicket: true, emailAcknowledge: true },
            });
            if (!group) throw notFound();
            if (!group.isHelpdeskTeam && !group.isActive) {
                throw fieldError('This group is archived. Restore it on Admin › Security Groups first.', StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'id');
            }
            const lead = input.leadId === null ? null : await tx.user.findFirst({ where: { id: input.leadId, isGroupUser: false }, select: { id: true, username: true, isActive: true } });
            if (input.leadId !== null && (!lead || (!lead.isActive && lead.id !== group.teamLeadId))) {
                throw fieldError('Pick an active person as the Team Lead.', StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'leadId');
            }
            if (input.email) {
                const taken = await tx.securityGroup.findFirst({ where: { teamEmail: input.email, isHelpdeskTeam: true, id: { not: id } }, select: { name: true } });
                if (taken) throw fieldError(`${taken.name} already uses this address.`, StatusCodes.CONFLICT, 'DUPLICATE_RECORD', 'email');
            }
            const emailToTicket = input.emailToTicket ?? (group.isHelpdeskTeam && group.emailToTicket);
            const emailAcknowledge = input.emailAcknowledge ?? group.emailAcknowledge;
            if (emailToTicket && !input.email) {
                throw fieldError("Add the team's email address to open tickets from its mail.", StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'emailToTicket');
            }
            const previousLead = group.teamLeadId === null ? null : await tx.user.findUnique({ where: { id: group.teamLeadId }, select: { username: true } });
            const changes: Record<string, { from: unknown; to: unknown }> = {};
            if (!group.isHelpdeskTeam) changes.helpdeskTeam = { from: false, to: true };
            if ((previousLead?.username ?? null) !== (lead?.username ?? null)) changes.teamLead = { from: previousLead?.username ?? null, to: lead?.username ?? null };
            if ((group.teamEmail ?? null) !== input.email) changes.teamEmail = { from: group.teamEmail ?? null, to: input.email };
            if (group.emailToTicket !== emailToTicket) changes.emailToTicket = { from: group.emailToTicket, to: emailToTicket };
            if (group.emailAcknowledge !== emailAcknowledge) changes.emailAcknowledge = { from: group.emailAcknowledge, to: emailAcknowledge };
            if (Object.keys(changes).length === 0) return;
            await tx.securityGroup.update({
                where: { id },
                data: { isHelpdeskTeam: true, teamLeadId: lead?.id ?? null, teamEmail: input.email, emailToTicket, emailAcknowledge, updatedBy: actor.username },
            });
            // The support mailbox (SVC-02) is read from the moment the switch turns on or the address changes; off, it stops.
            if (emailToTicket && (changes.emailToTicket || changes.teamEmail)) {
                const fresh = freshMailboxRow(input.email as string, new Date());
                await tx.helpdeskMailbox.upsert({ where: { teamId: id }, create: { teamId: id, ...fresh }, update: fresh });
            } else if (!emailToTicket && changes.emailToTicket) await tx.helpdeskMailbox.deleteMany({ where: { teamId: id } });
            await auditService.record(tx, { entityType: 'SecurityGroup', entityId: String(id), action: 'UPDATE', changedBy: actor.username, changes });
        });
        await applyAccessChange();
        return this.adminList();
    },

    /**
     * The group stops being a helpdesk team (it stays a Security Group). Tickets already with someone keep the team's
     * name; 400 TEAM_QUEUE_NOT_EMPTY while open tickets wait in its queue.
     */
    async remove(actor: AuthUser, id: number): Promise<HelpdeskTeamsAdminDto> {
        await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const group = await tx.securityGroup.findUnique({ where: { id }, select: { isHelpdeskTeam: true, teamEmail: true, emailToTicket: true } });
            if (!group) throw notFound();
            if (!group.isHelpdeskTeam) return;
            await assertTeamQueueEmpty(tx, id, 'removing the team');
            await tx.securityGroup.update({ where: { id }, data: { isHelpdeskTeam: false, teamLeadId: null, teamEmail: null, emailToTicket: false, updatedBy: actor.username } });
            await tx.helpdeskMailbox.deleteMany({ where: { teamId: id } });
            await auditService.record(tx, {
                entityType: 'SecurityGroup',
                entityId: String(id),
                action: 'UPDATE',
                changedBy: actor.username,
                changes: {
                    helpdeskTeam: { from: true, to: false },
                    ...(group.teamEmail ? { teamEmail: { from: group.teamEmail, to: null } } : {}),
                    ...(group.emailToTicket ? { emailToTicket: { from: true, to: false } } : {}),
                },
            });
        });
        await applyAccessChange();
        return this.adminList();
    },

    /** The ticket form's Helpdesk Team picker and the reader's own teams (member or lead), for "Unassigned in my teams". */
    async options(user: AuthUser): Promise<{ teams: { id: number; name: string }[]; mine: number[] }> {
        const teams = await prisma.securityGroup.findMany({ where: { isActive: true, isHelpdeskTeam: true }, select: { id: true, name: true } });
        const own = helpdeskTeamsOf(user.username);
        return { teams: teams.sort(byName), mine: [...new Set([...own.member, ...own.lead])] };
    },
};
