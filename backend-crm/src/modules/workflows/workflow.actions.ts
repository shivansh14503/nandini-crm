import { prisma } from '../../config/prisma.js';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { MAIL_DISABLED_MESSAGE, queueMail, type MailAttachment } from '../../services/mail.service.js';
import { addDays } from '../../utils/zonedTime.js';
import { businessToday } from '../../validators/notInPast.js';
import { addressSourceOf } from '../customer-emails/customerEmail.service.js';
import { ATTACHMENT_NAME_MAX, CUSTOMER_EMAIL_KIND, type CustomerEmailModule } from '../customer-emails/customerEmail.constants.js';
import { emailableAddresses, safeFileName, textToEmailHtml } from '../customer-emails/customerEmail.text.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { getMailConfig, readinessOf } from '../email/email.settings.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { massSettableFieldDefs, massValueLabel, sameMassValue } from '../mass-actions/massAction.fields.js';
import { MASS_MODULES } from '../mass-actions/massAction.modules.js';
import { MASS_RUNTIME } from '../mass-actions/massAction.registry.js';
import { describeError } from '../mass-actions/massAction.runner.js';
import { mergedCustomFields, withLeadStatus } from '../mass-actions/massUpdatePatch.js';
import { renderMergeText, type MergeCatalog, type MergeContext } from '../merge-fields/core/mergeFields.js';
import { mergeFieldsService } from '../merge-fields/mergeFields.service.js';
import { notify } from '../notifications/notification.producer.js';
import { normalizeRole } from '../roles/roleDefaults.js';
import { WORKFLOW_ACTOR, type WorkflowModule } from './workflow.constants.js';
import type { ActionResult, NotifyAction, WorkflowAction, WorkflowRuleDef } from './workflow.core.js';
import { postWebhook } from './workflow.webhook.js';

/**
 * What each workflow action does (AUT-01). Every write goes through the module's own service as the user `workflow`,
 * so the record's rules, its audit entry and its record event apply as for any save. An action never throws: its
 * error becomes a failed result in the run log and the next action still runs. A test run (`dryRun`) only says what
 * would happen.
 */

