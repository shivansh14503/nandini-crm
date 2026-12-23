import { WORKFLOW_MODULE_INFO, WORKFLOW_RUNTIME } from './workflow.modules.js';
import { prisma } from '../../config/prisma.js';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { cacheService } from '../../services/cache.service.js';
import { MAIL_DISABLED_MESSAGE, queueMail, type MailAttachment } from '../../services/mail.service.js';
import { userMailboxStore } from '../user-mailbox/userMailbox.store.js';
import { addDays } from '../../utils/zonedTime.js';
import { businessNow, businessToday } from '../../validators/notInPast.js';
import { addressSourceOf } from '../customer-emails/customerEmail.service.js';
import { ATTACHMENT_NAME_MAX, CUSTOMER_EMAIL_KIND, CUSTOMER_EMAIL_MODULES, type CustomerEmailModule } from '../customer-emails/customerEmail.constants.js';
import { emailableAddresses, safeFileName, textToEmailHtml } from '../customer-emails/customerEmail.text.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { getMailConfig, readinessOf } from '../email/email.settings.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { massSettableFieldDefs, massValueLabel, normalizeMassValue, sameMassValue } from '../mass-actions/massAction.fields.js';
import { describeError, recordLabel } from '../mass-actions/massAction.runner.js';
import { mergedCustomFields, withLeadStatus } from '../mass-actions/massUpdatePatch.js';
import { fillMergeTags, formatMergeValue, mergeFieldIndex, renderMergeText, valueAtPath, type MergeCatalog, type MergeContext } from '../merge-fields/core/mergeFields.js';
import { recordValue } from '../conditions/conditionFields.js';
import { NOTE_TYPE } from '../activities/activity.schedule.js';
import type { FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { mergeFieldsService } from '../merge-fields/mergeFields.service.js';
import { notify } from '../notifications/notification.producer.js';
import { normalizeRole } from '../roles/roleDefaults.js';
import { CREATE_WITH_PRODUCTS, SIGNING_KEY_MISSING, WORKFLOW_ACTOR, type CreateRecordModule, type RunBranch, type WorkflowModule } from './workflow.constants.js';
import { conditionRelations } from './workflow.context.js';
import type { ActionResult, EmailRecipients, NotifyAction, WorkflowAction, WorkflowRuleDef } from './workflow.core.js';
import { postWebhook, webhookSigningSecret } from './workflow.webhook.js';
import { secretBox } from '../../services/secretBox.js';
import { contractPlan, createRecordPayload, withCopiedValues, type CreateService } from './workflow.create.js';
import { copyForCreate, lineCategories, namedProductLines } from './workflow.copy.js';
import { contactService } from '../contacts/contact.service.js';
import { contractService } from '../contracts/contract.service.js';
import { leadService } from '../leads/lead.service.js';
import { opportunityService } from '../opportunities/opportunity.service.js';
import { organizationService } from '../organizations/organization.service.js';
import { referralService } from '../referrals/referral.service.js';
import { ticketService } from '../tickets/ticket.service.js';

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
    /** Which branch runs (CRM-636), its actions and the first one to run (after a Wait: the one after it). */
    branch: RunBranch;
    actions: WorkflowAction[];
    startAt: number;
    /** The record is in the recycle bin (a "deleted" rule): `record` is its stored row, and the module can't load it. */
    deleted?: boolean;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const asObject = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const done = (type: WorkflowAction['type'], message: string): ActionResult => ({ type, status: 'done', message });
const skipped = (type: WorkflowAction['type'], message: string): ActionResult => ({ type, status: 'skipped', message });
/** An action's place in the rule, for round robin turns and dedupe keys (`e` before the index: "Otherwise"). */
const slotOf = (run: Pick<ActionRun, 'branch'>, index: number) => `${run.branch === 'else' ? 'e' : ''}${index}`;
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

/** Saves a patch through the module's service as the user `workflow`. */
async function writePatch(module: WorkflowModule, id: string, record: Record<string, unknown>, patch: Record<string, unknown>): Promise<void> {
    const service = WORKFLOW_RUNTIME[module].service;
    // Duplicate rules (DAT-01) run only for the fields the patch changes; a warn rule fails the action with its message.
    await runWithDuplicatePolicy({ updateMode: 'changedOnly' }, () => service.update(id, withLeadStatus(module, record, patch), WORKFLOW_ACTOR));
}

type SetOutcome = { status: 'done' | 'skipped'; message: string };

/** Sets `field` of a record to `value` (already normalized): skipped when it already holds it. */
async function setValue(
    module: WorkflowModule,
    id: string,
    record: Record<string, unknown>,
    field: FormFieldDefinitionDto,
    value: unknown,
    configs: FormConfigsPayload,
    dryRun: boolean,
    where = '',
): Promise<SetOutcome> {
    const isCustom = !field.isSystem;
    const current = isCustom ? mergedCustomFields(record, {})[field.fieldKey] : record[field.fieldKey];
    const label = massValueLabel(field, value, configs) || 'blank';
    if (sameMassValue(field.fieldType, current, value)) return { status: 'skipped', message: `${field.label}${where} is already ${label}` };
    if (dryRun) return { status: 'done', message: `Would set ${field.label}${where} to ${label}` };
    await writePatch(module, id, record, isCustom ? { customFields: mergedCustomFields(record, { [field.fieldKey]: value }) } : { [field.fieldKey]: value });
    return { status: 'done', message: `${field.label}${where} set to ${label}` };
}

/** The value "Set a field" writes this run: its own, another field's (CRM-632), or today plus N days. */
function valueToSet(run: ActionRun, action: Extract<WorkflowAction, { type: 'setField' }>, field: FormFieldDefinitionDto): unknown {
    if (action.from === 'today') return addDays(businessToday(), action.days ?? 0);
    if (action.from !== 'field' || !action.sourceField) return action.value;
    let raw = recordValue(run.record, action.sourceField);
    // Dates come as instants on some records: the day is what a date field takes.
    if (field.fieldType === 'date' && typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(raw)) raw = raw.slice(0, 10);
    try {
        return normalizeMassValue(field, raw ?? null, run.configs, businessToday());
    } catch (err) {
        throw new Error(`The value of ${action.sourceField} can't go into ${field.label}: ${describeError(err)}`);
    }
}

async function setField(run: ActionRun, action: Extract<WorkflowAction, { type: 'setField' }>): Promise<ActionResult> {
    const field = massSettableFieldDefs(run.module, run.configs).find((f) => f.fieldKey === action.fieldKey);
    if (!field) return failed('setField', `The field "${action.fieldKey}" can no longer be set (removed from the form or turned off).`);
    const outcome = await setValue(run.module, run.recordId, run.record, field, valueToSet(run, action, field), run.configs, run.dryRun);
    return { type: 'setField', ...outcome };
}

// ── Update a related record ──────────────────────────────────────────────────

async function updateRelated(run: ActionRun, action: Extract<WorkflowAction, { type: 'updateRelated' }>): Promise<ActionResult> {
    const relation = conditionRelations(run.module).find((r) => r.key === action.relation);
    if (!relation) return failed('updateRelated', `This record has no ${action.relation}.`);
    const module = relation.module as WorkflowModule;
    const id = text(run.record[relation.idField]);
    if (!id) return skipped('updateRelated', `No ${relation.label.toLowerCase()} on this record`);
    const field = massSettableFieldDefs(module, run.configs).find((f) => f.fieldKey === action.fieldKey);
    if (!field) return failed('updateRelated', `The ${relation.label.toLowerCase()} field "${action.fieldKey}" can no longer be set.`);
    const { loadWorkflowRecord } = await import('./workflow.engine.js');
    const related = await loadWorkflowRecord(module, id);
    if (!related) return skipped('updateRelated', `The ${relation.label.toLowerCase()} was deleted`);
    const outcome = await setValue(module, id, related, field, action.value, run.configs, run.dryRun, ` of the ${relation.label.toLowerCase()}`);
    return { type: 'updateRelated', ...outcome };
}

// ── Change the owner ─────────────────────────────────────────────────────────

/** The next of `users` after `last` (the first when `last` isn't one of them), skipping inactive people. Pure. */
export function nextInTurn(users: readonly string[], last: string | null, active: ReadonlySet<string>): string | null {
    const live = users.filter((u) => active.has(u.toLowerCase()));
    if (live.length === 0) return null;
    const at = last ? users.findIndex((u) => u.toLowerCase() === last.toLowerCase()) : -1;
    for (let i = 1; i <= users.length; i++) {
        const candidate = users[(at + i + users.length) % users.length];
        if (active.has(candidate.toLowerCase())) return candidate;
    }
    return live[0];
}

/** Who "Change the owner" picks this run (null with the reason it can't). */
async function newOwner(run: ActionRun, action: Extract<WorkflowAction, { type: 'assign' }>, index: number): Promise<{ username: string | null; why: string }> {
    if (action.mode === 'relatedOwner') {
        const relation = conditionRelations(run.module).find((r) => r.key === action.relation);
        const id = relation ? text(run.record[relation.idField]) : '';
        if (!relation || !id) return { username: null, why: `No ${relation?.label.toLowerCase() ?? action.relation} on this record` };
        const { loadWorkflowRecord } = await import('./workflow.engine.js');
        const related = await loadWorkflowRecord(relation.module as WorkflowModule, id);
        const owner = text(related?.assignedTo);
        return { username: owner || null, why: `The ${relation.label.toLowerCase()} has no owner` };
    }
    if (action.mode !== 'roundRobin') return { username: action.username, why: '' };
    const slot = `assign:${slotOf(run, index)}`;
    const [cursor, active] = await Promise.all([
        prisma.workflowCursor.findUnique({ where: { ruleId_slot: { ruleId: run.rule.id, slot } } }),
        prisma.user.findMany({ where: { username: { in: action.users }, isActive: true, isGroupUser: false }, select: { username: true } }),
    ]);
    const next = nextInTurn(action.users, cursor?.lastUsername ?? null, new Set(active.map((u) => u.username.toLowerCase())));
    if (next && !run.dryRun) {
        await prisma.workflowCursor.upsert({
            where: { ruleId_slot: { ruleId: run.rule.id, slot } },
            create: { ruleId: run.rule.id, slot, lastUsername: next },
            update: { lastUsername: next, updatedAt: new Date() },
        });
    }
    return { username: next, why: 'None of the people taking turns is active' };
}

async function assign(run: ActionRun, action: Extract<WorkflowAction, { type: 'assign' }>, index: number): Promise<ActionResult> {
    const pick = await newOwner(run, action, index);
    if (!pick.username) return skipped('assign', pick.why);
    const names = await namesOf([pick.username]);
    const name = names.get(pick.username.toLowerCase()) ?? pick.username;
    if (text(run.record.assignedTo).toLowerCase() === pick.username.toLowerCase()) return skipped('assign', `Already assigned to ${name}`);
    const user = await prisma.user.findUnique({ where: { username: pick.username }, select: { isActive: true } });
    if (!user?.isActive) return failed('assign', `${name} is no longer an active user.`);
    if (run.dryRun) return done('assign', `Would assign to ${name}`);
    await writePatch(run.module, run.recordId, run.record, { assignedTo: pick.username });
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

// ── Add a note ───────────────────────────────────────────────────────────────

async function addNote(run: ActionRun, action: Extract<WorkflowAction, { type: 'addNote' }>, kit: MergeKit): Promise<ActionResult> {
    const body = fill(kit, action.text).trim();
    if (!body) return failed('addNote', 'The note came out empty for this record.');
    const owner = text(run.record.assignedTo);
    if (!owner) return failed('addNote', 'The record has no owner to file the note under.');
    const subject = (body.split('\n')[0] ?? '').replace(/\s+/g, ' ').trim().slice(0, L.title) || run.rule.name;
    if (run.dryRun) return done('addNote', `Would add the note “${subject}”`);
    const { activityService } = await import('../activities/activity.service.js');
    await activityService.create({ followupType: NOTE_TYPE, subject, assignedTo: owner, relatedModule: run.module, relatedId: run.recordId, remarks: body }, WORKFLOW_ACTOR);
    return done('addNote', `Added the note “${subject}”`);
}

// ── Send an email ────────────────────────────────────────────────────────────

/** The addresses of CRM people (active, with an email). */
async function peopleEmails(usernames: readonly string[]): Promise<string[]> {
    if (usernames.length === 0) return [];
    const rows = await prisma.user.findMany({ where: { username: { in: [...usernames] }, isActive: true }, select: { email: true } });
    return rows.map((r) => text(r.email).toLowerCase()).filter(Boolean);
}

/** Who a workflow email goes to: the customer's address (when asked and allowed), people's and the typed ones, each once. */
async function emailTargets(run: ActionRun, action: EmailRecipients, kit: MergeKit): Promise<{ to: string[]; cc: string[]; noCustomer: boolean }> {
    const to: string[] = [];
    let noCustomer = false;
    if (action.customer) {
        const { addresses, name } = addressSourceOf(run.module as CustomerEmailModule, kit.data);
        const customer = emailableAddresses(addresses, name)[0]?.email;
        if (customer) to.push(customer.toLowerCase());
        else noCustomer = true;
    }
    const people = action.owner || action.manager || action.users.length || action.roleIds.length ? await notifyRecipients({ ...action, type: 'notify', title: '', message: '' }, text(run.record.assignedTo)) : [];
    to.push(...(await peopleEmails(people)), ...action.addresses);
    const unique = [...new Set(to)];
    return { to: unique, cc: action.cc.filter((a) => !unique.includes(a)), noCustomer };
}

/** The owner's own Gmail (My Profile › Gmail sending), when they are active and saved one. */
async function ownerMailbox(username: string): Promise<{ userId: number; email: string; name: string } | null> {
    const owner = await prisma.user.findFirst({ where: { username, isActive: true }, select: { id: true, fullName: true } });
    if (!owner) return null;
    const email = await userMailboxStore.emailOf(owner.id);
    return email ? { userId: owner.id, email, name: owner.fullName.trim() || username } : null;
}

async function sendEmail(run: ActionRun, action: Extract<WorkflowAction, { type: 'sendEmail' }>, kit: MergeKit, index: number): Promise<ActionResult> {
    const template = await prisma.customerEmailTemplate.findUnique({ where: { id: action.templateId } });
    if (!template || !template.shared) return failed('sendEmail', 'The email template was deleted or is no longer shared.');
    const { to, cc, noCustomer } = await emailTargets(run, action, kit);
    if (to.length === 0) return skipped('sendEmail', noCustomer ? 'No email address to send to (none, or all opted out or invalid)' : 'Nobody to email');
    const subject = fill(kit, template.subject).replace(/\s+/g, ' ').trim().slice(0, 200);
    const body = fill(kit, template.body);
    const list = to.length > 3 ? `${to.slice(0, 3).join(', ')} and ${to.length - 3} more` : to.join(', ');
    const note = noCustomer ? ' (the customer has no address that may be emailed)' : '';
    if (run.dryRun) return done('sendEmail', `Would email ${list}: “${subject}”${note}`);

    // From the owner's own Gmail when the rule asks and they saved one (CRM-615); else from the CRM mailbox.
    const ownerName = text(run.record.assignedTo);
    const sender = action.fromOwner && ownerName ? await ownerMailbox(ownerName) : null;
    const viaCompany = action.fromOwner && !sender ? ' from the CRM mailbox (the owner has no Gmail set up)' : '';
    const readiness = readinessOf(await getMailConfig());
    if (!readiness.ready && !sender) return failed('sendEmail', MAIL_DISABLED_MESSAGE);
    const attachments: MailAttachment[] = [];
    // The quotation's PDF goes along while the module has an active template (CRM-451: none = no Print / PDF either).
    if (run.module === 'quotations' && (await import('../pdf/pdfTemplate.service.js').then((m) => m.pdfTemplateService.hasActiveTemplate('QUOTATION')))) {
        const { pdfRenderService } = await import('../pdf/pdfRender.service.js');
        const pdf = await pdfRenderService.renderRecordPdf({ module: 'QUOTATION', recordId: run.recordId, user: WORKFLOW_ACTOR });
        attachments.push({ fileName: safeFileName(pdf.fileName, ATTACHMENT_NAME_MAX), contentType: 'application/pdf', content: pdf.buffer });
    }
    // Replies go to the record's owner (to their Gmail itself when it sends).
    const ownerEmail = sender ? null : text(asObject(kit.data.owner).email).toLowerCase() || null;
    const result = await queueMail({
        to: to[0],
        subject,
        html: textToEmailHtml(body),
        text: body,
        kind: CUSTOMER_EMAIL_KIND,
        // One email per rule, record and run, however often the run is retried.
        dedupeKey: `${CUSTOMER_EMAIL_KIND}:wf:${run.rule.id}:${run.recordId}:${run.runKey}:${slotOf(run, index)}`.slice(0, 200),
        extras: {
            to: to.slice(1),
            cc,
            replyTo: ownerEmail,
            ...(sender ? { senderUserId: sender.userId, fromName: sender.name } : {}),
            ...(attachments.length ? { attachments } : {}),
        },
    });
    // Kept on the record's Emails tab when the module has one (customer email modules).
    if ((CUSTOMER_EMAIL_MODULES as readonly string[]).includes(run.module)) {
        await prisma.recordEmail.create({
            data: {
                module: run.module,
                recordId: run.recordId,
                emailLogId: result.logId ?? null,
                sentBy: WORKFLOW_ACTOR.username,
                fromEmail: sender?.email ?? (readiness.ready ? readiness.fromEmail : ''),
                fromName: sender?.name ?? null,
                toJson: JSON.stringify(to),
                ccJson: JSON.stringify(cc),
                subject,
                body,
                attachmentsJson: attachments.length ? JSON.stringify(attachments.map((a) => ({ fileName: a.fileName, size: a.content.length }))) : null,
                templateId: template.id,
            },
        });
        // As when somebody sends it: the dashboards stop calling the deal quiet.
        await cacheService.invalidateAreas('dashboard');
    }
    const from = sender ? ` from ${sender.email}` : viaCompany;
    return result.status === 'failed' ? failed('sendEmail', `The email to ${list} could not be queued.`) : done('sendEmail', `Emailed ${list}${from}: “${subject}”${note}`);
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
            dedupeKey: `workflow:${run.rule.id}:${run.recordId}:${run.runKey}:${slotOf(run, index)}:${username.toLowerCase()}`,
        })),
    );
    return done('notify', `Notified ${list}: “${title}”`);
}

