import { prisma } from '../../config/prisma.js';
import { APPROVAL_STATUS_FIELD, APPROVAL_STATUS_LABEL, APPROVAL_STATUS_VALUES, isApprovalModule } from '../approvals/approval.constants.js';
import { SYSTEM_USER, WORKFLOW_USER } from '../audit/auditUsers.js';
import { isOpenAt } from '../business-hours/businessTime.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { conditionFieldsFor, conditionRecord } from '../conditions/conditionFields.js';
import { isConditionGroup, type ConditionField, type ConditionGroup } from '../conditions/core/conditions.js';
import { DEV_PROJECT_STATUSES } from '../development-projects/devProject.constants.js';
import { MERGE_RELATIONS } from '../merge-fields/core/mergeFields.js';
import { CLOSED_WON_AT_FIELD, CLOSED_WON_AT_LABEL } from '../opportunities/opportunity.closedWon.js';
import { normalizeRole } from '../roles/roleDefaults.js';
import { WORKFLOW_MODULES, type WorkflowModule } from './workflow.constants.js';
import { parseChain } from './workflow.core.js';

/**
 * What a workflow condition can test besides the record's own fields (CRM-631):
 * - **the change**: who made it, their role, whether it was the owner, how it was made, and whether it happened in
 *   business hours (`run.*` fields);
 * - **related records**: the fields of the record's organization, contact or opportunity (`<relation>.<field>`, the
 *   merge fields' relations).
 * Both are read only when a rule's conditions name them. A date or scheduled run has no change: its `run.*` values
 * are empty, except business hours.
 */

/** The `run.*` field keys. */
export const RUN_FIELDS = {
    changedBy: 'run.changedBy',
    changedByRole: 'run.changedByRole',
    changedByOwner: 'run.changedByOwner',
    changedThrough: 'run.changedThrough',
    businessHours: 'run.businessHours',
} as const;

/** How a change was made, from the record event's audit source (UI, IMPORT, API, JOB) and request id. */
export const CHANGE_CHANNELS = [
    { value: 'form', label: 'A form or drawer in the CRM' },
    { value: 'import', label: 'An import' },
    { value: 'api', label: 'The API or a web form' },
    { value: 'workflow', label: 'Another workflow rule' },
    { value: 'background', label: 'A background job (mass update, IndiaMART, email to ticket, SLA…)' },
] as const;
export type ChangeChannel = (typeof CHANGE_CHANNELS)[number]['value'];

const YES_NO = [
    { value: 'Yes', label: 'Yes' },
    { value: 'No', label: 'No' },
];

/** Whether a field key is a `run.*` or related record field (neither can be watched, picked by a date rule or tested in SQL). Pure. */
export const isExtraField = (key: string): boolean => key.includes('.');

/** The relations a module's conditions can reach: those whose module a workflow can read. Pure. */
export const conditionRelations = (module: WorkflowModule) =>
    (MERGE_RELATIONS[module] ?? []).filter((rel) => (WORKFLOW_MODULES as readonly string[]).includes(rel.module));

/** The `run.*` fields of the editor. Pure. */
export function runConditionFields(users: readonly { value: string; label: string }[], roles: readonly string[], hasOwner: boolean): ConditionField[] {
    const actors = [...users, { value: WORKFLOW_USER, label: 'Workflows' }, { value: SYSTEM_USER, label: 'System' }];
    return [
        { key: RUN_FIELDS.changedBy, label: 'Change › Made by', kind: 'options', options: actors },
        { key: RUN_FIELDS.changedByRole, label: 'Change › Made by role', kind: 'options', options: roles.map((r) => ({ value: r, label: r })) },
        ...(hasOwner ? [{ key: RUN_FIELDS.changedByOwner, label: 'Change › Made by the owner', kind: 'options' as const, options: YES_NO }] : []),
        { key: RUN_FIELDS.changedThrough, label: 'Change › Made through', kind: 'options', options: CHANGE_CHANNELS.map((c) => ({ value: c.value, label: c.label })) },
        { key: RUN_FIELDS.businessHours, label: 'Change › Inside business hours', kind: 'options', options: YES_NO },
    ];
}

/** A related module's fields under its relation (`organization.industry`, "Organization › Industry"). Pure. */
export const relatedConditionFields = (relationKey: string, relationLabel: string, fields: readonly ConditionField[]): ConditionField[] =>
    fields.map((f) => ({ ...f, key: `${relationKey}.${f.key}`, label: `${relationLabel} › ${f.label}` }));

/**
 * Fields a module's records carry besides its Form Builder fields: a development project's Status (CRM-638), which its
 * own steps move (not the form), tested on the record (event and date rules), not by the list engine; an opportunity's
 * Closed Won On (CRM-671) and the Approval Status of an approval module's record (CRM-652), which the list engine can
 * also pick by. Pure.
 */
