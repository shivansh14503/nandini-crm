import { prisma } from '../../config/prisma.js';
import { toIso } from '../../utils/mappers.js';
import type { RecordFileDto } from '../files/recordFile.dto.js';
import { VERSION_FILE_FIELDS } from './devProject.constants.js';
import { DEV_PROJECT_VERSION_INCLUDE, toDevProjectCommentDto, toDevProjectVersionDto, type DevProjectCommentDto, type DevProjectVersionDto } from './devProject.mapper.js';

/**
 * The Timeline tab of a development project (Jira CRM-311): every step in one list, newest first, with who did it,
 * when, and the files that went with it. Built from the project's audit trail (create, edits, requirement and
 * developer changes, every status move with its reason, closing), its versions (sent, tested) and its Discussion
 * messages. `buildDevProjectTimeline` is pure; `devProjectTimeline` reads the rows.
 */

export type DevProjectTimelineKind =
    | 'created'
    | 'edited'
    | 'requirements'
    | 'developer'
    | 'status'
    | 'started'
    | 'hold'
    | 'resumed'
    | 'cancelled'
    | 'deployed'
    | 'closed'
    | 'reopened'
    | 'deleted'
    | 'restored'
    | 'undone'
    | 'version_sent'
    | 'tested'
    | 'message';

/** `DevProjectTimelineEntry` in frontend-crm/src/types/developmentProject.types.ts. Empty values are '' or []. */
export interface DevProjectTimelineEntry {
    id: string;
    kind: DevProjectTimelineKind;
    /** ISO time and username of who did it. */
    at: string;
    by: string;
    /** The reason, comment, testing notes, remarks or message. */
    text: string;
    /** Status or developer before / after. */
    from: string;
    to: string;
    /** `YYYY-MM-DD`: Deployed On or the Closure Date. */
    day: string;
    /** edited / undone: the changed field keys (DTO keys; custom fields as `customFields`). */
    fields: string[];
    /** requirements: lines added and removed. */
    added: string[];
    removed: string[];
    /** version_sent / tested. */
    versionNumber: number | null;
    isFinal: boolean;
    result: string;
    /** message: a question (else a message, or a reply when `to` is 'reply'). */
    isQuestion: boolean;
    /** Files to open (versions and test results). */
    files: RecordFileDto[];
    /** Files known by name only (closing files from the audit trail). */
    fileNames: string[];
}

/** One audit row of the project (changes = the diff of an update, the snapshot of a create). */
export interface TimelineAuditRow {
    id: string;
    action: string;
    at: Date;
    by: string;
    changes: Record<string, unknown> | null;
}

const BEFORE_DEVELOPMENT = ['Project Created', 'Requirement Verification'];
const CLOSING_FILE_KEYS = ['userManualFiles', 'finalTcpFiles', 'finalSampleDataFiles'];
/** Keys a status move sets itself, so they are part of that step, not an edit. */
const STEP_KEYS = new Set([
    'status',
    'statusReason',
    'deployedOn',
    'deploymentNotes',
    'closureDate',
    'finalCustomizationList',
    'finalRemarks',
    'reopenReason',
    ...CLOSING_FILE_KEYS,
]);
/** Keys never shown as edits: computed, or shown as their own entry. */
const NOT_EDITS = new Set(['balanceDue', 'requirements', 'assignedTo', 'updatedAt', 'updatedBy', 'createdAt', 'createdBy', 'id', 'projectNumber']);

const blank = (at: Date | string, by: string, id: string, kind: DevProjectTimelineKind): DevProjectTimelineEntry => ({
    id,
    kind,
    at: typeof at === 'string' ? at : toIso(at),
    by,
    text: '',
    from: '',
    to: '',
    day: '',
    fields: [],
    added: [],
    removed: [],
    versionNumber: null,
    isFinal: false,
    result: '',
    isQuestion: false,
    files: [],
    fileNames: [],
});

type Diff = Record<string, { from?: unknown; to?: unknown }>;
const str = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));
const list = (value: unknown) => (Array.isArray(value) ? value.map(str).filter(Boolean) : []);