// ── Webhook ──────────────────────────────────────────────────────────────────

/** Merge text filled for a JSON body: each value escaped as the inside of a JSON string. */
function fillJson(kit: MergeKit, template: string): string {
    const fields = mergeFieldIndex(kit.catalog);
    return fillMergeTags(template, (path) => {
        const field = fields.get(path);
        return field ? JSON.stringify(formatMergeValue(field, valueAtPath(kit.data, path), kit.ctx)).slice(1, -1) : undefined;
    });
}

async function callWebhook(run: ActionRun, action: Extract<WorkflowAction, { type: 'webhook' }>, kit: MergeKit | null): Promise<ActionResult> {
    const host = new URL(action.url).host;
    let payload: unknown;
    if (action.body) {
        const filled = fillJson(kit ?? (await mergeKit(run)), action.body);
        try {
            payload = JSON.parse(filled);
        } catch {
            return failed('webhook', 'The body is not valid JSON once the fields are filled in. Put each {{field}} inside quotes.');
        }
    } else {
        payload = {
            rule: { id: run.rule.id, name: run.rule.name },
            module: run.module,
            entityType: WORKFLOW_MODULE_INFO[run.module].entityType,
            trigger: run.trigger,
            recordId: run.recordId,
            record: run.record,
            sentAt: new Date().toISOString(),
        };
    }
    // A signed call needs the key its secret came from; without it the call isn't sent unsigned.
    let secret: string | null = null;
    if (action.signed) {
        if (!action.signingId || !secretBox.hasKey(action.signingKid)) return failed('webhook', SIGNING_KEY_MISSING);
        secret = webhookSigningSecret(secretBox.webhookKey(action.signingKid ?? undefined), action.signingId);
    }
    if (run.dryRun) return done('webhook', `Would ${action.method} ${action.body ? 'the body' : 'the record'} to ${host}${secret ? ', signed' : ''}`);
    const result = await postWebhook(
        action.url,
        payload,
        {
            ...Object.fromEntries(action.headers.map((h) => [h.name, h.value])),
            'User-Agent': 'Nandini-CRM-Workflow/1',
            'X-CRM-Workflow-Rule': run.rule.id,
            'X-CRM-Delivery': `${run.rule.id}:${run.recordId}:${run.runKey}`.slice(0, 200),
        },
        action.method,
        secret,
    );
    return result.ok ? done('webhook', `Sent to ${host} (${result.message.toLowerCase()})`) : failed('webhook', `${host}: ${result.message}`);
}

