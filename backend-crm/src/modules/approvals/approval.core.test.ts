import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscountOver } from '../discount-policy/discountPolicy.core.js';
import { evaluateConditions, validateConditions, type ConditionField, type ConditionGroup } from '../conditions/core/conditions.js';
import {
    approvalFields,
    approvalRecord,
    conditionFieldKeys,
    describeStep,
    figuresOfReasons, fingerprintOf,
    gateOfStatus,
    gateState,
    heldText,
    mayRecall,
    policyFigures,
    matchedReasons,
    parseHolds,
    statusOfGate,
    statusOfRequest,
    stepIsEmpty,
    stepOutcome,
    usesChangeOperator,
    withPolicyReasons,
    type ApprovalStep,
} from './approval.core.js';
import { parseSteps } from './approval.processes.js';
import { APPROVAL_STATUS_VALUES } from './approval.constants.js';

const get = (record: unknown, key: string) => (record as Record<string, unknown>)[key];
const context = { today: '2026-12-11', timeZone: 'Asia/Kolkata', getValue: get };

const quotation = {
    quotationCode: 'QT-1004',
    lumpSumDiscount: 500,
    grandTotal: 1000,
    exchangeRate: 90,
    lineItems: [
        { grossAmount: 2000, discount: 10, discountType: 'percentage', discountAmount: 200 },
        { grossAmount: 1000, discount: 250, discountType: 'amount', discountAmount: 250 },
        { grossAmount: 0, discount: 50, discountType: 'amount', discountAmount: 0 },
    ],
};

describe('approvalRecord', () => {
    it('works out the discount figures of a record with line items', () => {
        const record = approvalRecord('quotations', quotation);
        assert.equal(record.maxLineDiscountPercent, 25);
        // (200 + 250 + 500) of 3000.
        assert.equal(record.totalDiscountPercent, 31.67);
        assert.equal(record.lumpSumDiscount, 500);
        assert.equal(record.grandTotalInr, 90000);
    });

    it('reads a rupee record at rate 1 and leaves other modules alone', () => {
        assert.equal(approvalRecord('opportunities', { grandTotal: 1234.5, lineItems: [] }).grandTotalInr, 1234.5);
        const lead = { name: 'A' };
        assert.equal(approvalRecord('leads', lead), lead);
    });
});

describe('approvalFields', () => {
    const base: ConditionField[] = [{ key: 'status', label: 'Status', kind: 'text' }];
    it('adds the line item figures only where the module has line items', () => {
        assert.deepEqual(
            approvalFields('quotations', base).map((f) => f.key),
            ['status', 'maxLineDiscountPercent', 'totalDiscountPercent', 'lumpSumDiscount', 'grandTotalInr'],
        );
        // The discount policy checks opportunities only (CRM-696).
        assert.deepEqual(
            approvalFields('opportunities', base).map((f) => f.key),
            ['status', 'maxLineDiscountPercent', 'totalDiscountPercent', 'lumpSumDiscount', 'grandTotalInr', 'discountPolicyBreach', 'discountProductBreach', 'discountBenefitBreach'],
        );
        assert.deepEqual(approvalFields('tickets', base), base);
    });
    it('offers Over the Discount Policy as a Yes / No field (CRM-668)', () => {
        const fields = approvalFields('opportunities', base);
        const over: ConditionGroup = { match: 'all', conditions: [{ field: 'discountPolicyBreach', op: 'is', value: 'yes' }] };
        assert.deepEqual(validateConditions(over, fields), []);
        assert.equal(validateConditions({ match: 'all', conditions: [{ field: 'discountPolicyBreach', op: 'not_empty' }] }, fields).length, 1);
        assert.equal(evaluateConditions(over, { discountPolicyBreach: true }, fields, context).matched, true);
        assert.equal(evaluateConditions(over, { discountPolicyBreach: false }, fields, context).matched, false);
    });
    it('keeps a form field of the same key', () => {
        const own: ConditionField[] = [{ key: 'lumpSumDiscount', label: 'Lump Sum', kind: 'number' }];
        assert.equal(approvalFields('quotations', own).filter((f) => f.key === 'lumpSumDiscount').length, 1);
    });
});