export interface ActionRun {
    rule: WorkflowRuleDef;
    module: WorkflowModule;
    recordId: string;
    /** The record as its drawer shows it; refreshed after an action changes it. */
    record: Record<string, unknown>;
    configs: FormConfigsPayload;
    /** Tells one run from another (the record event, or the date): email and notification dedupe keys use it. */
    runKey: string;
    /** What set the run off, sent to webhooks. */
    trigger: string;
    dryRun: boolean;
    /** The record is in the recycle bin (a "deleted" rule): `record` is its stored row, and the module can't load it. */
    deleted?: boolean;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const asObject = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const done = (type: WorkflowAction['type'], message: string): ActionResult => ({ type, status: 'done', message });
const skipped = (type: WorkflowAction['type'], message: string): ActionResult => ({ type, status: 'skipped', message });
const failed = (type: WorkflowAction['type'], message: string): ActionResult => ({ type, status: 'failed', message: message.slice(0, 500) });

/** Merge data of the run's record, read once and again after a change (F-04). */
interface MergeKit {
    data: Record<string, unknown>;
    catalog: MergeCatalog;
    ctx: MergeContext;
}

async function mergeKit(run: ActionRun): Promise<MergeKit> {
    const [data, catalog, ctx] = await Promise.all([
        mergeFieldsService.dataFor(run.module, run.recordId, WORKFLOW_ACTOR, run.deleted ? run.record : undefined),
        mergeFieldsService.catalog(run.module),
        mergeFieldsService.context(),
    ]);
    return { data, catalog, ctx };
}

const fill = (kit: MergeKit, value: string | null | undefined): string => renderMergeText(value ?? '', kit.data, kit.catalog, kit.ctx).text;

/** Display names of usernames (the name, else the username). */
async function namesOf(usernames: string[]): Promise<Map<string, string>> {
    if (usernames.length === 0) return new Map();
    const rows = await prisma.user.findMany({ where: { username: { in: usernames } }, select: { username: true, fullName: true } });
    return new Map(rows.map((r) => [r.username.toLowerCase(), r.fullName.trim() || r.username]));
}

// ── Set a field / Assign ─────────────────────────────────────────────────────

async function writePatch(run: ActionRun, patch: Record<string, unknown>): Promise<void> {
    const service = MASS_RUNTIME[run.module].service;
    // Duplicate rules (DAT-01) run only for the fields the patch changes; a warn rule fails the action with its message.
    await runWithDuplicatePolicy({ updateMode: 'changedOnly' }, () => service.update(run.recordId, withLeadStatus(run.module, run.record, patch), WORKFLOW_ACTOR));
}

async function setField(run: ActionRun, action: Extract<WorkflowAction, { type: 'setField' }>): Promise<ActionResult> {
    const field = massSettableFieldDefs(run.module, run.configs).find((f) => f.fieldKey === action.fieldKey);
    if (!field) return failed('setField', `The field "${action.fieldKey}" can no longer be set (removed from the form or turned off).`);
    const isCustom = !field.isSystem;
    const current = isCustom ? mergedCustomFields(run.record, {})[field.fieldKey] : run.record[field.fieldKey];
    const label = massValueLabel(field, action.value, run.configs) || 'blank';
    if (sameMassValue(field.fieldType, current, action.value)) return skipped('setField', `${field.label} is already ${label}`);
    if (run.dryRun) return done('setField', `Would set ${field.label} to ${label}`);
    await writePatch(run, isCustom ? { customFields: mergedCustomFields(run.record, { [field.fieldKey]: action.value }) } : { [field.fieldKey]: action.value });
    return done('setField', `${field.label} set to ${label}`);
}

async function assign(run: ActionRun, action: Extract<WorkflowAction, { type: 'assign' }>): Promise<ActionResult> {
    const names = await namesOf([action.username]);
    const name = names.get(action.username.toLowerCase()) ?? action.username;
    if (text(run.record.assignedTo).toLowerCase() === action.username.toLowerCase()) return skipped('assign', `Already assigned to ${name}`);
    const user = await prisma.user.findUnique({ where: { username: action.username }, select: { isActive: true } });
    if (!user?.isActive) return failed('assign', `${name} is no longer an active user.`);
    if (run.dryRun) return done('assign', `Would assign to ${name}`);
    await writePatch(run, { assignedTo: action.username });
    return done('assign', `Assigned to ${name}`);
}

// ── Create an activity ───────────────────────────────────────────────────────

async function createActivity(run: ActionRun, action: Extract<WorkflowAction, { type: 'createActivity' }>, kit: MergeKit): Promise<ActionResult> {
    const owner = action.assignTo === 'owner' ? text(run.record.assignedTo) : (action.username ?? '');
    if (!owner) return failed('createActivity', 'The record has no owner to give the activity to.');
    const subject = fill(kit, action.subject).replace(/\s+/g, ' ').trim().slice(0, L.title);
    if (!subject) return failed('createActivity', 'The subject came out empty for this record.');
    const day = addDays(businessToday(), action.dueInDays);
    const names = await namesOf([owner]);
    const who = names.get(owner.toLowerCase()) ?? owner;
    if (run.dryRun) return done('createActivity', `Would create ${action.activityType} “${subject}” on ${day} for ${who}`);
    const { activityService } = await import('../activities/activity.service.js');
    const remarks = action.remarks ? fill(kit, action.remarks).trim() : '';
    await activityService.create(
        {
            followupType: action.activityType,
            subject,
            assignedTo: owner,
            relatedModule: run.module,
            relatedId: run.recordId,
            allDay: true,
            startDay: day,
            endDay: day,
            ...(remarks ? { remarks } : {}),
        },
        WORKFLOW_ACTOR,
    );
    return done('createActivity', `Created ${action.activityType} “${subject}” on ${day} for ${who}`);
}

// ── Send an email ────────────────────────────────────────────────────────────

async function sendEmail(run: ActionRun, action: Extract<WorkflowAction, { type: 'sendEmail' }>, kit: MergeKit): Promise<ActionResult> {
    const module = run.module as CustomerEmailModule;
    const template = await prisma.customerEmailTemplate.findUnique({ where: { id: action.templateId } });
    if (!template || !template.shared) return failed('sendEmail', 'The email template was deleted or is no longer shared.');
    const { addresses, name } = addressSourceOf(module, kit.data);
    const to = emailableAddresses(addresses, name)[0]?.email;
    if (!to) return skipped('sendEmail', 'No email address to send to (none, or all opted out or invalid)');
    const subject = fill(kit, template.subject).replace(/\s+/g, ' ').trim().slice(0, 200);
    const body = fill(kit, template.body);
    if (run.dryRun) return done('sendEmail', `Would email ${to}: “${subject}”`);

    const readiness = readinessOf(await getMailConfig());
    if (!readiness.ready) return failed('sendEmail', MAIL_DISABLED_MESSAGE);
    const attachments: MailAttachment[] = [];
    // The quotation's PDF goes along while the module has an active template (CRM-451: none = no Print / PDF either).
    if (module === 'quotations' && (await import('../pdf/pdfTemplate.service.js').then((m) => m.pdfTemplateService.hasActiveTemplate('QUOTATION')))) {
        const { pdfRenderService } = await import('../pdf/pdfRender.service.js');
        const pdf = await pdfRenderService.renderRecordPdf({ module: 'QUOTATION', recordId: run.recordId, user: WORKFLOW_ACTOR });
        attachments.push({ fileName: safeFileName(pdf.fileName, ATTACHMENT_NAME_MAX), contentType: 'application/pdf', content: pdf.buffer });
    }
    // Replies go to the record's owner.
    const ownerEmail = text(asObject(kit.data.owner).email).toLowerCase() || null;
    const result = await queueMail({
        to,
        subject,
        html: textToEmailHtml(body),
        text: body,
        kind: CUSTOMER_EMAIL_KIND,
        // One email per rule, record and run, however often the run is retried.
        dedupeKey: `${CUSTOMER_EMAIL_KIND}:wf:${run.rule.id}:${run.recordId}:${run.runKey}`.slice(0, 200),
        extras: { replyTo: ownerEmail, ...(attachments.length ? { attachments } : {}) },
    });
    await prisma.recordEmail.create({
        data: {
            module,
            recordId: run.recordId,
            emailLogId: result.logId ?? null,
            sentBy: WORKFLOW_ACTOR.username,
            fromEmail: readiness.fromEmail,
            fromName: null,
            toJson: JSON.stringify([to]),
            ccJson: '[]',
            subject,
            body,
            attachmentsJson: attachments.length ? JSON.stringify(attachments.map((a) => ({ fileName: a.fileName, size: a.content.length }))) : null,
            templateId: template.id,
        },
    });
    return result.status === 'failed' ? failed('sendEmail', `The email to ${to} could not be queued.`) : done('sendEmail', `Emailed ${to}: “${subject}”`);
}

// ── Notify people ────────────────────────────────────────────────────────────

/** The people a "Notify people" action reaches for this record: active, non-group users, each once. */
export async function notifyRecipients(action: NotifyAction, owner: string): Promise<string[]> {
    const names = new Map<string, string>();
    const add = (u: string | null | undefined) => {
        if (u && !names.has(u.toLowerCase())) names.set(u.toLowerCase(), u);
    };
    if ((action.owner || action.manager) && owner) {
        const row = await prisma.user.findUnique({ where: { username: owner }, select: { username: true, reportsTo: { select: { username: true } } } });
        if (action.owner) add(row?.username);
        if (action.manager) add(row?.reportsTo?.username);
    }
    action.users.forEach(add);
    if (action.roleIds.length) {
        const roles = await prisma.role.findMany({ where: { id: { in: action.roleIds } }, select: { name: true } });
        const roleNames = new Set(roles.map((r) => normalizeRole(r.name)));
        const users = await prisma.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { username: true, role: true } });
        users.filter((u) => roleNames.has(normalizeRole(u.role))).forEach((u) => add(u.username));
    }
    if (names.size === 0) return [];
    const active = await prisma.user.findMany({ where: { username: { in: [...names.values()] }, isActive: true, isGroupUser: false }, select: { username: true } });
    return active.map((u) => u.username);
}