export function moduleOwnExtraFields(module: WorkflowModule): ConditionField[] {
    const fields: ConditionField[] = [];
    if (module === 'development-projects') fields.push({ key: 'status', label: 'Status', kind: 'options', options: DEV_PROJECT_STATUSES.map((s) => ({ value: s, label: s })) });
    if (module === 'opportunities') fields.push({ key: CLOSED_WON_AT_FIELD, label: CLOSED_WON_AT_LABEL, kind: 'date' });
    if (isApprovalModule(module)) fields.push({ key: APPROVAL_STATUS_FIELD, label: APPROVAL_STATUS_LABEL, kind: 'options', options: APPROVAL_STATUS_VALUES.map((s) => ({ value: s, label: s })) });
    return fields;
}

/** Every field a module's workflow conditions can test: its own, its related records', then the change's. */
export async function workflowConditionFields(module: WorkflowModule, hasOwner: boolean): Promise<ConditionField[]> {
    const relations = conditionRelations(module);
    const [own, related, users, roles] = await Promise.all([
        conditionFieldsFor(module),
        Promise.all(relations.map((rel) => conditionFieldsFor(rel.module as WorkflowModule))),
        prisma.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { username: true, fullName: true }, orderBy: { fullName: 'asc' } }),
        prisma.role.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
    ]);
    return [
        ...own,
        ...moduleOwnExtraFields(module).filter((f) => !own.some((o) => o.key === f.key)),
        ...relations.flatMap((rel, i) => relatedConditionFields(rel.key, rel.label, related[i])),
        ...runConditionFields(
            users.map((u) => ({ value: u.username, label: u.fullName.trim() || u.username })),
            roles.map((r) => r.name),
            hasOwner,
        ),
    ];
}

/** Field keys a condition tree names. Pure. */
export function conditionKeys(group: ConditionGroup): Set<string> {
    const keys = new Set<string>();
    const walk = (g: ConditionGroup) => g.conditions.forEach((c) => (isConditionGroup(c) ? walk(c) : keys.add(c.field)));
    walk(group);
    return keys;
}

/** The change behind a run, as a record event tells it. */
export interface RunChange {
    actor: string;
    /** UI | IMPORT | API | JOB (the audit source). */
    source: string | null;
    requestId: string | null;
}

/** How a change was made. Pure. */
export function changeChannelOf(change: RunChange): ChangeChannel {
    if (parseChain(change.requestId) || change.actor.toLowerCase() === WORKFLOW_USER) return 'workflow';
    switch (change.source) {
        case 'UI':
            return 'form';
        case 'IMPORT':
            return 'import';
        case 'API':
            return 'api';
        default:
            return 'background';
    }
}

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');

/**
 * The extra values a rule's conditions read: `run.*` and related record fields, only those `keys` names. `load` reads a
 * related record (null when it is gone). Shared by every rule of one event or record.
 */
export async function conditionExtras(input: {
    module: WorkflowModule;
    record: Record<string, unknown>;
    keys: ReadonlySet<string>;
    change: RunChange | null;
    now: Date;
    load: (module: WorkflowModule, id: string) => Promise<Record<string, unknown> | null>;
}): Promise<Record<string, unknown>> {
    const { keys, change, record } = input;
    const out: Record<string, unknown> = {};
    const wants = (prefix: string) => [...keys].some((k) => k.startsWith(prefix));
    if (wants('run.')) {
        out[RUN_FIELDS.changedBy] = change?.actor ?? null;
        out[RUN_FIELDS.changedThrough] = change ? changeChannelOf(change) : null;
        out[RUN_FIELDS.changedByOwner] = change ? yesNo(typeof record.assignedTo === 'string' && record.assignedTo.toLowerCase() === change.actor.toLowerCase()) : null;
        if (keys.has(RUN_FIELDS.changedByRole)) {
            const user = change ? await prisma.user.findUnique({ where: { username: change.actor }, select: { role: true } }) : null;
            const roles = user ? await prisma.role.findMany({ select: { name: true } }) : [];
            out[RUN_FIELDS.changedByRole] = user ? (roles.find((r) => normalizeRole(r.name) === normalizeRole(user.role))?.name ?? user.role) : null;
        }
        if (keys.has(RUN_FIELDS.businessHours)) out[RUN_FIELDS.businessHours] = yesNo(isOpenAt(await businessCalendar(input.now), input.now));
    }
    for (const rel of conditionRelations(input.module)) {
        if (!wants(`${rel.key}.`)) continue;
        const id = record[rel.idField];
        const related = typeof id === 'string' && id ? await input.load(rel.module as WorkflowModule, id) : null;
        if (!related) continue;
        const creator = typeof related.createdBy === 'string' ? related.createdBy : '';
        Object.assign(out, flattenRelated(rel.key, conditionRecord(related, creator, input.now)));
    }
    return out;
}

/** A related record's values under its relation, custom fields included (`organization.po_number`). Pure. */
export function flattenRelated(relationKey: string, related: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const custom = related.customFields && typeof related.customFields === 'object' ? (related.customFields as Record<string, unknown>) : {};
    for (const [key, value] of Object.entries(custom)) out[`${relationKey}.${key}`] = value;
    for (const [key, value] of Object.entries(related)) if (key !== 'customFields') out[`${relationKey}.${key}`] = value;
    return out;
}
