import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import {
    chainGuard,
    chainRequestId,
    changedKeysOf,
    dateRuleDay,
    dateRuleDue,
    editResetsRunMarkers,
    manualRunDay,
    parseChain,
    previousRecord,
    runOutcome,
    runSummary,
    scheduleRuleDue,
    triggerMatches,
    triggerTypesFor,
    withActionDefaults,
    waitUntil,
    branchActions,
    copyNameOf,
    notMetText,
    parseRunDetail,
    type ActionResult,
    type WorkflowTrigger,
} from './workflow.core.js';
import { MAX_CHAIN_DEPTH } from './workflow.constants.js';
import { activityTypesOf, triggerColumns, triggerOf } from './workflow.rules.js';
import { actionSchema, ruleCreateSchema, runBodySchema, triggerSchema } from './workflow.validator.js';
import { workflowTemplates } from './workflow.templates.js';
import { isPublicAddress, postWebhook, signatureHeaders, webhookSigningSecret, webhookUrlProblem } from './workflow.webhook.js';
import { catalogLine, catalogProductProblem, contractPlan, createRecordPayload, createRecordProblems, createTargets, withCopiedValues } from './workflow.create.js';
import { nextInTurn } from './workflow.actions.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';

const created = { type: 'created', changedFields: [], changes: null };
const updated = (fields: string[], changes: Record<string, { from: unknown; to: unknown }> | null = null) => ({ type: 'updated', changedFields: fields, changes });

describe('triggerMatches', () => {
    it('runs created rules and created-or-updated rules on a create', () => {
        assert.equal(triggerMatches({ type: 'created' }, created), true);
        assert.equal(triggerMatches({ type: 'saved' }, created), true);
        assert.equal(triggerMatches({ type: 'updated' }, created), false);
        assert.equal(triggerMatches({ type: 'fieldChanged', fields: ['status'] }, created), false);
    });

    it('runs updated, saved and the watching field-changed rules on an update', () => {
        const event = updated(['status', 'remarks']);
        assert.equal(triggerMatches({ type: 'updated' }, event), true);
        assert.equal(triggerMatches({ type: 'saved' }, event), true);
        assert.equal(triggerMatches({ type: 'created' }, event), false);
        assert.equal(triggerMatches({ type: 'fieldChanged', fields: ['rating', 'status'] }, event), true);
        assert.equal(triggerMatches({ type: 'fieldChanged', fields: ['rating'] }, event), false);
    });

    it('watches a custom field inside the custom fields bag', () => {
        const event = updated(['customFields'], { customFields: { from: { po_number: 'A1', region: 'North' }, to: { po_number: 'A2', region: 'North' } } });
        assert.deepEqual(changedKeysOf(event), ['po_number']);
        assert.equal(triggerMatches({ type: 'fieldChanged', fields: ['po_number'] }, event), true);
        assert.equal(triggerMatches({ type: 'fieldChanged', fields: ['region'] }, event), false);
    });

    it('never runs a date or scheduled rule from an event', () => {
        const date: WorkflowTrigger = { type: 'date', field: 'closeDate', days: 3, direction: 'before', hour: 9 };
        const schedule: WorkflowTrigger = { type: 'schedule', frequency: 'daily', dayOfPeriod: null, hour: 9 };
        for (const trigger of [date, schedule]) {
            assert.equal(triggerMatches(trigger, created), false);
            assert.equal(triggerMatches(trigger, updated(['closeDate'])), false);
        }
        assert.deepEqual(triggerTypesFor('merged'), []);
        assert.deepEqual(triggerTypesFor('updated'), ['updated', 'saved', 'fieldChanged', 'ownerChanged']);
    });

    it('runs owner-changed rules only when Assigned To moved', () => {
        assert.equal(triggerMatches({ type: 'ownerChanged' }, updated(['assignedTo', 'status'])), true);
        assert.equal(triggerMatches({ type: 'ownerChanged' }, updated(['status'])), false);
        assert.equal(triggerMatches({ type: 'ownerChanged' }, created), false);
    });

    it('runs deleted, restored and converted rules on their own events only', () => {
        const event = (type: string) => ({ type, changedFields: [], changes: null });
        for (const type of ['deleted', 'restored', 'converted'] as const) {
            assert.equal(triggerMatches({ type }, event(type)), true);
            assert.equal(triggerMatches({ type: 'saved' }, event(type)), false);
            assert.deepEqual(triggerTypesFor(type), [type]);
        }
        assert.equal(triggerMatches({ type: 'deleted' }, event('restored')), false);
        assert.equal(triggerMatches({ type: 'converted' }, updated(['status'])), false);
    });
});

describe('previousRecord', () => {
    it('puts back the old value of each changed field', () => {
        const before = previousRecord({ id: '1', status: 'Qualified', name: 'Asha' }, { status: { from: 'New', to: 'Qualified' } });
        assert.deepEqual(before, { id: '1', status: 'New', name: 'Asha' });
    });

    it('keeps the record as it is without changes', () => {
        assert.deepEqual(previousRecord({ a: 1 }, null), { a: 1 });
    });
});