async function notifyPeople(run: ActionRun, action: NotifyAction, kit: MergeKit, index: number): Promise<ActionResult> {
    const recipients = await notifyRecipients(action, text(run.record.assignedTo));
    if (recipients.length === 0) return skipped('notify', 'Nobody to notify (no owner, manager or active member)');
    const title = fill(kit, action.title).replace(/\s+/g, ' ').trim().slice(0, 200) || run.rule.name;
    const body = fill(kit, action.message).trim();
    const names = await namesOf(recipients);
    const who = recipients.map((u) => names.get(u.toLowerCase()) ?? u);
    const list = who.length > 3 ? `${who.slice(0, 3).join(', ')} and ${who.length - 3} more` : who.join(', ');
    if (run.dryRun) return done('notify', `Would notify ${list}: “${title}”`);
    await notify(
        recipients.map((username) => ({
            username,
            kind: 'workflow_alert' as const,
            title,
            body: body || null,
            entityModule: run.module,
            entityId: run.recordId,
            actor: WORKFLOW_ACTOR.username,
            dedupeKey: `workflow:${run.rule.id}:${run.recordId}:${run.runKey}:${index}:${username.toLowerCase()}`,
        })),
    );
    return done('notify', `Notified ${list}: “${title}”`);
}

// ── Webhook ──────────────────────────────────────────────────────────────────

