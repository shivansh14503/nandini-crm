import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo } from '../../utils/mappers.js';
import { parsePagination } from '../../utils/pagination.js';
import { assertNotInPast } from '../../validators/notInPast.js';
import { tallySerialIssue } from '../../validators/tallySerial.js';
import { assertRecordFile } from '../files/recordFile.service.js';
import { asPayload, checkModulePayload, loadModuleFieldConfig, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { levelOf, normalizePermissions } from '../roles/permissions.js';
import { isSuperAdminRole, normalizeRole } from '../roles/roleDefaults.js';
import { assertAssigneeValid, assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import { findOrganizationByName } from '../shared/prefetch.js';
import { assertReference } from '../shared/references.js';
import { codeSearchPrefix } from '../shared/searchTerms.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { DEV_PROJECT_CODE_PREFIX, DEV_PROJECT_ENDED_STATUSES, DEV_PROJECT_START_STATUS, PROJECT_FILE_FIELDS } from './devProject.constants.js';
import {
    DEV_PROJECT_INCLUDE,
    devProjectAuditSnapshot,
    toDevProjectData,
    toDevProjectDto,
    type DevProjectDto,
    type DevProjectLink,
    type DevProjectLinks,
} from './devProject.mapper.js';
import { announceDevProject } from './devProject.notify.js';
import { DEV_PROJECT_SORT_FIELDS, devProjectInputSchema, devProjectListQuerySchema, devProjectPastChecks, type DevProjectInput } from './devProject.validator.js';

/** Whether the requirement lines' texts or order changed (what the developer is told about). */
const requirementsChanged = (before: DevProjectDto, after: DevProjectDto): boolean =>
    before.requirements.map((r) => r.text).join('\u0000') !== after.requirements.map((r) => r.text).join('\u0000');

/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

const notFound = () => HttpError.notFound('Development project not found');

/** Whether a project in this status can no longer be changed (closed or cancelled). */
export const isEndedStatus = (status: string): boolean => (DEV_PROJECT_ENDED_STATUSES as readonly string[]).includes(status);

/**
 * Resolves the organization and contact links, as on contracts: an explicit id must reference an existing record
 * (whose name then wins); otherwise the typed organization name links to the live organization of that name, and the
 * contact name to a live contact of that organization.
 */
async function resolveLinks(tx: TransactionClient, input: DevProjectInput, previous?: { organizationId: string | null; contactId: string | null }): Promise<DevProjectLinks> {
    let organization: DevProjectLink;
    if (input.organizationId) {
        const org = await tx.organization.findUnique({ where: { id: input.organizationId }, select: { id: true, organizationName: true, isDeleted: true } });
        assertReference(org, input.organizationId, previous?.organizationId, 'organization', 'organizationName');
        organization = { id: org.id, name: org.organizationName };
    } else {
        const org = await findOrganizationByName(tx, input.organizationName);
        organization = org ? { id: org.id, name: org.organizationName } : { id: null, name: input.organizationName };
    }

    let contact: DevProjectLink;
    const contactSelect = { id: true, name: true, isDeleted: true } as const;
    if (input.contactId) {
        const found = await tx.contact.findUnique({ where: { id: input.contactId }, select: contactSelect });
        assertReference(found, input.contactId, previous?.contactId, 'contact', 'contact');
        contact = { id: found.id, name: found.name };
    } else if (organization.id) {
        const found = await tx.contact.findFirst({ where: { name: input.contact, organizationId: organization.id, isDeleted: false }, select: contactSelect });
        contact = found ? { id: found.id, name: found.name } : { id: null, name: input.contact };
    } else {
        // Without an organization a contact name is too ambiguous to link.
        contact = { id: null, name: input.contact };
    }
    return { organization, contact };
}

/**
 * Writes the requirement checklist as sent: lines with an id keep their status and take the new text and position,
 * new lines start Open, and lines left out are removed.
 */
async function syncRequirements(tx: TransactionClient, projectId: string, lines: DevProjectInput['requirements'], user: AuthUser): Promise<void> {
    const existing = await tx.developmentProjectRequirement.findMany({ where: { projectId }, select: { id: true, text: true, sortOrder: true } });
    const byId = new Map(existing.map((r) => [r.id, r]));
    const kept = new Set<string>();
    for (const [index, line] of lines.entries()) {
        const sortOrder = (index + 1) * 10;
        const current = line.id ? byId.get(line.id) : undefined;
        if (line.id && !current) {
            throw HttpError.badRequest('A requirement line was removed by someone else. Reload the project and try again.', [
                { message: 'This requirement line no longer exists.', path: ['requirements', String(index)] },
            ]);
        }
        if (current) {
            kept.add(current.id);
            if (current.text !== line.text || current.sortOrder !== sortOrder) {
                await tx.developmentProjectRequirement.update({ where: { id: current.id }, data: { text: line.text, sortOrder } });
            }
        } else {
            await tx.developmentProjectRequirement.create({ data: { projectId, text: line.text, sortOrder, createdBy: user.username } });
        }
    }
    const removed = existing.filter((r) => !kept.has(r.id)).map((r) => r.id);
    if (removed.length) await tx.developmentProjectRequirement.deleteMany({ where: { id: { in: removed } } });
}

/** Links the files of each file field as sent: new uploads are checked and linked, files left out are unlinked. */
async function syncFiles(tx: TransactionClient, projectId: string, input: DevProjectInput, user: AuthUser): Promise<void> {
    const existing = await tx.developmentProjectFile.findMany({ where: { projectId }, select: { id: true, fileId: true, category: true } });
    for (const field of PROJECT_FILE_FIELDS) {
        const wanted = input[field.key];
        const current = existing.filter((f) => f.category === field.category);
        const currentIds = new Set(current.map((f) => f.fileId));
        const unlinked = current.filter((f) => !wanted.includes(f.fileId)).map((f) => f.id);
        if (unlinked.length) await tx.developmentProjectFile.deleteMany({ where: { id: { in: unlinked } } });
        for (const fileId of wanted) {
            if (currentIds.has(fileId)) continue;
            await assertRecordFile(tx, 'development-projects', fileId, field.key);
            // A file already linked under another form field moves to this one (versions and Close Project keep theirs).
            await tx.developmentProjectFile.deleteMany({ where: { projectId, fileId, versionId: null, category: { in: PROJECT_FILE_FIELDS.map((f) => f.category) } } });
            await tx.developmentProjectFile.create({ data: { projectId, fileId, category: field.category, createdBy: user.username } });
        }
    }
}

async function readProject(tx: TransactionClient, id: string): Promise<DevProjectDto> {
    return toDevProjectDto(await tx.developmentProject.findUniqueOrThrow({ where: { id }, include: DEV_PROJECT_INCLUDE }));
}

/** Inserts a project inside the caller's transaction; cache invalidation is the caller's job. */
export async function createDevProjectRecord(tx: TransactionClient, input: DevProjectInput, user: AuthUser): Promise<DevProjectDto> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock.
    const projectNumber = await generateEntityCode(tx, DEV_PROJECT_CODE_PREFIX);
    const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { actor: user })) ?? user.username;
    const links = await resolveLinks(tx, input);
    const row = await tx.developmentProject.create({
        data: { ...toDevProjectData({ ...input, assignedTo }, links), projectNumber, status: DEV_PROJECT_START_STATUS, createdBy: user.username },
        select: { id: true },
    });
    await syncRequirements(tx, row.id, input.requirements, user);
    await syncFiles(tx, row.id, input, user);
    const dto = await readProject(tx, row.id);
    await auditService.record(tx, { entityType: 'DevelopmentProject', entityId: row.id, action: 'CREATE', changedBy: user.username, changes: devProjectAuditSnapshot(dto) });
    return dto;
}

