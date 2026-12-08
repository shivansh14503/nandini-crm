import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { fromOptionalDateOnly } from '../../utils/mappers.js';
import { businessToday } from '../../validators/notInPast.js';
import { assertRecordFile } from '../files/recordFile.service.js';
import type { PermissionAction } from '../roles/permissions.js';
import { assertPermission, assertRecordAccess, canDo, isAdminUser } from '../shared/accessControl.js';
import { lockRecords, runInTransaction } from '../shared/transactions.js';
import {
    CLOSING_FILE_FIELDS,
    DEV_PROJECT_BEFORE_DEVELOPMENT,
    DEV_PROJECT_CLOSE_FROM,
    DEV_PROJECT_ENDED_STATUSES,
    DEV_PROJECT_PAUSED_STATUSES,
    DEV_PROJECT_REOPEN_TO,
    DEV_PROJECT_TESTING_STATUSES,
    TEST_FILE_CATEGORY,
    VERSION_FILE_FIELDS,
    type DevProjectStatus,
} from './devProject.constants.js';
import {
    DEV_PROJECT_INCLUDE,
    DEV_PROJECT_VERSION_INCLUDE,
    devProjectAuditSnapshot,
    toDevProjectCommentDto,
    toDevProjectDto,
    toDevProjectVersionDto,
    type DevProjectCommentDto,
    type DevProjectDto,
    type DevProjectVersionDto,
} from './devProject.mapper.js';
import {
    closeSchema,
    commentSchema,
    deploySchema,
    reasonSchema,
    sendVersionSchema,
    testVersionSchema,
    type CloseInput,
} from './devProject.loop.validator.js';
import { announceDevProject, type DevProjectEvent } from './devProject.notify.js';
import { devProjectTimeline, type DevProjectTimelineEntry } from './devProject.timeline.js';

/**
 * The version loop of a development project (Jira CRM-309, owner's answers Q8–Q12): the developer starts development,
 * asks questions and sends versions; Support tests them (Passed / Issues found), marks the final one deployed, and
 * can put the project On Hold or cancel it. Each action sets the status itself; the form never does.
 *
 * Rights (Admin › Roles): Send versions (`develop`) to start, send; Test & close (`test`) to test, deploy, hold,
 * resume and cancel; anyone who can open the project writes on its Discussion tab. Close Project and Reopen (CRM-311,
 * owner's answers Q16 / Q17): the project's creator or an admin (a role with the admin panel).
 */

const MODULE = 'development-projects';

const notFound = () => HttpError.notFound('Development project not found');
const conflict = (message: string) => HttpError.conflict(message);

const PROJECT_SELECT = { id: true, status: true, assignedTo: true, createdBy: true, statusBeforeHold: true } as const;
type ProjectHead = { id: string; status: string; assignedTo: string; createdBy: string; statusBeforeHold: string | null };

const isIn = (list: readonly string[], status: string) => list.includes(status);

/** Who may close and reopen a project: its creator or an admin (owner's answer Q16). */
const CREATOR_OR_ADMIN = 'creator';
type ActionRight = PermissionAction | typeof CREATOR_OR_ADMIN | null;

/** Whether the user created the project or is an admin (usernames compared case-blind). */
export function mayCloseProject(user: AuthUser, project: Pick<ProjectHead, 'createdBy'>): boolean {
    return isAdminUser(user) || project.createdBy.trim().toLowerCase() === user.username.trim().toLowerCase();
}

/**
 * Locks the project and checks the user may open it and has `right` (when given). A closed or cancelled project takes
 * no action (`allowEnded` lets Reopen through); `allowOnHold` lets Resume (and the Discussion tab) through while it is
 * On Hold.
 */
async function openForAction(tx: TransactionClient, id: string, user: AuthUser, right: ActionRight, allowOnHold = false, allowEnded = false): Promise<ProjectHead> {
    await lockRecords(tx, 'developmentProject', [id]);
    const project = await tx.developmentProject.findFirst({ where: { id, isDeleted: false }, select: PROJECT_SELECT });
    if (!project) throw notFound();
    assertRecordAccess(user, project, MODULE, 'view');
    if (right === CREATOR_OR_ADMIN) {
        if (!mayCloseProject(user, project)) throw HttpError.forbidden('Only the person who created this project, or an admin, can close or reopen it.');
    } else if (right) {
        assertPermission(user, MODULE, right);
    }
    if (isIn(DEV_PROJECT_ENDED_STATUSES, project.status) && !allowEnded) {
        throw conflict(`This project is ${project.status === 'Cancelled' ? 'cancelled' : 'closed'}, so nothing more can be done on it.`);
    }
    if (project.status === 'On Hold' && !allowOnHold) throw conflict('This project is On Hold. Resume it first.');
    return project;
}