// ── Create a record ──────────────────────────────────────────────────────────

/** The services a new record is saved through (their own create: form rules, numbering, record event). */
const CREATE_SERVICES: Readonly<Record<CreateRecordModule, CreateService>> = {
    leads: leadService,
    contacts: contactService,
    organizations: organizationService,
    opportunities: opportunityService,
    contracts: contractService,
    tickets: ticketService,
    referrals: referralService,
};

type CreateRecordAction = Extract<WorkflowAction, { type: 'createRecord' }>;

/** Saves one new record through its module's service as the user `workflow`; its number or name for the log. */
async function saveNew(module: CreateRecordModule, body: Record<string, unknown>): Promise<string> {
    // Duplicate rules apply as on the form; a warn match refuses the new record (nobody is there to confirm it).
    const created = (await runWithDuplicatePolicy({}, () => CREATE_SERVICES[module].create(body, WORKFLOW_ACTOR))) as { id: string };
    return recordLabel(WORKFLOW_MODULE_INFO[module], created.id, created);
}

const listed = (items: readonly string[]) => items.map((item) => `"${item}"`).join(', ');

/**
 * Contracts copied from an opportunity (CRM-645): one per Contract Title of its products, or the one title the action
 * sets; titles it already has a contract for are skipped. A contract that fails doesn't stop the others.
 */