async function callWebhook(run: ActionRun, action: Extract<WorkflowAction, { type: 'webhook' }>): Promise<ActionResult> {
    const host = new URL(action.url).host;
    if (run.dryRun) return done('webhook', `Would send the record to ${host}`);
    const info = MASS_MODULES[run.module];
    const payload = {
        rule: { id: run.rule.id, name: run.rule.name },
        module: run.module,
        entityType: info.entityType,
        trigger: run.trigger,
        recordId: run.recordId,
        record: run.record,
        sentAt: new Date().toISOString(),
    };
    const result = await postWebhook(action.url, payload, {
        'User-Agent': 'Nandini-CRM-Workflow/1',
        'X-CRM-Workflow-Rule': run.rule.id,
        'X-CRM-Delivery': `${run.rule.id}:${run.recordId}:${run.runKey}`.slice(0, 200),
    });
    return result.ok ? done('webhook', `Sent to ${host} (${result.message.toLowerCase()})`) : failed('webhook', `${host}: ${result.message}`);
}

// ── The run ──────────────────────────────────────────────────────────────────

const WRITES: ReadonlySet<WorkflowAction['type']> = new Set(['setField', 'assign']);
const USES_MERGE: ReadonlySet<WorkflowAction['type']> = new Set(['createActivity', 'sendEmail', 'notify']);

/** The record again after an action changed it (null: it went away). */
async function reload(run: ActionRun): Promise<Record<string, unknown> | null> {
    try {
        return (await MASS_RUNTIME[run.module].service.getById(run.recordId, WORKFLOW_ACTOR)) as Record<string, unknown>;
    } catch {
        return null;
    }
}

/** Runs the rule's actions in order on the record. Each action's error is its own failed result. */
export async function runActions(run: ActionRun): Promise<ActionResult[]> {
    const results: ActionResult[] = [];
    let kit: MergeKit | null = null;
    for (const [index, action] of run.rule.actions.entries()) {
        try {
            if (USES_MERGE.has(action.type)) kit ??= await mergeKit(run);
            let result: ActionResult;
            switch (action.type) {
                case 'setField':
                    result = await setField(run, action);
                    break;
                case 'assign':
                    result = await assign(run, action);
                    break;
                case 'createActivity':
                    result = await createActivity(run, action, kit as MergeKit);
                    break;
                case 'sendEmail':
                    result = await sendEmail(run, action, kit as MergeKit);
                    break;
                case 'notify':
                    result = await notifyPeople(run, action, kit as MergeKit, index);
                    break;
                case 'webhook':
                    result = await callWebhook(run, action);
                    break;
                default:
                    result = failed((action as WorkflowAction).type, 'Unknown action');
            }
            results.push(result);
            // Later actions see the change (merge texts, "already set" checks).
            if (!run.dryRun && result.status === 'done' && WRITES.has(action.type)) {
                const fresh = await reload(run);
                if (fresh) run.record = fresh;
                kit = null;
            }
        } catch (err) {
            results.push(failed(action.type, describeError(err)));
        }
    }
    return results;
}