describe('chains', () => {
    const rules = [{ id: 'r1' }, { id: 'r2' }];

    it('reads back the request id a run writes', () => {
        assert.deepEqual(parseChain(chainRequestId(2, 'r1')), { depth: 2, ruleId: 'r1' });
        assert.equal(parseChain('7f3c-request'), null);
        assert.equal(parseChain(null), null);
    });

    it('starts a chain at step 1 for a person’s change', () => {
        assert.deepEqual(chainGuard(rules, 'some-request'), { rules, depth: 1 });
    });

    it('never lets a rule set itself off', () => {
        assert.deepEqual(chainGuard(rules, chainRequestId(1, 'r1')), { rules: [{ id: 'r2' }], depth: 2 });
    });

    it('stops at the depth limit', () => {
        assert.deepEqual(chainGuard(rules, chainRequestId(MAX_CHAIN_DEPTH, 'r9')).rules, []);
        assert.equal(chainGuard(rules, chainRequestId(MAX_CHAIN_DEPTH - 1, 'r9')).rules.length, 2);
    });

    it('fits the 50-character request id column with a uuid rule id', () => {
        assert.ok(chainRequestId(3, '0f8fad5b-d9cb-469f-a165-70867728950e').length <= 50);
    });
});

describe('date rules', () => {
    const before: WorkflowTrigger & { type: 'date' } = { type: 'date', field: 'closeDate', days: 3, direction: 'before', hour: 9 };

    it('handles the records whose date is N days ahead (before) or N days ago (after)', () => {
        assert.equal(dateRuleDay(before, '2026-12-30'), '2027-01-02');
        assert.equal(dateRuleDay({ ...before, direction: 'after' }, '2026-03-01'), '2026-02-26');
        assert.equal(dateRuleDay({ ...before, days: 0 }, '2026-12-09'), '2026-12-09');
    });

    it('waits for its hour', () => {
        assert.equal(dateRuleDue(before, 8), false);
        assert.equal(dateRuleDue(before, 9), true);
        assert.equal(dateRuleDue(before, 17), true);
    });

    it('counts a manual run as the record date\'s run only once that date\'s turn has come (CRM-665)', () => {
        const after: WorkflowTrigger & { type: 'date' } = { type: 'date', field: 'endDate', days: 1, direction: 'after', hour: 0 };
        // 1 day after: on the 20th the 19th's turn has come, the 20th's hasn't.
        assert.equal(manualRunDay(after, '2026-12-19', '2026-12-20'), '2026-12-19');
        assert.equal(manualRunDay(after, '2026-12-01', '2026-12-20'), '2026-12-01');
        assert.equal(manualRunDay(after, '2026-12-20', '2026-12-20'), undefined);
        // 3 days before: on the 20th the 23rd's turn has come.
        assert.equal(manualRunDay(before, '2026-12-23', '2026-12-20'), '2026-12-23');
        assert.equal(manualRunDay(before, '2026-12-24', '2026-12-20'), undefined);
        assert.equal(manualRunDay(after, undefined, '2026-12-20'), undefined);
    });

    it('keeps its once-markers when only the timing changes (CRM-665)', () => {
        const rule = { trigger: before as WorkflowTrigger, runOnce: false };
        assert.equal(editResetsRunMarkers(rule, { ...rule, trigger: { ...before, days: 1, direction: 'after', hour: 0 } }), false);
        assert.equal(editResetsRunMarkers(rule, { ...rule, trigger: { ...before, field: 'endDate' } }), true);
        assert.equal(editResetsRunMarkers(rule, { ...rule, runOnce: true }), true);
        assert.equal(editResetsRunMarkers(rule, { ...rule, trigger: { type: 'created' } }), true);
        const created = { trigger: { type: 'created' } as WorkflowTrigger, runOnce: true };
        assert.equal(editResetsRunMarkers(created, { ...created }), false);
        assert.equal(editResetsRunMarkers(created, { ...created, trigger: { type: 'updated' } as WorkflowTrigger }), true);
    });
});

describe('scheduled rules', () => {
    const always = () => true;

    it('runs on its days, from its hour', () => {
        const daily: WorkflowTrigger & { type: 'schedule' } = { type: 'schedule', frequency: 'daily', dayOfPeriod: null, hour: 9 };
        assert.equal(scheduleRuleDue(daily, '2026-12-18', 8, always), false);
        assert.equal(scheduleRuleDue(daily, '2026-12-18', 9, always), true);
        // 2026-12-21 is a Monday.
        const monday = { ...daily, frequency: 'weekly' as const, dayOfPeriod: 1 };
        assert.equal(scheduleRuleDue(monday, '2026-12-21', 10, always), true);
        assert.equal(scheduleRuleDue(monday, '2026-12-22', 10, always), false);
        const lastDay = { ...daily, frequency: 'monthly' as const, dayOfPeriod: 31 };
        assert.equal(scheduleRuleDue(lastDay, '2027-02-28', 9, always), true);
        assert.equal(scheduleRuleDue(lastDay, '2027-02-27', 9, always), false);
    });

    it('skips days off on working days only', () => {
        const workdays: WorkflowTrigger & { type: 'schedule' } = { type: 'schedule', frequency: 'workdays', dayOfPeriod: null, hour: 9 };
        const weekdays = (day: string) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
        assert.equal(scheduleRuleDue(workdays, '2026-12-19', 9, weekdays), false);
        assert.equal(scheduleRuleDue(workdays, '2026-12-21', 9, weekdays), true);
    });
});

describe('run outcome', () => {
    const r = (status: ActionResult['status']): ActionResult => ({ type: 'notify', status, message: '' });

    it('is done when nothing failed, failed when nothing was done, partial otherwise', () => {
        assert.equal(runOutcome([r('done'), r('skipped')]), 'done');
        assert.equal(runOutcome([r('failed'), r('skipped')]), 'failed');
        assert.equal(runOutcome([r('done'), r('failed')]), 'partial');
    });

    it('sums the actions up', () => {
        assert.equal(runSummary([r('done'), r('skipped'), r('failed')]), '1 of 3 actions done, 1 failed');
        assert.equal(runSummary([r('done')]), '1 of 1 action done');
    });
});