const conditions: ConditionGroup = {
    match: 'any',
    conditions: [
        { field: 'maxLineDiscountPercent', op: 'gt', value: '10' },
        { match: 'all', conditions: [{ field: 'grandTotalInr', op: 'gt', value: '500000' }, { field: 'status', op: 'equals', value: 'Open' }] },
    ],
};

describe('conditions of a process', () => {
    it('lists each tested field once', () => {
        assert.deepEqual(conditionFieldKeys(conditions), ['grandTotalInr', 'maxLineDiscountPercent', 'status']);
    });

    it('spots "changed" tests at any depth', () => {
        assert.equal(usesChangeOperator(conditions), false);
        assert.equal(usesChangeOperator({ match: 'all', conditions: [{ match: 'any', conditions: [{ field: 'status', op: 'changed' }] }] }), true);
    });

    it('fingerprints only the tested values, whatever their case', () => {
        const a = fingerprintOf(conditions, { maxLineDiscountPercent: 12, grandTotalInr: 100, status: 'Open', other: 1 }, get);
        const b = fingerprintOf(conditions, { maxLineDiscountPercent: 12, grandTotalInr: 100, status: ' open ', other: 2 }, get);
        const c = fingerprintOf(conditions, { maxLineDiscountPercent: 15, grandTotalInr: 100, status: 'Open' }, get);
        assert.equal(a, b);
        assert.notEqual(a, c);
    });

    it('says which conditions held', () => {
        const fields = approvalFields('quotations', [{ key: 'status', label: 'Status', kind: 'text' }]);
        const record = { maxLineDiscountPercent: 25, grandTotalInr: 90000, status: 'Open' };
        const result = evaluateConditions(conditions, record, fields, context);
        assert.equal(result.matched, true);
        const reasons = matchedReasons(conditions, result.rules, fields);
        assert.equal(reasons.length, 2);
        assert.match(reasons[0], /^Highest Line Discount % .*10$/);
        assert.match(reasons[1], /^Status /);
    });
});

describe('withPolicyReasons (CRM-696)', () => {
    const fields = approvalFields('opportunities', []);
    const over = (field: string, value = 'yes'): ConditionGroup => ({ match: 'any', conditions: [{ field, op: 'is', value }, { field: 'grandTotalInr', op: 'gt', value: '100' }] });
    const gold: DiscountOver = { kind: 'product', productName: 'Gold', asked: 1_500, permissible: 1_000, overBy: 500, askedPercent: 15, permissiblePercent: 10, parts: null, reason: 'Gold: discount 15% is over' };
    const combined: DiscountOver = { ...gold, kind: 'combined', productName: '', askedPercent: null, permissiblePercent: null, parts: { productDiscount: 1_500, commission: 0, lumpSumDiscount: 0 }, reason: 'Combined benefit is over' };
    const breaches = {
        discountProductBreach: { reasons: [gold.reason], over: [gold], figures: 'a' },
        discountBenefitBreach: { reasons: [combined.reason], over: [combined], figures: 'b' },
        discountPolicyBreach: { reasons: [gold.reason, combined.reason], over: [gold, combined], figures: 'a||b' },
    };
    const reasonsOf = (root: ConditionGroup, found: typeof breaches | object) => {
        const record = { grandTotalInr: 500, ...Object.fromEntries(['discountPolicyBreach', 'discountProductBreach', 'discountBenefitBreach'].map((key) => [key, key in found])) };
        return withPolicyReasons(root, matchedReasons(root, evaluateConditions(root, record, fields, context).rules, fields), found);
    };

    it("puts the policy's words in place of the Yes / No condition, keeping the others", () => {
        assert.deepEqual(reasonsOf(over('discountPolicyBreach'), breaches), ['Grand Total (₹) is more than 100', 'Gold: discount 15% is over', 'Combined benefit is over']);
    });

    it('finds the figures behind the sentences of an older request (CRM-740)', () => {
        assert.deepEqual(figuresOfReasons(['OPP-1-S1 is about to be marked as Closed Won', gold.reason, combined.reason], breaches), [gold, combined]);
        assert.deepEqual(figuresOfReasons([combined.reason], breaches), [combined]);
        assert.deepEqual(figuresOfReasons(['Gold: discount 12% is over'], breaches), []);
        assert.deepEqual(figuresOfReasons([gold.reason], {}), []);
    });

    it('names only the check the process tests', () => {
        assert.deepEqual(reasonsOf(over('discountBenefitBreach'), breaches).slice(1), ['Combined benefit is over']);
        assert.deepEqual(reasonsOf(over('discountProductBreach'), breaches).slice(1), ['Gold: discount 15% is over']);
    });

    it('gives the figures of the checks the process tests, each once (CRM-736)', () => {
        assert.deepEqual(policyFigures(over('discountPolicyBreach'), breaches), [gold, combined]);
        assert.deepEqual(policyFigures(over('discountBenefitBreach'), breaches), [combined]);
        assert.deepEqual(policyFigures({ match: 'any', conditions: [over('discountPolicyBreach'), over('discountProductBreach')] }, breaches), [gold, combined]);
        assert.deepEqual(policyFigures(over('grandTotalInr'), breaches), []);
        assert.deepEqual(policyFigures(over('discountPolicyBreach', 'no'), {}), []);
    });

    it('leaves the reasons of a deal within the policy alone', () => {
        assert.deepEqual(reasonsOf(over('discountPolicyBreach', 'no'), {}), ['Over the Discount Policy is No', 'Grand Total (₹) is more than 100']);
    });
});