/** The entries one audit row stands for (an update can be a status move, a developer change and edits at once). */
function auditEntries(row: TimelineAuditRow): DevProjectTimelineEntry[] {
    const base = (kind: DevProjectTimelineKind, n = 0) => blank(row.at, row.by, `audit:${row.id}:${n}`, kind);
    switch (row.action) {
        case 'CREATE':
            return [base('created')];
        case 'DELETE':
            return [base('deleted')];
        case 'RESTORE':
            return [base('restored')];
        case 'REVERT':
            return [{ ...base('undone'), fields: Object.keys(row.changes ?? {}) }];
        case 'UPDATE':
            break;
        default:
            return [];
    }
    const diff = (row.changes ?? {}) as Diff;
    const out: DevProjectTimelineEntry[] = [];
    const push = (entry: DevProjectTimelineEntry) => out.push({ ...entry, id: `audit:${row.id}:${out.length}` });

    if (diff.status) {
        const from = str(diff.status.from);
        const to = str(diff.status.to);
        const move = { ...base('status'), from, to };
        if (to === 'Project Closed') {
            push({
                ...move,
                kind: 'closed',
                day: str(diff.closureDate?.to),
                text: str(diff.finalRemarks?.to),
                fileNames: CLOSING_FILE_KEYS.flatMap((key) => list(diff[key]?.to)),
            });
        } else if (from === 'Project Closed') {
            push({ ...move, kind: 'reopened', text: str(diff.reopenReason?.to) });
        } else if (to === 'On Hold') {
            push({ ...move, kind: 'hold', text: str(diff.statusReason?.to) });
        } else if (to === 'Cancelled') {
            push({ ...move, kind: 'cancelled', text: str(diff.statusReason?.to) });
        } else if (from === 'On Hold') {
            push({ ...move, kind: 'resumed' });
        } else if (to === 'Deployed') {
            push({ ...move, kind: 'deployed', day: str(diff.deployedOn?.to), text: str(diff.deploymentNotes?.to) });
        } else if (to === 'Development Started' && BEFORE_DEVELOPMENT.includes(from)) {
            push({ ...move, kind: 'started' });
        } else {
            push(move);
        }
    }
    if (diff.assignedTo) push({ ...base('developer'), from: str(diff.assignedTo.from), to: str(diff.assignedTo.to) });
    if (diff.requirements) {
        const before = list(diff.requirements.from);
        const after = list(diff.requirements.to);
        const added = after.filter((line) => !before.includes(line));
        const removed = before.filter((line) => !after.includes(line));
        // A reorder alone changes the list without adding or removing a line.
        push({ ...base('requirements'), added, removed });
    }
    const edited = Object.keys(diff).filter((key) => !STEP_KEYS.has(key) && !NOT_EDITS.has(key));
    if (edited.length) push({ ...base('edited'), fields: edited });
    return out;
}

const versionFiles = (version: DevProjectVersionDto): RecordFileDto[] => VERSION_FILE_FIELDS.flatMap((field) => version[field.key]);

/** Every step of the project, newest first (pure). */
export function buildDevProjectTimeline(audits: TimelineAuditRow[], versions: DevProjectVersionDto[], comments: DevProjectCommentDto[]): DevProjectTimelineEntry[] {
    const entries: DevProjectTimelineEntry[] = audits.flatMap(auditEntries);
    for (const version of versions) {
        entries.push({
            ...blank(version.createdAt, version.createdBy, `version:${version.id}`, 'version_sent'),
            text: version.comment,
            versionNumber: version.versionNumber,
            isFinal: version.isFinal,
            files: versionFiles(version),
        });
        if (version.testedAt) {
            entries.push({
                ...blank(version.testedAt, version.testedBy, `test:${version.id}`, 'tested'),
                text: version.testNotes,
                versionNumber: version.versionNumber,
                isFinal: version.isFinal,
                result: version.result,
                files: version.testFiles,
            });
        }
    }
    for (const comment of comments) {
        entries.push({
            ...blank(comment.createdAt, comment.createdBy, `message:${comment.id}`, 'message'),
            text: comment.body,
            isQuestion: comment.isQuestion,
            to: comment.replyToId ? 'reply' : '',
        });
    }
    // Newest first; a version (or test, message) written in the same moment as the status move it caused comes first.
    const rank = (entry: DevProjectTimelineEntry) => (entry.id.startsWith('audit:') ? 0 : 1);
    return entries.sort((a, b) => b.at.localeCompare(a.at) || rank(b) - rank(a) || b.id.localeCompare(a.id, undefined, { numeric: true }));
}

/** Audit rows the Timeline reads at most (newest first). */
export const TIMELINE_AUDIT_LIMIT = 500;

const parseChanges = (json: string | null): Record<string, unknown> | null => {
    if (!json) return null;
    try {
        const value: unknown = JSON.parse(json);
        return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
    } catch {
        return null;
    }
};

/** Reads the project's audit rows, versions and messages (the caller has checked the user may view the project). */
export async function devProjectTimeline(id: string): Promise<DevProjectTimelineEntry[]> {
    const [audits, versions, comments] = await Promise.all([
        prisma.auditLog.findMany({
            where: { entityType: 'DevelopmentProject', entityId: id },
            select: { id: true, action: true, createdAt: true, changedBy: true, changesJson: true },
            orderBy: { id: 'desc' },
            take: TIMELINE_AUDIT_LIMIT,
        }),
        prisma.developmentProjectVersion.findMany({ where: { projectId: id }, include: DEV_PROJECT_VERSION_INCLUDE, orderBy: { versionNumber: 'desc' } }),
        prisma.developmentProjectComment.findMany({ where: { projectId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    ]);
    // The timeline needs no delivered lines per version.
    const noLines = new Map<number, string[]>();
    return buildDevProjectTimeline(
        audits.map((row) => ({ id: String(row.id), action: row.action, at: row.createdAt, by: row.changedBy, changes: parseChanges(row.changesJson) })),
        versions.map((row) => toDevProjectVersionDto(row, noLines)),
        comments.map(toDevProjectCommentDto),
    );
}