describe('stored triggers', () => {
    it('round-trips every trigger through its columns', () => {
        const triggers: WorkflowTrigger[] = [
            { type: 'created' },
            { type: 'updated' },
            { type: 'saved' },
            { type: 'fieldChanged', fields: ['status', 'po_number'] },
            { type: 'ownerChanged' },
            { type: 'converted' },
            { type: 'deleted' },
            { type: 'restored' },
            { type: 'date', field: 'renewalDate', days: 30, direction: 'before', hour: 10 },
            { type: 'schedule', frequency: 'weekly', dayOfPeriod: 5, hour: 18 },
            { type: 'schedule', frequency: 'daily', dayOfPeriod: null, hour: 7 },
        ];
        for (const trigger of triggers) assert.deepEqual(triggerOf(triggerColumns(trigger)), trigger);
        assert.deepEqual(triggerColumns({ type: 'created' }), { trigger: 'created', triggerJson: null });
    });

    it('falls back safely on a damaged row', () => {
        assert.deepEqual(triggerOf({ trigger: 'nonsense', triggerJson: '{' }), { type: 'created' });
    });
});

describe('request shapes', () => {
    const base = { module: 'leads', name: 'Welcome', trigger: { type: 'created' }, actions: [{ type: 'notify', owner: true, title: 'New lead {{lead.name}}' }] };

    it('fills the defaults of a rule', () => {
        const rule = ruleCreateSchema.parse(base);
        assert.equal(rule.isActive, true);
        assert.equal(rule.runOnce, false);
        assert.equal(rule.dailyCap, 500);
        assert.deepEqual(rule.conditions, { match: 'all', conditions: [] });
        assert.equal(rule.description, null);
        assert.deepEqual(rule.actions[0], { type: 'notify', owner: true, manager: false, users: [], roleIds: [], title: 'New lead {{lead.name}}', message: '' });
    });

    it('needs at least one action and at most ten', () => {
        assert.equal(ruleCreateSchema.safeParse({ ...base, actions: [] }).success, false);
        assert.equal(ruleCreateSchema.safeParse({ ...base, actions: Array.from({ length: 11 }, () => base.actions[0]) }).success, false);
    });

    it('checks date and field-changed triggers', () => {
        assert.equal(triggerSchema.safeParse({ type: 'date', field: 'closeDate', days: 3, direction: 'before', hour: 24 }).success, false);
        assert.equal(triggerSchema.safeParse({ type: 'date', field: 'closeDate', days: 366, direction: 'after', hour: 9 }).success, false);
        assert.equal(triggerSchema.safeParse({ type: 'fieldChanged', fields: [] }).success, false);
        assert.deepEqual(triggerSchema.parse({ type: 'fieldChanged', fields: ['status', 'status'] }), { type: 'fieldChanged', fields: ['status'] });
    });

    it('checks scheduled triggers', () => {
        assert.deepEqual(triggerSchema.parse({ type: 'schedule', frequency: 'daily', dayOfPeriod: 4, hour: 9 }), { type: 'schedule', frequency: 'daily', dayOfPeriod: null, hour: 9 });
        assert.deepEqual(triggerSchema.parse({ type: 'schedule', frequency: 'monthly', dayOfPeriod: 31, hour: 18 }), { type: 'schedule', frequency: 'monthly', dayOfPeriod: 31, hour: 18 });
        assert.equal(triggerSchema.safeParse({ type: 'schedule', frequency: 'weekly', hour: 9 }).success, false);
        assert.equal(triggerSchema.safeParse({ type: 'schedule', frequency: 'weekly', dayOfPeriod: 8, hour: 9 }).success, false);
        assert.equal(triggerSchema.safeParse({ type: 'schedule', frequency: 'monthly', dayOfPeriod: 29, hour: 9 }).success, false);
        assert.equal(triggerSchema.safeParse({ type: 'schedule', frequency: 'hourly', hour: 9 }).success, false);
        assert.deepEqual(triggerSchema.parse({ type: 'deleted' }), { type: 'deleted' });
    });

    it('has no limit on long texts', () => {
        const message = 'x'.repeat(20_000);
        const parsed = actionSchema.parse({ type: 'notify', owner: true, title: 'Hi', message });
        assert.equal(parsed.type === 'notify' && parsed.message.length, 20_000);
    });
});

describe('activity types', () => {
    it('offers the active Followup Type options except Note', () => {
        const configs = {
            fieldsByModule: { activities: [{ fieldKey: 'followupType', isDeleted: false, dropdownCategoryId: 'c1', dropdownCategoryKey: 'shared_followup_type' }] },
            categories: [
                {
                    id: 'c1',
                    key: 'shared_followup_type',
                    options: [
                        { value: 'Call', label: 'Call', isActive: true },
                        { value: 'Note', label: 'Note', isActive: true },
                        { value: 'Task', label: 'Task', isActive: true },
                        { value: 'Fax', label: 'Fax', isActive: false },
                    ],
                },
            ],
        } as unknown as FormConfigsPayload;
        assert.deepEqual(activityTypesOf(configs).map((t) => t.value), ['Call', 'Task']);
    });
});

