import { assertNotAwaitingApproval } from '../approvals/approval.lock.js';
import { importMemo } from '../../services/importScope.js';
import { ENV } from '../../config/env.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { recentViewsService } from '../../services/recentViews.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo, wallClockNow } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { runAutoAssignment, writeAssignmentRun } from '../auto-assignment/autoAssign.engine.js';
import { AUTO_ASSIGN, withAutoAssignMarker } from '../auto-assignment/autoAssign.setting.js';
import { asPayload, checkModulePayload, loadModuleFieldConfig, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { assertTicketAccess, ticketScopeWhere } from '../helpdesk-teams/helpdeskTeam.access.js';
import { helpdeskTeamsOf } from '../roles/roleRegistry.js';
import { assertAssigneeValid, assertRecordAccess } from '../shared/accessControl.js';
import { findOrganizationByName, type PrefetchedLookups } from '../shared/prefetch.js';
import { assertNotInPast, type PastCheck } from '../../validators/notInPast.js';
import { codeSearchPrefix, phoneSearch, phoneWhere } from '../shared/searchTerms.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { applyTicketSla } from '../sla/sla.engine.js';
import { TICKET_INCLUDE, TICKET_READ_INCLUDE, toTicketData, toTicketDto, type TicketDto } from './ticket.mapper.js';
import { TICKET_CLOSED_STATUSES, TICKET_SORT_FIELDS, ticketInputSchema, ticketListQuerySchema, type TicketInput } from './ticket.validator.js';

/** Columns the access checks read. */
const OWNER_SELECT = { assignedTo: true, createdBy: true, teamId: true } as const;

const notFound = () => HttpError.notFound('Ticket not found');

/**
 * Nature of Call must be an entry of the master (matched case-insensitively; the master's spelling is stored).
 * A since-deactivated entry is kept only when the ticket already used it. Blank stays blank: whether it is
 * required comes from the form configuration.
 */
async function resolveNatureOfCall(tx: TransactionClient, name: string | undefined, previous?: string | null): Promise<string | null> {
    if (!name) return null;
    // An import looks each name up once (the master is only read by imports, CRM-170); keys ignore case like the column.
    const entry = await importMemo(`natureOfCall:${name.toLowerCase()}`, () => tx.natureOfCall.findFirst({ where: { name }, select: { name: true, isActive: true } }));
    if (!entry || (!entry.isActive && entry.name !== previous)) {
        throw HttpError.badRequest('Select a Nature Of Call from the list.', [
            { message: 'Select a Nature Of Call from the list.', path: ['natureOfCall'] },
        ]);
    }
    return entry.name;
}

/**
 * Bulk import is lenient: spreadsheets rarely spell the master exactly, so a blank, unknown or inactive Nature
 * Of Call falls back to the first active master entry (by sort order). Fails only when the master has no active entry.
 */
export async function resolveImportNatureOfCall(tx: TransactionClient, name: string | undefined): Promise<string> {
    const wanted = name?.trim();
    if (wanted) {
        const entry = await importMemo(`natureOfCall:active:${wanted.toLowerCase()}`, () =>
            tx.natureOfCall.findFirst({ where: { name: wanted, isActive: true }, select: { name: true } }),
        );
        if (entry) return entry.name;
    }
    const fallback = await importMemo('natureOfCall:fallback', () =>
        tx.natureOfCall.findFirst({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { name: true } }),
    );
    if (!fallback) {
        throw HttpError.badRequest('No active Nature Of Call is configured; add one before importing tickets.', [
            { message: 'No active Nature Of Call is configured.', path: ['natureOfCall'] },
        ]);
    }
    return fallback.name;
}

/** The ticket form has no ids, so the organization and contact are linked by name when a live match exists. */
async function resolveLinks(
    tx: TransactionClient,
    input: TicketInput,
    lookups?: PrefetchedLookups,
): Promise<{ organizationId: string | null; contactId: string | null }> {
    const organization = await findOrganizationByName(tx, input.organizationName, lookups);
    const contact = organization
        ? await tx.contact.findFirst({
              where: { name: input.contact, organizationId: organization.id, isDeleted: false },
              select: { id: true },
          })
        : null;
    return { organizationId: organization?.id ?? null, contactId: contact?.id ?? null };
}

const fieldIssue = (message: string, path: string) => HttpError.badRequest(message, [{ message, path: [path] }]);

/**
 * The ticket's helpdesk team (SVC-01): an active group marked as a helpdesk team. A team the ticket already has stays
 * even after it was archived or unmarked. Returns null for none.
 */
async function resolveTeam(tx: TransactionClient, teamId: number | null | undefined, previous?: number | null): Promise<number | null> {
    if (teamId === null || teamId === undefined) return null;
    if (teamId === previous) return teamId;
    const team = await importMemo(`helpdeskTeam:${teamId}`, () => tx.securityGroup.findUnique({ where: { id: teamId }, select: { isActive: true, isHelpdeskTeam: true } }));
    if (!team?.isActive || !team.isHelpdeskTeam) throw fieldIssue('Pick a Helpdesk Team from the list.', 'teamId');
    return teamId;
}

/** A ticket needs a person or a team: Assigned To may stay empty only while a helpdesk team holds the ticket. */
function assertHasOwner(assignedTo: string | undefined, teamId: number | null): void {
    if (!assignedTo?.trim() && teamId === null) throw fieldIssue('Assigned to is required, unless the ticket is with a Helpdesk Team.', 'assignedTo');
}

/** With a team picked, the form's required Assigned To may stay empty. */
const notRequiredFor = (input: Pick<TicketInput, 'teamId'>): ReadonlySet<string> => new Set(input.teamId ? ['assignedTo'] : []);

/** Inserts a ticket inside the caller's transaction (used by `create` and the seed). */
/** The due date-time can't be set in the past (an unchanged stored value passes, so overdue tickets stay editable). */
const dueDateCheck = (input: { dueDate: string }, before?: TicketDto): PastCheck => ({
    kind: 'dateTime',
    path: 'dueDate',
    label: 'Due Date',
    value: input.dueDate,
    previous: before?.dueDate,
});

export async function createTicketRecord(tx: TransactionClient, input: TicketInput, user: AuthUser, lookups: PrefetchedLookups = {}): Promise<TicketDto> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock.
    const ticketNumber = await generateEntityCode(tx, 'TKT');
    const natureOfCall = await resolveNatureOfCall(tx, input.natureOfCall);
    // Assigned to left blank (and no team picked) with auto-assignment on (AUT-02): the rules pick the person, the
    // helpdesk team, or both; the run is logged once the ticket has its id.
    const autoAssigned = input.assignedTo === AUTO_ASSIGN ? await runAutoAssignment(tx, { module: 'tickets', record: { ...input, assignedTo: null }, actor: user }) : null;
    const teamId = autoAssigned ? (autoAssigned.team?.id ?? null) : await resolveTeam(tx, input.teamId);
    // No person picked: the ticket waits in its team's queue, or (with no team) goes to whoever raised it.
    const assignedTo = autoAssigned
        ? autoAssigned.username
        : ((await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ??
          (teamId === null ? user.username : ''));
    const links = await resolveLinks(tx, input, lookups);
    const row = await tx.ticket.create({
        data: { ...toTicketData({ ...input, assignedTo, teamId }, { natureOfCall, ...links }), ticketNumber, createdBy: user.username },
        include: TICKET_INCLUDE,
    });
    const dto = toTicketDto(row);
    await auditService.record(tx, { entityType: 'Ticket', entityId: row.id, action: 'CREATE', changedBy: user.username, changes: dto });
    if (autoAssigned) await writeAssignmentRun(tx, 'tickets', row.id, autoAssigned, user);
    // The SLA timer starts (AUT-04) when a policy covers the new ticket.
    await applyTicketSla(tx, dto);
    return dto;
}

export const ticketService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<TicketDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.ticket.findMany({ where: { id: { in: ids }, isDeleted: false }, include: TICKET_READ_INCLUDE });
        return rows.map(toTicketDto);
    },

    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<TicketDto>> {
        const page = parsePagination(query, TICKET_SORT_FIELDS);
        const filters = ticketListQuerySchema.parse(query ?? {});

        const and: Prisma.TicketWhereInput[] = [{ isDeleted: false }, ticketScopeWhere(user, 'view')];
        if (filters.ticketStatus?.length) and.push({ ticketStatus: { in: filters.ticketStatus } });
        if (filters.excludeStatus?.length) and.push({ ticketStatus: { notIn: filters.excludeStatus } });
        if (filters.ticketPriority?.length) and.push({ ticketPriority: { in: filters.ticketPriority } });
        if (filters.supportType?.length) and.push({ supportType: { in: filters.supportType } });
        if (filters.supportMode?.length) and.push({ supportMode: { in: filters.supportMode } });
        if (filters.organizationId) and.push({ organizationId: filters.organizationId });
        if (filters.contactId) and.push({ contactId: filters.contactId });
        if (filters.assignedTo) and.push({ assignedTo: filters.assignedTo });
        if (filters.teamId) and.push({ teamId: filters.teamId });
        if (filters.teamQueue) {
            const teams = helpdeskTeamsOf(user.username);
            and.push({ assignedTo: '', teamId: { in: [...new Set([...teams.member, ...teams.lead])] } });
        }
        if (filters.mine) and.push({ assignedTo: user.username });
        if (filters.overdue) {
            and.push({ dueDate: { lt: wallClockNow(ENV.BUSINESS_TIMEZONE) }, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] } });
        }
        if (filters.createdWithinDays) and.push({ createdAt: { gte: daysAgo(filters.createdWithinDays) } });
        if (page.search) {
            const code = codeSearchPrefix(page.search, 'TKT');
            const phone = code ? null : phoneSearch(page.search);
            if (code) and.push({ ticketNumber: { startsWith: code } });
            // An all-digit ticket number (20261217-0001) reads like a phone number too.
            else if (phone) and.push({ OR: [...phoneWhere(phone, ['contactNumber'] as const), { ticketNumber: { contains: page.search } }] });
            else {
                and.push({
                    OR: [
                        { ticketNumber: { contains: page.search } },
                        { ticketSubject: { contains: page.search } },
                        { organizationName: { contains: page.search } },
                        { contact: { contains: page.search } },
                        { contactNumber: { contains: page.search } },
                        { natureOfCall: { contains: page.search } },
                    ],
                });
            }
        }
        const where: Prisma.TicketWhereInput = { AND: and };
        // The number sorts by its digits as a number, as in the Tickets list (TKT-10000 after TKT-9999).
        const orderBy: Prisma.TicketOrderByWithRelationInput = page.sortBy === 'ticketNumber' ? { ticketNumberSort: page.sortOrder } : page.orderBy;

        const [total, rows] = await Promise.all([
            prisma.ticket.count({ where }),
            prisma.ticket.findMany({ where, orderBy: [orderBy, { id: 'asc' }], skip: page.skip, take: page.take, include: TICKET_READ_INCLUDE }),
        ]);
        return { data: rows.map(toTicketDto), total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<TicketDto> {
        const row = await prisma.ticket.findFirst({ where: { id, isDeleted: false }, include: TICKET_READ_INCLUDE });
        if (!row) throw notFound();
        assertTicketAccess(user, row, 'view');
        await recentViewsService.record(user.id, 'tickets', id);
        return toTicketDto(row);
    },

    async create(rawBody: unknown, user: AuthUser): Promise<TicketDto> {
        // Neither a person nor a team picked while auto-assignment is on: the rules decide in createTicketRecord (AUT-02).
        // A team picked by hand keeps the ticket in that team's queue.
        const body = asPayload(rawBody).teamId ? rawBody : await withAutoAssignMarker('tickets', rawBody);
        const input = ticketInputSchema.parse(body);
        input.customFields = await validateModulePayload('tickets', asPayload(body), input.customFields, { notRequired: notRequiredFor(input), clearInto: input });
        assertNotInPast([dueDateCheck(input)]);
        const created = await runInTransaction(async (tx) => {
            const dto = await createTicketRecord(tx, input, user);
            // Read back with the SLA timer the save started.
            return toTicketDto((await tx.ticket.findUniqueOrThrow({ where: { id: dto.id }, include: TICKET_READ_INCLUDE })));
        });
        await cacheService.invalidateEntityCaches('tickets');
        return created;
    },

    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<TicketDto> {
        const fieldConfig = await loadModuleFieldConfig('tickets');
        const updated = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'ticket', [id]);
            const existing = await tx.ticket.findFirst({ where: { id, isDeleted: false }, include: TICKET_INCLUDE });
            if (!existing) throw notFound();
            assertTicketAccess(user, existing, 'edit');
            await assertNotAwaitingApproval(tx, 'tickets', [id]);

            const before = toTicketDto(existing);
            const merged: Record<string, unknown> = { ...before, ...patch };
            const input = ticketInputSchema.parse(merged);
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
                notRequired: notRequiredFor(input),
                clearInto: input,
            });
            assertNotInPast([dueDateCheck(input, before)]);
            const natureOfCall = await resolveNatureOfCall(tx, input.natureOfCall, existing.natureOfCall);
            const links = await resolveLinks(tx, input);
            const teamId = await resolveTeam(tx, input.teamId, existing.teamId);
            // Assigned To emptied: back to the team's queue (refused without a team).
            const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, actor: user })) ?? '';
            assertHasOwner(assignedTo, teamId);

            const row = await tx.ticket.update({
                where: { id },
                data: { ...toTicketData({ ...input, assignedTo, teamId }, { natureOfCall, ...links }), updatedBy: user.username },
                include: TICKET_INCLUDE,
            });
            const after = toTicketDto(row);
            const changes = diffRecords(before, after);
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Ticket', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            // The SLA timer follows the new status, and the policies are matched again (AUT-04).
            await applyTicketSla(tx, after);
            return toTicketDto(await tx.ticket.findUniqueOrThrow({ where: { id }, include: TICKET_READ_INCLUDE }));
        });

        await cacheService.invalidateEntityCaches('tickets');
        return updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'ticket', [id]);
            const existing = await tx.ticket.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'tickets', 'delete');
            await assertNotAwaitingApproval(tx, 'tickets', [id]);
            await tx.ticket.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'Ticket', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await cacheService.invalidateEntityCaches('tickets');
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted ticket.
     * Writes a RESTORE entry pointing at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'ticket', [id]);
            assertDeletedRow(await tx.ticket.findUnique({ where: { id }, select: { isDeleted: true } }), 'Ticket');
            await tx.ticket.update({ where: { id }, data: restoreData(user) });
            await auditService.record(tx, { entityType: 'Ticket', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId });
        });
        await cacheService.invalidateEntityCaches('tickets');
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'ticket', ids);
            const live = await tx.ticket.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'tickets', 'delete');
            await assertNotAwaitingApproval(tx, 'tickets', live.map((row) => row.id));
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.ticket.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'Ticket' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });

        if (result.deleted > 0) await cacheService.invalidateEntityCaches('tickets');
        return result;
    },
};