/** Whether a role's stored permissions give Development Projects' Send versions right. */
function sendsVersions(permissionsJson: string): boolean {
    let parsed: unknown = {};
    try {
        parsed = JSON.parse(permissionsJson);
    } catch {
        return false;
    }
    return levelOf(normalizePermissions(parsed), 'development-projects', 'develop') === 'all';
}

export interface DeveloperOption {
    username: string;
    fullName: string;
}

export const devProjectService = {
    /**
     * Who the Developer picker offers: the active users whose role (Admin › Roles) has Development Projects' Send
     * versions right, by name. Super Admin's automatic full access doesn't count. `everyone` is true when no role
     * gives it to anyone yet, and the list holds every active user instead.
     */
    async developers(): Promise<{ developers: DeveloperOption[]; everyone: boolean }> {
        const [roles, users] = await Promise.all([
            prisma.role.findMany({ select: { name: true, permissionsJson: true } }),
            prisma.user.findMany({
                where: { isActive: true, isGroupUser: false },
                select: { username: true, fullName: true, role: true },
                orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
            }),
        ]);
        const developerRoles = new Set(roles.filter((r) => !isSuperAdminRole(r.name) && sendsVersions(r.permissionsJson)).map((r) => normalizeRole(r.name)));
        const developers = users.filter((u) => developerRoles.has(normalizeRole(u.role)));
        const list = developers.length ? developers : users;
        return { developers: list.map((u) => ({ username: u.username, fullName: u.fullName || u.username })), everyone: developers.length === 0 };
    },

    /**
     * List rows for the given ids, in no particular order and regardless of row-level access: global search shows
     * every matching record to every user.
     */
    async listByIds(ids: string[]): Promise<DevProjectDto[]> {
        if (ids.length === 0) return [];
        const rows = await prisma.developmentProject.findMany({ where: { id: { in: ids }, isDeleted: false }, include: DEV_PROJECT_INCLUDE });
        return rows.map(toDevProjectDto);
    },

    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<DevProjectDto>> {
        const page = parsePagination(query, DEV_PROJECT_SORT_FIELDS);
        const filters = devProjectListQuerySchema.parse(query ?? {});

        const and: Prisma.DevelopmentProjectWhereInput[] = [{ isDeleted: false }, buildAccessScopeWhere(user, 'assignedTo', 'development-projects', 'view')];
        if (filters.status?.length) and.push({ status: { in: filters.status } });
        if (filters.excludeStatus?.length) and.push({ status: { notIn: filters.excludeStatus } });
        if (filters.organizationId) and.push({ organizationId: filters.organizationId });
        if (filters.contactId) and.push({ contactId: filters.contactId });
        if (filters.assignedTo) and.push({ assignedTo: filters.assignedTo });
        if (filters.mine) and.push({ OR: [{ assignedTo: user.username }, { createdBy: user.username }] });
        if (filters.createdWithinDays) and.push({ createdAt: { gte: daysAgo(filters.createdWithinDays) } });
        if (page.search) {
            const code = codeSearchPrefix(page.search, DEV_PROJECT_CODE_PREFIX);
            if (code) and.push({ projectNumber: { startsWith: code } });
            else {
                and.push({
                    OR: [
                        { projectNumber: { contains: page.search } },
                        { organizationName: { contains: page.search } },
                        { contact: { contains: page.search } },
                        { tallySerialNo: { contains: page.search } },
                        { assignedTo: { contains: page.search } },
                    ],
                });
            }
        }
        const where: Prisma.DevelopmentProjectWhereInput = { AND: and };
        const [total, rows] = await Promise.all([
            prisma.developmentProject.count({ where }),
            prisma.developmentProject.findMany({ where, include: DEV_PROJECT_INCLUDE, orderBy: [page.orderBy, { id: 'asc' }], skip: page.skip, take: page.take }),
        ]);
        return { data: rows.map(toDevProjectDto), total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<DevProjectDto> {
        const row = await prisma.developmentProject.findFirst({ where: { id, isDeleted: false }, include: DEV_PROJECT_INCLUDE });
        if (!row) throw notFound();
        assertRecordAccess(user, row, 'development-projects', 'view');
        return toDevProjectDto(row);
    },

    async create(body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const input = devProjectInputSchema.parse(body);
        input.customFields = await validateModulePayload('development-projects', asPayload(body), input.customFields);
        assertNotInPast(devProjectPastChecks(input));
        const created = await runInTransaction((tx) => createDevProjectRecord(tx, input, user));
        await cacheService.invalidateEntityCaches('development-projects');
        await announceDevProject(created.id, { type: 'created' }, user.username);
        return created;
    },

    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<DevProjectDto> {
        const fieldConfig = await loadModuleFieldConfig('development-projects');
        const updated = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'developmentProject', [id]);
            const existing = await tx.developmentProject.findFirst({ where: { id, isDeleted: false }, include: DEV_PROJECT_INCLUDE });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'development-projects', 'edit');
            if (isEndedStatus(existing.status)) {
                throw HttpError.conflict(`This project is ${existing.status === 'Cancelled' ? 'cancelled' : 'closed'}, so it can't be changed.`);
            }

            const before = toDevProjectDto(existing);
            // Files and requirement lines are sent as ids / { id, text }, like the form holds them.
            const merged: Record<string, unknown> = {
                ...before,
                requirements: before.requirements.map((r) => ({ id: r.id, text: r.text })),
                ...Object.fromEntries(PROJECT_FILE_FIELDS.map((f) => [f.key, before[f.key].map((file) => file.id)])),
                ...patch,
            };
            const renames = (key: 'organizationName' | 'contact') => key in patch && String(patch[key] ?? '').trim().toLowerCase() !== before[key].trim().toLowerCase();
            // Retyping a name without picking a record means "re-link by name", not "keep the old id".
            if (renames('organizationName') && !('organizationId' in patch)) delete merged.organizationId;
            if (renames('contact') && !('contactId' in patch)) delete merged.contactId;
            // A Tally Serial Number saved before the 9-digit rule is kept until someone edits that field.
            const keepLegacyTallySerial = !('tallySerialNo' in patch) && tallySerialIssue(before.tallySerialNo) !== null;
            if (keepLegacyTallySerial) delete merged.tallySerialNo;
            const input = devProjectInputSchema.parse(merged);
            if (keepLegacyTallySerial) input.tallySerialNo = before.tallySerialNo;
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
            });
            assertNotInPast(devProjectPastChecks(input, before));

            const links = await resolveLinks(tx, input, existing);
            const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, actor: user })) ?? existing.assignedTo;
            await tx.developmentProject.update({ where: { id }, data: { ...toDevProjectData({ ...input, assignedTo }, links), updatedBy: user.username } });
            await syncRequirements(tx, id, input.requirements, user);
            await syncFiles(tx, id, input, user);
            const after = await readProject(tx, id);
            const changes = diffRecords(devProjectAuditSnapshot(before), devProjectAuditSnapshot(after));
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'DevelopmentProject', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            return { before, after };
        });
        await cacheService.invalidateEntityCaches('development-projects');
        // The developer hears of a new assignment or changed requirements (the old developer of the hand-over).
        const { before, after } = updated;
        if (before.assignedTo !== after.assignedTo) {
            await announceDevProject(id, { type: 'developer_changed', at: after.updatedAt, from: before.assignedTo }, user.username);
        }
        if (requirementsChanged(before, after)) await announceDevProject(id, { type: 'requirements_changed', at: after.updatedAt }, user.username);
        return after;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'developmentProject', [id]);
            const existing = await tx.developmentProject.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'development-projects', 'delete');
            await tx.developmentProject.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'DevelopmentProject', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await cacheService.invalidateEntityCaches('development-projects');
    },

    /** Restore from Admin › Audit Log or the Recycle bin: brings back a deleted project. */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'developmentProject', [id]);
            assertDeletedRow(await tx.developmentProject.findUnique({ where: { id }, select: { isDeleted: true } }), 'DevelopmentProject');
            await tx.developmentProject.update({ where: { id }, data: restoreData(user) });
            await auditService.record(tx, { entityType: 'DevelopmentProject', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId });
        });
        await cacheService.invalidateEntityCaches('development-projects');
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'developmentProject', ids);
            const live = await tx.developmentProject.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'development-projects', 'delete');
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.developmentProject.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'DevelopmentProject' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });
        if (result.deleted > 0) await cacheService.invalidateEntityCaches('development-projects');
        return result;
    },
};

