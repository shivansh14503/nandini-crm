import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ENV } from '../../config/env.js';
import { findSetting } from '../settings/settings.registry.js';
import { ALERT_RULE_LIMITS, ALERT_RULES_SETTING, alertRulesSaveSchema, alertRulesSchema, defaultAlertRules } from './alertRules.setting.js';

describe('security.alertRules setting', () => {
    it('is a Monitoring setting whose built-in rules are the plan’s', () => {
        assert.equal(findSetting('security.alertRules'), ALERT_RULES_SETTING);
        assert.equal(ALERT_RULES_SETTING.area, 'monitoring');
        assert.deepEqual(defaultAlertRules(), {
            failedSignIns: { enabled: true, threshold: 5, windowMinutes: 10 },
            deletes: { enabled: true, threshold: 50, windowMinutes: 10 },
            largeExport: { enabled: true, rows: 1000 },
            recordsOpened: { enabled: true, records: 100, timesUsual: 3 },
            newDevice: { enabled: true },
            adminGranted: { enabled: true },
            virusFound: { enabled: true },
            cooldownMinutes: 60,
            emailAdmins: true,
        });
    });

    it('rules saved before virus scanning (CRM-344) read with the virus found alert on', () => {
        const { virusFound: _dropped, ...saved } = defaultAlertRules();
        assert.deepEqual(alertRulesSchema.parse(saved).virusFound, { enabled: true });
    });

    it('rules saved before the unusual use alerts (CRM-712) read with both as built in', () => {
        const { recordsOpened, newDevice, ...saved } = defaultAlertRules();
        const read = alertRulesSchema.parse(saved);
        assert.deepEqual([read.recordsOpened, read.newDevice], [recordsOpened, newDevice]);
    });

    it('refuses thresholds outside the ranges, failed sign-ins above the sign-in limiter included', () => {
        const ok = (patch: (r: ReturnType<typeof defaultAlertRules>) => void) => {
            const rules = defaultAlertRules();
            patch(rules);
            return alertRulesSaveSchema.safeParse(rules).success;
        };
        assert.equal(ALERT_RULE_LIMITS.failedSignInsThreshold.max, ENV.RATE_LIMIT.LOGIN_MAX);
        assert.equal(ok((r) => (r.failedSignIns.threshold = ENV.RATE_LIMIT.LOGIN_MAX)), true);
        assert.equal(ok((r) => (r.failedSignIns.threshold = ENV.RATE_LIMIT.LOGIN_MAX + 1)), false);
        assert.equal(ok((r) => (r.failedSignIns.threshold = 1)), false);
        assert.equal(ok((r) => (r.deletes.threshold = 4)), false);
        assert.equal(ok((r) => (r.deletes.threshold = 10_001)), false);
        assert.equal(ok((r) => (r.deletes.windowMinutes = 0)), false);
        assert.equal(ok((r) => (r.largeExport.rows = 99)), false);
        assert.equal(ok((r) => (r.largeExport.rows = 1_000_000)), true);
        assert.equal(ok((r) => (r.cooldownMinutes = 4)), false);
        assert.equal(ok((r) => (r.cooldownMinutes = 2.5)), false);
        assert.equal(ok((r) => (r.emailAdmins = false)), true);
        assert.equal(ALERT_RULES_SETTING.saveSchema, alertRulesSaveSchema, 'saves use the strict schema');
    });

    it('a stored threshold above a lowered LOGIN_RATE_LIMIT_MAX reads clamped, keeping the admin’s other choices', () => {
        const stored = defaultAlertRules();
        stored.failedSignIns.threshold = ENV.RATE_LIMIT.LOGIN_MAX + 3;
        stored.deletes.enabled = false;
        stored.emailAdmins = false;
        const parsed = alertRulesSchema.safeParse(JSON.parse(JSON.stringify(stored)));
        assert.equal(parsed.success, true);
        assert.equal(parsed.data?.failedSignIns.threshold, ENV.RATE_LIMIT.LOGIN_MAX);
        assert.equal(parsed.data?.deletes.enabled, false);
        assert.equal(parsed.data?.emailAdmins, false);
        // Still refused on save, and a stored value outside any sane range still fails.
        assert.equal(alertRulesSaveSchema.safeParse(stored).success, false);
        assert.equal(alertRulesSchema.safeParse({ ...stored, failedSignIns: { ...stored.failedSignIns, threshold: 1 } }).success, false);
    });
});