describe('stepOutcome', () => {
    const tasks = (...statuses: ('waiting' | 'approved' | 'rejected' | 'closed')[]) => statuses.map((status) => ({ status }));
    it('passes an "any" step on the first approval', () => {
        assert.equal(stepOutcome('any', tasks('waiting', 'waiting')), 'waiting');
        assert.equal(stepOutcome('any', tasks('approved', 'waiting')), 'approved');
    });
    it('passes an "all" step on the last approval', () => {
        assert.equal(stepOutcome('all', tasks('approved', 'waiting')), 'waiting');
        assert.equal(stepOutcome('all', tasks('approved', 'approved')), 'approved');
    });
    it('rejects on one rejection in either mode', () => {
        assert.equal(stepOutcome('any', tasks('rejected', 'waiting')), 'rejected');
        assert.equal(stepOutcome('all', tasks('approved', 'rejected')), 'rejected');
    });
    it('lets an escalated person stand in for the people still waiting (CRM-650)', () => {
        const escalated = (status: 'waiting' | 'approved' | 'rejected') => ({ status, source: 'escalation' as const });
        // The escalated approval passes an "all" step although someone still waits.
        assert.equal(stepOutcome('all', [...tasks('approved', 'waiting'), escalated('approved')]), 'approved');
        // An escalated person still waiting doesn't hold an "all" step everyone else approved.
        assert.equal(stepOutcome('all', [...tasks('approved', 'approved'), escalated('waiting')]), 'approved');
        assert.equal(stepOutcome('any', [...tasks('waiting'), escalated('rejected')]), 'rejected');
    });
});

describe('gateState', () => {
    const last = (status: 'pending' | 'approved' | 'rejected' | 'recalled' | 'cancelled', fingerprint = 'a') => ({ status, fingerprint });
    it('is open when no process applies', () => {
        assert.equal(gateState(false, 'a', last('rejected')), 'open');
    });
    it('needs a request when nothing was asked, the values changed or the last one was cancelled', () => {
        assert.equal(gateState(true, 'a', null), 'needed');
        assert.equal(gateState(true, 'b', last('approved')), 'needed');
        assert.equal(gateState(true, 'a', last('cancelled')), 'needed');
    });
    it('follows the last request for the same values', () => {
        assert.equal(gateState(true, 'a', last('approved')), 'open');
        assert.equal(gateState(true, 'a', last('rejected')), 'rejected');
        assert.equal(gateState(true, 'a', last('recalled')), 'recalled');
        assert.equal(gateState(true, 'b', last('pending')), 'pending');
    });
});