async function createContracts(run: ActionRun, body: Record<string, unknown>, copied: NonNullable<Awaited<ReturnType<typeof copyForCreate>>['contracts']>): Promise<ActionResult> {
    const plan = contractPlan(copied.lines, text(body.contractTitle) || null, copied.existingTitles);
    const had = plan.existing.length ? `; it already has a contract for ${listed(plan.existing)}` : '';
    if (plan.create.length === 0) {
        return skipped('createRecord', plan.existing.length ? `No new contract: the opportunity already has a contract for ${listed(plan.existing)}` : 'No contract made: no product of the opportunity has Contract Create = Yes, and the action sets no Contract Title');
    }
    const titles = plan.create.map((c) => c.contractTitle);
    if (run.dryRun) return done('createRecord', `Would create ${plan.create.length === 1 ? 'a contract' : `${plan.create.length} contracts`} for ${listed(titles)}${had}`);
    const made: string[] = [];
    const problems: string[] = [];
    for (const contract of plan.create) {
        try {
            made.push(await saveNew('contracts', { ...body, contractTitle: contract.contractTitle, tallySerialNo: text(body.tallySerialNo) || contract.tallySerialNo }));
        } catch (err) {
            problems.push(`"${contract.contractTitle}": ${describeError(err)}`);
        }
    }
    const created = made.length ? `Created contract${made.length === 1 ? '' : 's'} ${made.join(', ')}` : '';
    if (problems.length === 0) return done('createRecord', `${created}${had}`);
    return failed('createRecord', [created, `Not created ${problems.join('; ')}`].filter(Boolean).join('. '));
}

