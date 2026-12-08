import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DEFAULT_CATEGORIES, DEFAULT_STAGE_SETTINGS, type DefaultOption } from '../form-configs/formConfig.defaults.js';
import { CLOSES_LEAD_META_KEY as LEAD_CLOSES } from '../leads/lead.rating.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { CLOSED_QUOTE_STAGE_RULES, QUOTE_STAGE_RULE_META_KEY as QUOTE_RULE_KEY, QUOTE_STAGE_RULES } from '../quotations/quotation.stageOptions.js';
import {
    CLOSED_LOST_SALES_STAGE,
    CLOSED_WON_SALES_STAGE,
    CLOSES_LEAD_META_KEY,
    CONVERTED_LEAD_STATUS,
    QUOTE_STAGE_RULE_META_KEY,
    stageOutcome,
    stageSettingsIssues,
    STAGE_META_KEY,
} from './core/stageSettings.js';

describe('stage settings core matches the modules', () => {
    it('restates the closing rules of leads, opportunities and quotations', () => {
        assert.equal(CONVERTED_LEAD_STATUS, CONVERTED_STATUS);
        assert.equal(CLOSES_LEAD_META_KEY, LEAD_CLOSES);
        assert.deepEqual([CLOSED_WON_SALES_STAGE, CLOSED_LOST_SALES_STAGE], [...CLOSED_SALES_STAGES]);
        assert.equal(QUOTE_STAGE_RULE_META_KEY, QUOTE_RULE_KEY);
        // A Quote Stage closes exactly when its rule is one of the closed rules.
        for (const rule of QUOTE_STAGE_RULES) {
            const closed = stageOutcome('quotations', { value: rule, meta: { [QUOTE_STAGE_RULE_META_KEY]: rule } }) !== 'open';
            assert.equal(closed, CLOSED_QUOTE_STAGE_RULES.includes(rule), rule);
        }
    });
});

describe('default stage settings', () => {
    it('are valid, on open built-in options only, and the migration sets the same values', () => {
        const migration = readFileSync(path.resolve(import.meta.dirname, '../../../prisma/migrations/20270206090000_stage_settings/migration.sql'), 'utf8');
        const rows = [...migration.matchAll(/\(N'(\w+)', N'([^']+)', N'(\{[^']*\})'\)/g)].map(([, key, value, json]) => `${key}|${value}|${json}`);
        const expected: string[] = [];
        for (const [categoryKey, options] of Object.entries(DEFAULT_STAGE_SETTINGS)) {
            const category = DEFAULT_CATEGORIES.find((c) => c.key === categoryKey);
            assert.ok(category, categoryKey);
            for (const [value, settings] of Object.entries(options)) {
                const option: DefaultOption | undefined = category.options.map((o) => (typeof o === 'string' ? { value: o } : o)).find((o) => o.value === value);
                assert.ok(option, `${categoryKey} ${value}`);
                assert.deepEqual(option.meta?.[STAGE_META_KEY], settings);
                assert.deepEqual(stageSettingsIssues(settings), []);
                const module = categoryKey === 'lead_status' ? 'leads' : categoryKey === 'quote_stage' ? 'quotations' : 'opportunities';
                assert.equal(stageOutcome(module, option), 'open', `${value} is closed`);
                expected.push(`${categoryKey}|${value}|${JSON.stringify(settings)}`);
            }
        }
        assert.deepEqual(rows.sort(), expected.sort());
    });
});