describe('steps', () => {
    const names = { users: new Map([['asha', 'Asha Rao']]), roles: new Map([[2, 'Sales Manager']]), groups: new Map([[5, 'North']]) };
    const step = (over: Partial<ApprovalStep>): ApprovalStep => ({ manager: false, users: [], roleIds: [], groupIds: [], mode: 'any', ...over });
    it('describes who a step asks', () => {
        assert.equal(describeStep(step({ manager: true }), names), "The requester's manager");
        assert.equal(describeStep(step({ users: ['Asha'] }), names), 'Asha Rao');
        assert.equal(describeStep(step({ users: ['Asha', 'ravi'], mode: 'all' }), names), 'All of: Asha Rao; ravi');
        assert.equal(describeStep(step({ roleIds: [2] }), names), 'Any one of: the role Sales Manager');
        assert.equal(describeStep(step({ groupIds: [5, 9] }), names), 'Any one of: the groups North, #9');
    });
    it('describes a step that mixes kinds of approvers (CRM-650)', () => {
        assert.equal(describeStep(step({ manager: true, users: ['asha'], roleIds: [2] }), names), "Any one of: the requester's manager; Asha Rao; the role Sales Manager");
        assert.equal(describeStep(step({ manager: true, groupIds: [5], mode: 'all' }), names), "All of: the requester's manager; the group North");
    });
    it('knows a step that names nobody', () => {
        assert.equal(stepIsEmpty(step({})), true);
        assert.equal(stepIsEmpty(step({ manager: true })), false);
        assert.equal(stepIsEmpty(step({ groupIds: [5] })), false);
    });
    it('reads stored steps with every list present, old one-kind steps too', () => {
        assert.deepEqual(parseSteps('[{"type":"manager"},{"type":"roles","roleIds":[3],"mode":"all"},{"manager":true,"users":["asha"]}]'), [
            { manager: true, users: [], roleIds: [], groupIds: [], mode: 'any' },
            { manager: false, users: [], roleIds: [3], groupIds: [], mode: 'all' },
            { manager: true, users: ['asha'], roleIds: [], groupIds: [], mode: 'any' },
        ]);
        assert.deepEqual(parseSteps('not json'), []);
    });
});

describe('Approval Status and holds (CRM-652, CRM-653)', () => {
    it('names where a record stands in the words it shows', () => {
        assert.equal(statusOfGate('needed', null), 'Needs Approval');
        assert.equal(statusOfGate('pending', { status: 'pending' }), 'Waiting for Approval');
        assert.equal(statusOfGate('rejected', { status: 'rejected' }), 'Rejected');
        assert.equal(statusOfGate('recalled', { status: 'recalled' }), 'Recalled');
        assert.equal(statusOfGate('open', { status: 'approved' }), 'Approved');
        assert.equal(statusOfGate('open', null), null);
        assert.equal(statusOfRequest('cancelled'), null);
        assert.deepEqual(APPROVAL_STATUS_VALUES.map(gateOfStatus), ['needed', 'pending', 'open', 'rejected', 'recalled']);
        assert.equal(gateOfStatus(null), 'open');
    });
    it('reads a process\'s holds: all of its module\'s when none are stored, only its module\'s otherwise', () => {
        assert.deepEqual(parseHolds('quotations', null), ['pdf', 'email', 'quoteStage']);
        assert.deepEqual(parseHolds('quotations', '["email","convert","nonsense"]'), ['email']);
        assert.deepEqual(parseHolds('opportunities', '[]'), []);
        assert.deepEqual(parseHolds('leads', 'not json'), ['pdf', 'email', 'convert']);
        assert.deepEqual(parseHolds('products', null), []);
    });
    it('says what is held and why', () => {
        assert.equal(heldText('pending', 'lead', 'convert'), "This lead is waiting for approval, so it can't be converted yet.");
        assert.equal(heldText('needed', 'opportunity', 'closedWon'), 'This opportunity needs approval before it can be closed as won.');
        assert.match(heldText('rejected', 'contact', 'email'), /was rejected, so it can't be emailed to the customer\. Change it/);
    });
});

describe('mayRecall (CRM-736)', () => {
    const recalls = (username: string, automationAdmin: boolean) => mayRecall({ username, automationAdmin }, 'guleshwar', ['admin', 'Shivansh']);

    it('lets the requester and an admin who is not asked take a request back', () => {
        assert.equal(recalls('Guleshwar', false), true);
        assert.equal(recalls('anshul', true), true);
    });

    it('leaves an approver, admin or not, with approve and reject', () => {
        assert.equal(recalls('admin', true), false);
        assert.equal(recalls('shivansh', true), false);
        assert.equal(recalls('mittal', false), false);
    });
});