async function createRecord(run: ActionRun, action: CreateRecordAction, kit: MergeKit): Promise<ActionResult> {
    const target = action.targetModule;
    const noun = WORKFLOW_MODULE_INFO[target].singular;
    const own = createRecordPayload(action, run.configs, (value) => fill(kit, value), { today: businessToday(), now: businessNow() }, text(run.record.assignedTo) || null);
    // "Copy from this record" (CRM-645): its values under the ones the action sets.
    const copied = action.copy ? await copyForCreate(target, run.module, run.recordId) : null;
    const body = copied ? withCopiedValues(own, copied.values) : own;
    if (target === 'contracts' && copied?.contracts) return createContracts(run, body, copied.contracts);
    let lines = '';
    if ((CREATE_WITH_PRODUCTS as readonly string[]).includes(target)) {
        const items = [...(copied?.lines ?? []), ...(await namedProductLines(action.products))];
        body.lineItems = items;
        // The lines follow the Product Category: it covers their products unless the action sets it.
        if (!Array.isArray(own.productCategory) || own.productCategory.length === 0) {
            body.productCategory = await lineCategories(Array.isArray(body.productCategory) ? (body.productCategory as string[]) : [], items);
        }
        lines = ` with ${items.length} line item${items.length === 1 ? '' : 's'}`;
    }
    if (run.dryRun) return done('createRecord', `Would create ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}${lines}`);
    return done('createRecord', `Created ${noun} ${await saveNew(target, body)}${lines}`);
}