describe('webhook addresses', () => {
    it('takes public https addresses only', () => {
        assert.equal(webhookUrlProblem('https://hooks.example.com/crm?token=abc'), null);
        assert.match(webhookUrlProblem('http://hooks.example.com') ?? '', /https/);
        assert.match(webhookUrlProblem('ftp://example.com') ?? '', /https/);
        assert.match(webhookUrlProblem('not a url') ?? '', /full address/);
        assert.match(webhookUrlProblem('https://user:pw@example.com') ?? '', /password/);
        assert.match(webhookUrlProblem('https://example.com:8443/x') ?? '', /port/);
    });

    it('refuses the CRM’s own network', () => {
        for (const url of ['https://localhost/x', 'https://127.0.0.1/x', 'https://10.1.2.3/x', 'https://192.168.1.5/', 'https://169.254.169.254/latest', 'https://[::1]/', 'https://intranet/', 'https://crm.local/']) {
            assert.match(webhookUrlProblem(url) ?? '', /public/, url);
        }
    });

    it('tells public addresses from private ones', () => {
        assert.equal(isPublicAddress('8.8.8.8'), true);
        assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
        for (const ip of ['10.0.0.1', '172.20.1.1', '192.168.0.1', '127.0.0.1', '100.64.0.1', '0.0.0.0', 'fd00::1', 'fe80::1', '::1', '::ffff:10.0.0.1', 'not-an-ip']) {
            assert.equal(isPublicAddress(ip), false, ip);
        }
    });

    it('refuses IPv6 forms that carry an IPv4 address inside (code review S13)', () => {
        for (const ip of ['::7f00:1', '::127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '64:ff9b:1::a00:1', '2002:a00:1::1', '2001:0:4136:e378::1']) {
            assert.equal(isPublicAddress(ip), false, ip);
        }
        assert.equal(isPublicAddress('2001:4860:4860::8888'), true, 'an ordinary public 2001: address');
    });

    it('never connects to an address it refuses', async () => {
        const result = await postWebhook('https://10.0.0.1/hook', {}, {});
        assert.deepEqual(result, { ok: false, status: 0, message: 'The address must be a public one.' });
    });
});

describe('more actions (CRM-632)', () => {
    it('fills settings added since an action was saved with what it did then', () => {
        assert.deepEqual(withActionDefaults({ type: 'sendEmail', templateId: 't1' }), {
            type: 'sendEmail',
            templateId: 't1',
            customer: true,
            owner: false,
            manager: false,
            users: [],
            roleIds: [],
            addresses: [],
            cc: [],
            fromOwner: false,
        });
        assert.deepEqual(withActionDefaults({ type: 'setField', fieldKey: 'status', value: 'Hot' }), { type: 'setField', fieldKey: 'status', value: 'Hot', from: 'value', sourceField: null, days: null });
        assert.deepEqual(withActionDefaults({ type: 'assign', username: 'asha' }), { type: 'assign', mode: 'user', username: 'asha', users: [], relation: null });
        assert.deepEqual(withActionDefaults({ type: 'webhook', url: 'https://x.example/h' }), { type: 'webhook', url: 'https://x.example/h', method: 'POST', headers: [], body: null, signed: false, signingId: null, signingKid: null });
    });

    it('takes turns, skipping people who are no longer active', () => {
        const users = ['asha', 'ravi', 'meena'];
        const all = new Set(users);
        assert.equal(nextInTurn(users, null, all), 'asha');
        assert.equal(nextInTurn(users, 'asha', all), 'ravi');
        assert.equal(nextInTurn(users, 'meena', all), 'asha');
        assert.equal(nextInTurn(users, 'asha', new Set(['asha', 'meena'])), 'meena');
        assert.equal(nextInTurn(users, 'gone', all), 'asha');
        assert.equal(nextInTurn(users, 'asha', new Set()), null);
    });

    it('checks the shapes of the new settings', () => {
        const email = actionSchema.parse({ type: 'sendEmail', templateId: 't1', customer: false, addresses: ['Ops@Example.com', 'ops@example.com'], cc: ['boss@example.com'] });
        assert.equal(email.type === 'sendEmail' && email.addresses.join(), 'ops@example.com');
        assert.equal(actionSchema.safeParse({ type: 'sendEmail', templateId: 't1', addresses: ['not an email'] }).success, false);
        assert.equal(actionSchema.safeParse({ type: 'webhook', url: 'https://x.example', headers: [{ name: 'Bad Header', value: '1' }] }).success, false);
        const hook = actionSchema.parse({ type: 'webhook', url: 'https://x.example', method: 'PATCH', headers: [{ name: 'Authorization', value: 'Bearer t' }], body: '  ' });
        assert.deepEqual(hook, { type: 'webhook', url: 'https://x.example', method: 'PATCH', headers: [{ name: 'Authorization', value: 'Bearer t' }], body: null, signed: false, signingId: null, signingKid: null });
        assert.equal(actionSchema.safeParse({ type: 'addNote', text: '   ' }).success, false);
        const set = actionSchema.parse({ type: 'setField', fieldKey: 'nextFollowupDate', from: 'today', days: 7 });
        assert.equal(set.type === 'setField' && set.days, 7);
        assert.equal(actionSchema.safeParse({ type: 'setField', fieldKey: 'x', from: 'today', days: 4000 }).success, false);
        assert.equal(actionSchema.safeParse({ type: 'createRecord', targetModule: 'quotations', fields: [{ fieldKey: 'x', value: 'y' }] }).success, false);
        assert.equal(actionSchema.safeParse({ type: 'createRecord', targetModule: 'contracts', fields: [], copy: true }).success, true);
        assert.equal(actionSchema.safeParse({ type: 'createRecord', targetModule: 'tickets', fields: [] }).success, false);
    });
});

describe('create a record and signed webhooks (CRM-635)', () => {
    const field = (fieldKey: string, label: string, fieldType: string, extra: Record<string, unknown> = {}) => ({
        fieldKey,
        label,
        fieldType,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isDeleted: false,
        isRequired: false,
        dropdownCategoryId: null,
        ...extra,
    });
    const configs = {
        fieldsByModule: {
            tickets: [
                field('ticketSubject', 'Ticket Subject', 'text', { isRequired: true }),
                field('ticketPriority', 'Ticket Priority', 'select', { dropdownCategoryId: 'prio' }),
                field('dueDate', 'Due Date', 'datetime', { isRequired: true }),
                field('assignedTo', 'Assigned To', 'select', { isRequired: true }),
                field('region', 'Region', 'text', { isSystem: false }),
            ],
        },
        categories: [{ id: 'prio', key: 'ticket_priority', options: [{ value: 'High', label: 'High', isActive: true }, { value: 'Low', label: 'Low', isActive: true }] }],
    } as unknown as FormConfigsPayload;
    const at = (...path: string[]) => ['actions', '0', ...path];

    it('lists the form fields and the options of their dropdowns', () => {
        const tickets = createTargets(configs, 'leads').find((t) => t.module === 'tickets');
        assert.equal(tickets?.label, 'Ticket');
        assert.deepEqual(tickets?.fields.find((f) => f.key === 'ticketPriority')?.options, ['High', 'Low']);
    });

    it('asks for the required fields, except the owner when the record has one', () => {
        const action = { targetModule: 'tickets' as const, fields: [{ fieldKey: 'ticketSubject', value: 'Renewal for {{name}}', days: null }], copy: false, products: [] };
        const withOwner = createRecordProblems(action, configs, 'leads', true, at);
        assert.equal(withOwner.length, 1);
        assert.match(withOwner[0].message, /Due Date/);
        assert.doesNotMatch(withOwner[0].message, /Assigned To/);
        assert.match(createRecordProblems(action, configs, 'leads', false, at)[0].message, /Assigned To/);
        const badDays = { targetModule: 'tickets' as const, fields: [{ fieldKey: 'ticketSubject', value: '', days: 2 }], copy: false, products: [] };
        assert.deepEqual(createRecordProblems(badDays, configs, 'leads', true, at)[0].path, ['actions', '0', 'fields', '0', 'days']);
    });

    it('reads the values like import cells, with today plus days and the owner', () => {
        const action = {
            targetModule: 'tickets' as const,
            fields: [
                { fieldKey: 'ticketSubject', value: 'Call {{name}}', days: null },
                { fieldKey: 'ticketPriority', value: 'high', days: null },
                { fieldKey: 'dueDate', value: '', days: 3 },
                { fieldKey: 'region', value: 'North', days: null },
            ],
        };
        const payload = createRecordPayload(action, configs, (t) => t.replace('{{name}}', 'ACME'), { today: '2026-12-18', now: '2026-12-18T10:20' }, 'asha');
        assert.deepEqual(payload, { ticketSubject: 'Call ACME', ticketPriority: 'High', dueDate: '2026-12-21T11:00', assignedTo: 'asha', customFields: { region: 'North' } });
    });

    it('signs the body with a secret derived from the signing id', () => {
        const key = Buffer.alloc(32, 7);
        const secret = webhookSigningSecret(key, 'abc');
        assert.equal(secret, webhookSigningSecret(key, 'abc'));
        assert.notEqual(secret, webhookSigningSecret(key, 'abd'));
        assert.match(secret, /^whsec_/);
        const headers = signatureHeaders(secret, '{"a":1}', new Date(1_700_000_000_000));
        assert.equal(headers['X-CRM-Timestamp'], '1700000000');
        const expected = createHmac('sha256', secret).update('1700000000.{"a":1}').digest('hex');
        assert.equal(headers['X-CRM-Signature'], `sha256=${expected}`);
    });
});

describe('flow: waits and branches (CRM-636)', () => {
    it('reads a stored wait and works out when it ends', () => {
        assert.deepEqual(withActionDefaults({ type: 'wait', amount: 3, unit: 'days' }), { type: 'wait', amount: 3, unit: 'days', recheck: true });
        const from = new Date('2026-12-18T10:00:00Z');
        assert.equal(waitUntil(from, { amount: 3, unit: 'days' }).toISOString(), '2026-12-21T10:00:00.000Z');
        assert.equal(waitUntil(from, { amount: 5, unit: 'hours' }).toISOString(), '2026-12-18T15:00:00.000Z');
    });

    it('checks how long a wait may be', () => {
        assert.equal(actionSchema.safeParse({ type: 'wait', amount: 400, unit: 'days' }).success, false);
        assert.equal(actionSchema.safeParse({ type: 'wait', amount: 400, unit: 'hours' }).success, true);
        assert.equal(actionSchema.safeParse({ type: 'wait', amount: 0, unit: 'hours' }).success, false);
    });

    it('takes "Otherwise" actions and the stop switch, empty and off by default', () => {
        const base = { module: 'leads', name: 'R', trigger: { type: 'created' }, actions: [{ type: 'notify', owner: true, title: 'Hi' }] };
        const parsed = ruleCreateSchema.parse(base);
        assert.deepEqual(parsed.elseActions, []);
        assert.equal(parsed.stopLater, false);
        assert.equal(ruleCreateSchema.parse({ ...base, elseActions: [{ type: 'notify', owner: true, title: 'No' }], stopLater: true }).elseActions.length, 1);
        const rule = { actions: [{ type: 'addNote' as const, text: 'a' }], elseActions: [{ type: 'addNote' as const, text: 'b' }] };
        assert.equal(branchActions(rule, 'else')[0], rule.elseActions[0]);
    });
});

describe('workflow tools (CRM-637)', () => {
    it('says which conditions a skipped run missed', () => {
        const label = (k: string) => ({ rating: 'Rating', status: 'Status' })[k] ?? k;
        const rule = (field: string, matched: boolean) => ({ path: [0], field, op: 'in' as const, matched });
        assert.equal(notMetText([rule('rating', false), rule('status', true)], label), 'Conditions not met: Rating');
        assert.equal(notMetText([rule('rating', false), rule('rating', false), rule('status', false)], label), 'Conditions not met: Rating, Status');
        assert.equal(notMetText(['a', 'b', 'c', 'd', 'e'].map((f) => rule(f, false)), label), 'Conditions not met: a, b, c and 2 more');
        assert.equal(notMetText([], label), 'Conditions not met');
    });

    it('names a copy and keeps it within the name limit', () => {
        assert.equal(copyNameOf('Hot leads'), 'Copy of Hot leads');
        assert.equal(copyNameOf('x'.repeat(120)).length, 120);
    });

    it('reads every part of a stored run detail, and older rows without them', () => {
        const detail = parseRunDetail(JSON.stringify({ trigger: 'manual', record: 'LD-1', depth: 1, conditions: [], actions: [], branch: 'else', resumed: true, waitingUntil: '2026-12-19T10:00:00.000Z', startedBy: 'asha' }));
        assert.equal(detail.branch, 'else');
        assert.equal(detail.resumed, true);
        assert.equal(detail.waitingUntil, '2026-12-19T10:00:00.000Z');
        assert.equal(detail.startedBy, 'asha');
        assert.deepEqual(parseRunDetail('{"trigger":"created"}'), { trigger: 'created', record: '', depth: 1, conditions: [], actions: [] });
        assert.deepEqual(parseRunDetail('not json'), { trigger: '', record: '', depth: 1, conditions: [], actions: [] });
    });

    it('logs runs that don’t match only when asked', () => {
        const base = { module: 'leads', name: 'R', trigger: { type: 'created' }, actions: [{ type: 'notify', owner: true, title: 'Hi' }] };
        assert.equal(ruleCreateSchema.parse(base).logSkipped, false);
        assert.equal(ruleCreateSchema.parse({ ...base, logSkipped: true }).logSkipped, true);
    });

    it('runs on a selection of distinct records', () => {
        assert.deepEqual(runBodySchema.parse({ module: 'leads', ruleId: 'r1', ids: ['a', 'b', 'a'] }).ids, ['a', 'b']);
        assert.equal(runBodySchema.safeParse({ module: 'leads', ruleId: 'r1', ids: [] }).success, false);
        assert.equal(runBodySchema.safeParse({ module: 'leads', ruleId: '', ids: ['a'] }).success, false);
    });

    it('offers only the templates a module can use, each a valid rule body', () => {
        const dateField = { key: 'endDate', label: 'Contract End Date', kind: 'date' as const };
        const days = { key: 'unmodifiedDays', label: 'Unmodified Since (Days)', kind: 'days' as const };
        const contracts = workflowTemplates({ module: 'contracts', noun: 'contract', plural: 'contracts', fields: [dateField, days], hasOwner: true, ownerSettable: true, deletable: true, activityTypes: [{ value: 'Call' }] });
        assert.deepEqual(
            contracts.map((t) => t.key),
            ['new-record-follow-up', 'assigned-alert', 'date-reminder', 'untouched-weekly', 'deleted-alert', 'send-to-system'],
        );
        const reminder = contracts.find((t) => t.key === 'date-reminder');
        assert.deepEqual(reminder?.rule.trigger, { type: 'date', field: 'endDate', days: 30, direction: 'before', hour: 9 });
        // No owner, no activities, no date field: only the web address template.
        const products = workflowTemplates({ module: 'products', noun: 'product', plural: 'products', fields: [], hasOwner: false, ownerSettable: false, deletable: true, activityTypes: [] });
        assert.deepEqual(
            products.map((t) => t.key),
            ['send-to-system'],
        );
        assert.equal(products[0].rule.name, 'Send products to another system');
        // Development projects (CRM-638): a reminder before the Expected Close Date.
        const projects = workflowTemplates({
            module: 'development-projects',
            noun: 'development project',
            plural: 'development projects',
            fields: [{ key: 'expectedCloseDate', label: 'Expected Close Date', kind: 'date' }],
            hasOwner: true,
            ownerSettable: true,
            deletable: true,
            activityTypes: [],
        });
        assert.equal(projects.find((t) => t.key === 'date-reminder')?.rule.name, 'Project due soon');
        // Sub-opportunities (CRM-640): their owner is the opportunity's and they are never deleted, so no owner or
        // deleted templates; an alert when one is marked Closed Won.
        const subs = workflowTemplates({
            module: 'sub-opportunities',
            noun: 'sub-opportunity',
            plural: 'sub-opportunities',
            fields: [{ key: 'status', label: 'Status', kind: 'text' }, days],
            hasOwner: true,
            ownerSettable: false,
            deletable: false,
            activityTypes: [],
        });
        assert.deepEqual(
            subs.map((t) => t.key),
            ['untouched-weekly', 'invoice-raised-alert', 'send-to-system'],
        );
        const raised = subs.find((t) => t.key === 'invoice-raised-alert');
        assert.deepEqual(raised?.rule.trigger, { type: 'fieldChanged', fields: ['status'] });
        assert.equal(ruleCreateSchema.safeParse({ module: 'sub-opportunities', ...raised?.rule }).success, true);
        assert.match(raised?.rule.actions[0].type === 'notify' ? raised.rule.actions[0].message : '', /^\{\{subOpportunity\.subOpportunityCode\}\}: invoice \{\{subOpportunity\.invoiceNo\}\}/);
        // Each one parses as a rule body (the web address is left for the admin to fill in).
        for (const t of contracts.filter((x) => x.key !== 'send-to-system')) {
            const parsed = ruleCreateSchema.safeParse({ module: 'contracts', ...t.rule });
            assert.equal(parsed.success, true, `${t.key}: ${parsed.error?.message ?? ''}`);
        }
        assert.match(contracts[1].rule.actions[0].type === 'notify' ? contracts[1].rule.actions[0].message : '', /\{\{contract\.contractNumber\}\} is now yours/);
    });
});

describe('create contracts and opportunities (CRM-645)', () => {
    const field = (fieldKey: string, label: string, fieldType: string, extra: Record<string, unknown> = {}) => ({
        fieldKey,
        label,
        fieldType,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isDeleted: false,
        isRequired: false,
        dropdownCategoryId: null,
        ...extra,
    });
    const configs = {
        fieldsByModule: {
            contracts: [
                field('contractTitle', 'Contract Title', 'select', { isRequired: true }),
                field('status', 'Status', 'select', { isRequired: true, dropdownCategoryId: 'cs' }),
                field('assignedTo', 'Contract Manager', 'lookup', { isRequired: true }),
                field('organizationName', 'Organization Name', 'lookup', { isRequired: true }),
                field('contact', 'Contact Person', 'lookup', { isRequired: true }),
                field('startDate', 'Contract Start Date', 'date'),
            ],
            opportunities: [
                field('organizationName', 'Organization name', 'text', { isRequired: true }),
                field('contact', 'Contact', 'lookup', { isRequired: true }),
                field('salesStage', 'Sales Stage', 'select', { isRequired: true, dropdownCategoryId: 'ss' }),
                field('nextFollowupDate', 'Next Followup Date', 'datetime'),
                field('assignedTo', 'Assigned to', 'lookup', { isRequired: true }),
            ],
        },
        categories: [
            { id: 'cs', key: 'contract_status', options: [{ value: 'Not Started', label: 'Not Started', isActive: true }] },
            { id: 'ss', key: 'opportunity_sales_stage', options: [{ value: 'Prospecting', label: 'Prospecting', isActive: true }] },
        ],
    } as unknown as FormConfigsPayload;
    const at = (...path: string[]) => ['actions', '0', ...path];
    const status = { fieldKey: 'status', value: 'Not Started', days: null };

    it('offers the copy only where the record can be copied, and products for opportunities', () => {
        const fromOpportunity = createTargets(configs, 'opportunities');
        assert.equal(fromOpportunity.find((t) => t.module === 'contracts')?.copy?.label, 'Copy from this opportunity');
        assert.equal(fromOpportunity.find((t) => t.module === 'opportunities')?.products, true);
        assert.equal(fromOpportunity.find((t) => t.module === 'contracts')?.products, false);
        assert.equal(createTargets(configs, 'contracts').find((t) => t.module === 'opportunities')?.copy?.label, 'Copy from this contract');
        assert.equal(createTargets(configs, 'tickets').find((t) => t.module === 'contracts')?.copy, null);
    });

    it('counts what the copy fills as set, and asks an opportunity for products', () => {
        const contract = { targetModule: 'contracts' as const, fields: [status], copy: true, products: [] };
        assert.deepEqual(createRecordProblems(contract, configs, 'opportunities', true, at), []);
        // From a ticket there is nothing to copy: the copy is refused and the form's fields are asked for.
        const fromTicket = createRecordProblems(contract, configs, 'tickets', true, at);
        assert.deepEqual(fromTicket[0].path, ['actions', '0', 'copy']);
        assert.match(fromTicket[1].message, /Contract Title, Organization Name, Contact Person/);
        const opportunity = { targetModule: 'opportunities' as const, fields: [{ fieldKey: 'salesStage', value: 'Prospecting', days: null }], copy: false, products: [] };
        const noLines = createRecordProblems({ ...opportunity, fields: [...opportunity.fields, { fieldKey: 'organizationName', value: 'ACME', days: null }, { fieldKey: 'contact', value: 'Asha', days: null }] }, configs, 'tickets', true, at);
        assert.deepEqual(noLines.map((e) => e.path), [['actions', '0', 'products']]);
        const twice = createRecordProblems({ ...opportunity, copy: true, products: [{ productId: 'p1', quantity: 1 }, { productId: 'p1', quantity: 2 }] }, configs, 'opportunities', true, at);
        assert.deepEqual(twice.map((e) => e.path), [['actions', '0', 'products', '1', 'productId']]);
        assert.match(createRecordProblems({ ...contract, products: [{ productId: 'p1', quantity: 1 }] }, configs, 'opportunities', true, at)[0].message, /has no line items/);
    });

    it('makes one contract per Contract Title, with its serial, skipping titles already made', () => {
        const line = (title: string | null, serial: string | null, create = 'Yes') => ({ tallySerialNo: serial, product: title === null ? null : { contractCreate: create, contractTitle: title } });
        const lines = [line(null, '700000001'), line('Tally AMC', null), line('tally amc', '711111111, 722222222'), line('Cloud', '733333333'), line('Silver', '744444444', 'No')];
        assert.deepEqual(contractPlan(lines, null, []), {
            create: [
                { contractTitle: 'Tally AMC', tallySerialNo: '711111111' },
                { contractTitle: 'Cloud', tallySerialNo: '733333333' },
            ],
            existing: [],
        });
        assert.deepEqual(contractPlan(lines, null, ['TALLY AMC ']), { create: [{ contractTitle: 'Cloud', tallySerialNo: '733333333' }], existing: ['Tally AMC'] });
        // A title the action sets: one contract, its serial as the contract form picks it.
        assert.deepEqual(contractPlan(lines, 'Cloud', []).create, [{ contractTitle: 'Cloud', tallySerialNo: '733333333' }]);
        assert.deepEqual(contractPlan(lines, 'Support', []).create, [{ contractTitle: 'Support', tallySerialNo: '700000001' }]);
        assert.deepEqual(contractPlan([line('Silver', '1', 'No')], null, []), { create: [], existing: [] });
    });

    it('puts the copied values under the ones the action sets', () => {
        const copied = { organizationName: 'ACME', organizationId: 'o1', contact: 'Asha', contactId: 'c1', opportunityId: 'p1', opportunity: 'Tally', invoiceNo: '' };
        assert.deepEqual(withCopiedValues({ status: 'Active', customFields: {} }, copied), {
            status: 'Active',
            customFields: {},
            organizationName: 'ACME',
            organizationId: 'o1',
            contact: 'Asha',
            contactId: 'c1',
            opportunityId: 'p1',
            opportunity: 'Tally',
        });
        // A contact the action names is linked by that name, not the copied id.
        const own = withCopiedValues({ contact: 'Ravi', customFields: {} }, copied);
        assert.equal(own.contact, 'Ravi');
        assert.equal('contactId' in own, false);
        assert.equal(own.organizationId, 'o1');
    });

    it('prices a named product from the catalog and refuses one it cannot price', () => {
        const product = { id: 'p1', productName: 'Tally Prime', mrp: 18000, taxRate: 'GST 18%', description: 'Single user', status: 'Active', isDeleted: false };
        assert.equal(catalogProductProblem(product), null);
        assert.deepEqual(catalogLine(product, 2, '712345678'), {
            productId: 'p1',
            productName: 'Tally Prime',
            quantity: 2,
            rate: 18000,
            taxRate: '18%',
            discount: 0,
            discountType: 'percentage',
            description: 'Single user',
            tallySerialNo: '712345678',
        });
        assert.match(catalogProductProblem({ ...product, mrp: null }) ?? '', /no MRP/);
        assert.match(catalogProductProblem({ ...product, taxRate: '' }) ?? '', /no Tax Rate/);
        assert.match(catalogProductProblem({ ...product, status: 'Inactive' }) ?? '', /Inactive/);
        assert.match(catalogProductProblem(undefined) ?? '', /no longer in the Product Catalog/);
    });

    it("splits a new opportunity's follow-up into its date and time", () => {
        const action = { targetModule: 'opportunities' as const, fields: [{ fieldKey: 'nextFollowupDate', value: '', days: 2 }] };
        const payload = createRecordPayload(action, configs, (t) => t, { today: '2026-12-18', now: '2026-12-18T10:20' }, 'asha');
        assert.equal(payload.nextFollowupDate, '2026-12-20');
        assert.equal(payload.nextFollowupTime, '11:00');
    });

    it('reads stored actions saved before the copy and products', () => {
        const stored = withActionDefaults({ type: 'createRecord', targetModule: 'tickets', fields: [{ fieldKey: 'ticketSubject', value: 'x', days: null }] });
        assert.equal(stored.type === 'createRecord' && stored.copy, false);
        assert.deepEqual(stored.type === 'createRecord' && stored.products, []);
    });

    it('offers the Closed Won contract and the renewal opportunity templates', () => {
        const base = { hasOwner: true, ownerSettable: true, deletable: true, activityTypes: [] };
        const opportunities = workflowTemplates({
            ...base,
            module: 'opportunities',
            noun: 'opportunity',
            plural: 'opportunities',
            fields: [{ key: 'salesStage', label: 'Sales Stage', kind: 'text' }],
            createTargets: createTargets(configs, 'opportunities'),
        });
        const contract = opportunities.find((t) => t.key === 'closed-won-contract');
        assert.equal(contract?.rule.name, 'Create a contract when an opportunity is Closed Won');
        assert.deepEqual(contract?.rule.conditions.conditions, [{ field: 'salesStage', op: 'equals', value: 'Closed Won' }]);
        const create = contract?.rule.actions[0];
        assert.deepEqual(create, { type: 'createRecord', targetModule: 'contracts', fields: [status, { fieldKey: 'startDate', value: '', days: 0 }], copy: true, products: [] });
        assert.equal(ruleCreateSchema.safeParse({ module: 'opportunities', ...contract?.rule }).success, true);
        assert.deepEqual(create && create.type === 'createRecord' ? createRecordProblems(create, configs, 'opportunities', true, at) : null, []);
        const contracts = workflowTemplates({
            ...base,
            module: 'contracts',
            noun: 'contract',
            plural: 'contracts',
            fields: [{ key: 'endDate', label: 'Contract End Date', kind: 'date' }],
            createTargets: createTargets(configs, 'contracts'),
        });
        const renewal = contracts.find((t) => t.key === 'renewal-opportunity');
        assert.deepEqual(renewal?.rule.actions[0], {
            type: 'createRecord',
            targetModule: 'opportunities',
            fields: [{ fieldKey: 'salesStage', value: 'Prospecting', days: null }],
            copy: true,
            products: [],
        });
        assert.equal(ruleCreateSchema.safeParse({ module: 'contracts', ...renewal?.rule }).success, true);
        // Without the targets (or from a module that can't be copied) neither is offered.
        assert.equal(workflowTemplates({ ...base, module: 'opportunities', noun: 'opportunity', plural: 'opportunities', fields: [] }).some((t) => t.key === 'closed-won-contract'), false);
    });
});
