import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BUILT_IN_RULES, IN_SAVE_RULE_IDS, builtInRule, builtInRuleById, parseBuiltInSettings, renameInBuiltInSettings } from './workflow.builtIn.js';

describe('built-in workflow rules (CRM-642)', () => {
    it('gives every rule its own id that fits WorkflowRule.id', () => {
        assert.equal(new Set(IN_SAVE_RULE_IDS).size, BUILT_IN_RULES.length);
        for (const rule of BUILT_IN_RULES) {
            assert.ok(rule.id.startsWith('builtin-') && rule.id.length <= 50, rule.id);
            assert.ok(rule.name.length <= 120, rule.name);
            assert.equal(builtInRuleById(rule.id), rule);
        }
        assert.equal(builtInRuleById('3f1c'), undefined);
        // Migration 20270412090000 stores these two by id when their old reminder switch was off.
        assert.equal(builtInRule('devProject.testingReminder').id, 'builtin-devproject-testingreminder');
        assert.equal(builtInRule('devProject.overdueReminder').id, 'builtin-devproject-overduereminder');
        // CRM-661: listed under Sub-opportunities, though it moves the opportunity.
        assert.equal(builtInRule('subOpportunity.closeParentWhenBilled').id, 'builtin-subopportunity-closeparentwhenbilled');
        assert.equal(builtInRule('subOpportunity.closeParentWhenBilled').module, 'sub-opportunities');
        // CRM-700: listed there too, though it asks about the opportunity.
        assert.equal(builtInRule('subOpportunity.askDealApproval').module, 'sub-opportunities');
    });

    it('reads stored settings, keeping only the rule\'s own keys in their shape', () => {
        const lead = builtInRule('lead.inProcessOnEdit');
        assert.deepEqual(parseBuiltInSettings(lead, null), {});
        assert.deepEqual(parseBuiltInSettings(lead, 'not json'), {});
        assert.deepEqual(parseBuiltInSettings(lead, JSON.stringify({ status: 'Contacted', other: 'x' })), { status: 'Contacted' });
        assert.deepEqual(parseBuiltInSettings(lead, JSON.stringify({ status: [{ from: 'a', to: 'b' }] })), {});
        const stages = builtInRule('opportunity.quoteStages');
        assert.deepEqual(parseBuiltInSettings(stages, JSON.stringify({ stages: [{ from: 'PO', to: 'Confirmed' }, { from: 1 }, 'x'] })), { stages: [{ from: 'PO', to: 'Confirmed' }] });
        const firstCall = builtInRule('lead.channelFirstCall');
        assert.deepEqual(parseBuiltInSettings(firstCall, JSON.stringify({ minutes: 45 })), { minutes: 45 });
        assert.deepEqual(parseBuiltInSettings(firstCall, JSON.stringify({ minutes: '45' })), {});
        assert.deepEqual(parseBuiltInSettings(firstCall, JSON.stringify({ minutes: 1.5 })), {});
        assert.deepEqual(renameInBuiltInSettings(firstCall, { minutes: 45 }, 'lead_status', '45', 'x'), { minutes: 45 });
    });

    it('renames an option only on the side its dropdown is used', () => {
        const stages = builtInRule('opportunity.quoteStages');
        const settings = { stages: [{ from: 'On Hold', to: 'On Hold' }] };
        assert.deepEqual(renameInBuiltInSettings(stages, settings, 'quote_stage', 'On Hold', 'Paused'), { stages: [{ from: 'On Hold', to: 'Paused' }] });
        assert.deepEqual(renameInBuiltInSettings(stages, settings, 'opportunity_sales_stage', 'On Hold', 'Parked'), { stages: [{ from: 'Parked', to: 'On Hold' }] });
        const lead = builtInRule('lead.inProcessOnEdit');
        assert.deepEqual(renameInBuiltInSettings(lead, { status: 'Contacted' }, 'lead_status', 'Contacted', 'Reached'), { status: 'Reached' });
        assert.deepEqual(renameInBuiltInSettings(lead, { status: 'Contacted' }, 'opportunity_sales_stage', 'Contacted', 'Reached'), { status: 'Contacted' });
    });
});