// ── The run ──────────────────────────────────────────────────────────────────

/** Actions that change the record itself (it is read again after them). */
const WRITES: ReadonlySet<WorkflowAction['type']> = new Set(['setField', 'assign']);
const USES_MERGE: ReadonlySet<WorkflowAction['type']> = new Set(['createActivity', 'addNote', 'createRecord', 'sendEmail', 'notify']);

/** The record again after an action changed it (null: it went away). */
async function reload(run: ActionRun): Promise<Record<string, unknown> | null> {
    try {
        return (await WORKFLOW_RUNTIME[run.module].service.getById(run.recordId, WORKFLOW_ACTOR)) as Record<string, unknown>;
    } catch {
        return null;
    }
}

/** "3 days", "1 hour". */
export const waitText = (wait: { amount: number; unit: 'hours' | 'days' }) => `${wait.amount} ${wait.amount === 1 ? wait.unit.slice(0, -1) : wait.unit}`;

export interface ActionsOutcome {
    results: ActionResult[];
    /** The run reached a Wait at this index (not in a test): the actions after it run later. */
    pausedAt: number | null;
}

/** Runs the branch's actions in order on the record, up to a Wait. Each action's error is its own failed result. */
export async function runActions(run: ActionRun): Promise<ActionsOutcome> {
    const results: ActionResult[] = [];
    let kit: MergeKit | null = null;
    for (let index = run.startAt; index < run.actions.length; index++) {
        const action = run.actions[index];
        if (action.type === 'wait') {
            if (!run.dryRun) return { results, pausedAt: index };
            results.push(done('wait', `Would wait ${waitText(action)}, then go on${action.recheck ? ' if the conditions still say so' : ''}`));
            continue;
        }
        try {
            if (USES_MERGE.has(action.type)) kit ??= await mergeKit(run);
            let result: ActionResult;
            switch (action.type) {
                case 'setField':
                    result = await setField(run, action);
                    break;
                case 'updateRelated':
                    result = await updateRelated(run, action);
                    break;
                case 'assign':
                    result = await assign(run, action, index);
                    break;
                case 'addNote':
                    result = await addNote(run, action, kit as MergeKit);
                    break;
                case 'createActivity':
                    result = await createActivity(run, action, kit as MergeKit);
                    break;
                case 'createRecord':
                    result = await createRecord(run, action, kit as MergeKit);
                    break;
                case 'sendEmail':
                    result = await sendEmail(run, action, kit as MergeKit, index);
                    break;
                case 'notify':
                    result = await notifyPeople(run, action, kit as MergeKit, index);
                    break;
                case 'webhook':
                    result = await callWebhook(run, action, kit);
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
    return { results, pausedAt: null };
}