const readProject = async (tx: TransactionClient, id: string): Promise<DevProjectDto> =>
    toDevProjectDto(await tx.developmentProject.findUniqueOrThrow({ where: { id }, include: DEV_PROJECT_INCLUDE }));

/** Runs an action that changes the project row, auditing what it changed (status, reasons, requirement lines …). */
async function changeProject(
    id: string,
    user: AuthUser,
    right: ActionRight,
    run: (tx: TransactionClient, project: ProjectHead) => Promise<void>,
    allowOnHold = false,
    allowEnded = false,
): Promise<DevProjectDto> {
    const after = await runInTransaction(async (tx) => {
        const project = await openForAction(tx, id, user, right, allowOnHold, allowEnded);
        const before = await readProject(tx, id);
        await run(tx, project);
        const updated = await readProject(tx, id);
        const changes = diffRecords(devProjectAuditSnapshot(before), devProjectAuditSnapshot(updated));
        if (Object.keys(changes).length > 0) {
            await auditService.record(tx, { entityType: 'DevelopmentProject', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
        }
        return updated;
    });
    await cacheService.invalidateEntityCaches(MODULE);
    return after;
}

const setStatus = (tx: TransactionClient, id: string, status: DevProjectStatus, user: AuthUser, extra: Record<string, unknown> = {}) =>
    tx.developmentProject.update({ where: { id }, data: { status, updatedBy: user.username, ...extra } });

/** Links uploaded files to a version (its own files, or Support's test files). A file can be on a project once. */
async function linkVersionFiles(tx: TransactionClient, projectId: string, versionId: string, category: string, fileIds: string[], field: string, user: AuthUser): Promise<void> {
    for (const fileId of fileIds) {
        await assertRecordFile(tx, MODULE, fileId, field);
        const taken = await tx.developmentProjectFile.findFirst({ where: { projectId, fileId }, select: { id: true } });
        if (taken) throw HttpError.badRequest('This file is already on the project. Upload it again.', [{ message: 'This file is already on the project. Upload it again.', path: [field] }]);
        await tx.developmentProjectFile.create({ data: { projectId, versionId, fileId, category, createdBy: user.username } });
    }
}

/** Replaces Close Project's files: each field holds the files sent (a version's TCP may be the Final TCP too). */
async function linkClosingFiles(tx: TransactionClient, projectId: string, input: CloseInput, user: AuthUser): Promise<void> {
    for (const field of CLOSING_FILE_FIELDS) {
        const wanted = input[field.key];
        await tx.developmentProjectFile.deleteMany({ where: { projectId, category: field.category, fileId: { notIn: wanted } } });
        const kept = new Set((await tx.developmentProjectFile.findMany({ where: { projectId, category: field.category }, select: { fileId: true } })).map((f) => f.fileId));
        for (const fileId of wanted) {
            if (kept.has(fileId)) continue;
            const onProject = await tx.developmentProjectFile.findFirst({ where: { projectId, fileId }, select: { id: true } });
            // A file already on the project (the passed version's TCP) needs no new upload check.
            if (!onProject) await assertRecordFile(tx, MODULE, fileId, field.key);
            await tx.developmentProjectFile.create({ data: { projectId, fileId, category: field.category, createdBy: user.username } });
        }
    }
}

/** The requirement lines each version number delivered, for the versions' DTOs. */
async function deliveredByVersion(projectId: string): Promise<Map<number, string[]>> {
    const lines = await prisma.developmentProjectRequirement.findMany({
        where: { projectId, deliveredInVersion: { not: null } },
        select: { id: true, deliveredInVersion: true },
        orderBy: { sortOrder: 'asc' },
    });
    const map = new Map<number, string[]>();
    for (const line of lines) map.set(line.deliveredInVersion!, [...(map.get(line.deliveredInVersion!) ?? []), line.id]);
    return map;
}

async function assertCanView(id: string, user: AuthUser): Promise<void> {
    const project = await prisma.developmentProject.findFirst({ where: { id, isDeleted: false }, select: PROJECT_SELECT });
    if (!project) throw notFound();
    assertRecordAccess(user, project, MODULE, 'view');
}

export const devProjectLoopService = {
    /** Versions, newest first, with their files and test results. */
    async versions(id: string, user: AuthUser): Promise<DevProjectVersionDto[]> {
        await assertCanView(id, user);
        const [rows, delivered] = await Promise.all([
            prisma.developmentProjectVersion.findMany({ where: { projectId: id }, include: DEV_PROJECT_VERSION_INCLUDE, orderBy: { versionNumber: 'desc' } }),
            deliveredByVersion(id),
        ]);
        return rows.map((row) => toDevProjectVersionDto(row, delivered));
    },

    /** The Discussion tab, oldest first. */
    async comments(id: string, user: AuthUser): Promise<DevProjectCommentDto[]> {
        await assertCanView(id, user);
        const rows = await prisma.developmentProjectComment.findMany({ where: { projectId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
        return rows.map(toDevProjectCommentDto);
    },

    /** The Timeline tab: every step, newest first (CRM-311). */
    async timeline(id: string, user: AuthUser): Promise<DevProjectTimelineEntry[]> {
        await assertCanView(id, user);
        return devProjectTimeline(id);
    },

    /** Developer: Start development (from Project Created or Requirement Verification). */
    startDevelopment(id: string, user: AuthUser): Promise<DevProjectDto> {
        return changeProject(id, user, 'develop', async (tx, project) => {
            if (!isIn(DEV_PROJECT_BEFORE_DEVELOPMENT, project.status)) throw conflict(`Development has already started (the project is ${project.status}).`);
            await setStatus(tx, id, 'Development Started', user);
        });
    },

    /**
     * Developer: a new version. A version still waiting for its test becomes Replaced and the lines it delivered go back
     * to Open; the lines this one ticks become Delivered in it. Status: Testing In Progress, or Final Testing for the
     * final version.
     */
    async sendVersion(id: string, body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const input = sendVersionSchema.parse(body);
        let sent: DevProjectEvent | undefined;
        const project = await changeProject(id, user, 'develop', async (tx) => {
            const lines = await tx.developmentProjectRequirement.findMany({ where: { projectId: id }, select: { id: true, status: true } });
            const byId = new Map(lines.map((l) => [l.id, l]));
            for (const lineId of input.requirementIds) {
                const line = byId.get(lineId);
                if (!line) throw HttpError.badRequest('A requirement line was removed. Reload the project and try again.', [{ message: 'This requirement line no longer exists.', path: ['requirementIds'] }]);
                if (line.status === 'Done') throw HttpError.badRequest('A ticked requirement line is already Done.', [{ message: 'This requirement line is already Done.', path: ['requirementIds'] }]);
            }

            const waiting = await tx.developmentProjectVersion.findMany({ where: { projectId: id, result: 'Waiting' }, select: { id: true, versionNumber: true } });
            if (waiting.length) {
                await tx.developmentProjectVersion.updateMany({ where: { id: { in: waiting.map((v) => v.id) } }, data: { result: 'Replaced' } });
                await tx.developmentProjectRequirement.updateMany({
                    where: { projectId: id, status: 'Delivered', deliveredInVersion: { in: waiting.map((v) => v.versionNumber) } },
                    data: { status: 'Open', deliveredInVersion: null },
                });
            }

            const last = await tx.developmentProjectVersion.aggregate({ where: { projectId: id }, _max: { versionNumber: true } });
            const versionNumber = (last._max.versionNumber ?? 0) + 1;
            const version = await tx.developmentProjectVersion.create({
                data: { projectId: id, versionNumber, comment: input.comment, isFinal: input.isFinal, createdBy: user.username },
                select: { id: true },
            });
            for (const field of VERSION_FILE_FIELDS) await linkVersionFiles(tx, id, version.id, field.category, input[field.key], field.key, user);
            if (input.requirementIds.length) {
                await tx.developmentProjectRequirement.updateMany({ where: { id: { in: input.requirementIds } }, data: { status: 'Delivered', deliveredInVersion: versionNumber } });
            }
            await setStatus(tx, id, input.isFinal ? 'Final Testing' : 'Testing In Progress', user);
            sent = { type: 'version_sent', versionId: version.id, versionNumber, isFinal: input.isFinal, comment: input.comment };
        });
        if (sent) await announceDevProject(id, sent, user.username);
        return project;
    },

    /**
     * Support: the test result of the version waiting for it. Passed makes its lines Done and moves the project on
     * (Ready for Deployment after the final version, else Development Started); Issues found sends its lines back to
     * Open and the project to Rework In Progress.
     */
    async testVersion(id: string, versionId: string, body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const input = testVersionSchema.parse(body);
        let tested: DevProjectEvent | undefined;
        const updated = await changeProject(id, user, 'test', async (tx, project) => {
            const version = await tx.developmentProjectVersion.findFirst({ where: { id: versionId, projectId: id }, select: { id: true, versionNumber: true, isFinal: true, result: true } });
            if (!version) throw HttpError.notFound('Version not found');
            if (version.result !== 'Waiting') throw conflict(`Version ${version.versionNumber} is already ${version.result === 'Replaced' ? 'replaced by a newer version' : 'tested'}.`);
            if (!isIn(DEV_PROJECT_TESTING_STATUSES, project.status)) throw conflict(`The project is ${project.status}, not waiting for a test.`);

            await tx.developmentProjectVersion.update({
                where: { id: version.id },
                data: { result: input.result, testNotes: input.notes ?? null, testedBy: user.username, testedAt: new Date() },
            });
            await linkVersionFiles(tx, id, version.id, TEST_FILE_CATEGORY, input.files, 'files', user);
            const delivered = { projectId: id, status: 'Delivered', deliveredInVersion: version.versionNumber };
            if (input.result === 'Passed') {
                await tx.developmentProjectRequirement.updateMany({ where: delivered, data: { status: 'Done' } });
                await setStatus(tx, id, version.isFinal ? 'Ready for Deployment' : 'Development Started', user);
            } else {
                await tx.developmentProjectRequirement.updateMany({ where: delivered, data: { status: 'Open', deliveredInVersion: null } });
                await setStatus(tx, id, 'Rework In Progress', user);
            }
            tested = { type: 'tested', versionId: version.id, versionNumber: version.versionNumber, result: input.result, notes: input.notes ?? '' };
        });
        if (tested) await announceDevProject(id, tested, user.username);
        return updated;
    },

    /**
     * A message on the Discussion tab (anyone who can open the project). A reply to a question by someone else answers
     * it; a question from someone with Send versions before development starts moves the project to Requirement
     * Verification.
     */
    async addComment(id: string, body: unknown, user: AuthUser): Promise<DevProjectCommentDto> {
        const input = commentSchema.parse(body);
        let created: DevProjectCommentDto | undefined;
        let event: DevProjectEvent | undefined;
        await changeProject(
            id,
            user,
            null,
            async (tx, project) => {
                const isQuestion = input.isQuestion && !input.replyToId;
                let answers: string | undefined;
                if (input.replyToId) {
                    const question = await tx.developmentProjectComment.findFirst({ where: { id: input.replyToId, projectId: id }, select: { id: true, isQuestion: true, createdBy: true, answeredAt: true } });
                    if (!question) throw HttpError.badRequest('The message you are replying to was not found.', [{ message: 'The message you are replying to was not found.', path: ['replyToId'] }]);
                    if (question.isQuestion && !question.answeredAt && question.createdBy !== user.username) {
                        await tx.developmentProjectComment.update({ where: { id: question.id }, data: { answeredAt: new Date(), answeredBy: user.username } });
                        answers = question.createdBy;
                    }
                }
                const row = await tx.developmentProjectComment.create({
                    data: { projectId: id, body: input.body, isQuestion, replyToId: input.replyToId ?? null, createdBy: user.username },
                });
                created = toDevProjectCommentDto(row);
                if (isQuestion) event = { type: 'question', commentId: row.id, body: input.body };
                else if (answers) event = { type: 'answered', commentId: row.id, to: answers, body: input.body };
                if (isQuestion && project.status === 'Project Created' && canDo(user, MODULE, 'develop')) {
                    await setStatus(tx, id, 'Requirement Verification', user);
                }
            },
            true,
        );
        if (event) await announceDevProject(id, event, user.username);
        return created!;
    },

    /** Support: Mark deployed (from Ready for Deployment), with the day it went live (today by default) and notes. */
    deploy(id: string, body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const input = deploySchema.parse(body);
        const today = businessToday();
        const deployedOn = input.deployedOn ?? today;
        if (deployedOn > today) throw HttpError.badRequest('Deployed On cannot be in the future.', [{ message: 'Deployed On cannot be in the future.', path: ['deployedOn'] }]);
        return changeProject(id, user, 'test', async (tx, project) => {
            if (project.status !== 'Ready for Deployment') throw conflict('Only a project Ready for Deployment (its final version passed) can be marked deployed.');
            await setStatus(tx, id, 'Deployed', user, { deployedOn: fromOptionalDateOnly(deployedOn), deploymentNotes: input.notes ?? null });
        });
    },

    /** Support: On Hold, with a reason; Resume returns to the status it had. */
    async hold(id: string, body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const { reason } = reasonSchema.parse(body);
        const project = await changeProject(id, user, 'test', async (tx, current) => {
            await setStatus(tx, id, 'On Hold', user, { statusReason: reason, statusBeforeHold: current.status });
        });
        await announceDevProject(id, { type: 'on_hold', at: project.updatedAt, reason }, user.username);
        return project;
    },

    async resume(id: string, user: AuthUser): Promise<DevProjectDto> {
        const resumed = await changeProject(
            id,
            user,
            'test',
            async (tx, project) => {
                if (project.status !== 'On Hold') throw conflict('This project is not On Hold.');
                const back = project.statusBeforeHold && !isIn(DEV_PROJECT_PAUSED_STATUSES, project.statusBeforeHold) ? project.statusBeforeHold : 'Development Started';
                await setStatus(tx, id, back as DevProjectStatus, user, { statusReason: null, statusBeforeHold: null });
            },
            true,
        );
        await announceDevProject(id, { type: 'resumed', at: resumed.updatedAt }, user.username);
        return resumed;
    },

    /** Support: Cancel the project, with a reason. A cancelled project is read only. */
    async cancel(id: string, body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const { reason } = reasonSchema.parse(body);
        const cancelled = await changeProject(
            id,
            user,
            'test',
            async (tx) => {
                await setStatus(tx, id, 'Cancelled', user, { statusReason: reason, statusBeforeHold: null });
            },
            true,
        );
        await announceDevProject(id, { type: 'cancelled', at: cancelled.updatedAt, reason }, user.username);
        return cancelled;
    },

    /**
     * The creator or an admin: Close Project from Deployed, with the Closure Date (never in the future), the Final
     * Developed Customization List, Final Remarks and the three mandatory files. The project becomes read only.
     */
    async close(id: string, body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const input = closeSchema.parse(body);
        if (input.closureDate > businessToday()) {
            throw HttpError.badRequest('Closure Date cannot be in the future.', [{ message: 'Closure Date cannot be in the future.', path: ['closureDate'] }]);
        }
        const closed = await changeProject(id, user, CREATOR_OR_ADMIN, async (tx, project) => {
            if (project.status !== DEV_PROJECT_CLOSE_FROM) throw conflict('Only a Deployed project can be closed. Mark it deployed first.');
            await linkClosingFiles(tx, id, input, user);
            await setStatus(tx, id, 'Project Closed', user, {
                closureDate: fromOptionalDateOnly(input.closureDate),
                finalCustomizationList: input.finalCustomizationList,
                finalRemarks: input.finalRemarks,
            });
        });
        await announceDevProject(id, { type: 'closed', at: closed.updatedAt }, user.username);
        return closed;
    },

    /** The creator or an admin: Reopen a closed project with a reason; it goes back to Rework In Progress. */
    async reopen(id: string, body: unknown, user: AuthUser): Promise<DevProjectDto> {
        const { reason } = reasonSchema.parse(body);
        const reopened = await changeProject(
            id,
            user,
            CREATOR_OR_ADMIN,
            async (tx, project) => {
                if (project.status !== 'Project Closed') throw conflict(project.status === 'Cancelled' ? 'A cancelled project cannot be reopened.' : 'This project is not closed.');
                await setStatus(tx, id, DEV_PROJECT_REOPEN_TO, user, { reopenReason: reason });
            },
            false,
            true,
        );
        await announceDevProject(id, { type: 'reopened', at: reopened.updatedAt, reason }, user.username);
        return reopened;
    },
};
