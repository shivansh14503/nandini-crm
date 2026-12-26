import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * The security alert rules (admin plan SEC-12, Jira CRM-223; Admin › Audit Log › Alerts › Alert rules): a company setting
 * of the settings registry (Monitoring area; versioned saves, 409 on a stale screen, audited as Configuration).
 * Read by every raise (securityAlert.service.ts), the sweep (securityAlert.sweep.ts) and the call-site signals
 * (securityAlert.signals.ts). Frontend `types/securityAlert.types.ts` (AlertRules, ALERT_RULE_LIMITS) mirrors it.
 */

export interface AlertRules {
    /** N failed sign-ins (wrong password, locked account, unknown username) from one IP in `windowMinutes`. */
    failedSignIns: { enabled: boolean; threshold: number; windowMinutes: number };
    /** N or more records deleted by one person in `windowMinutes`. */
    deletes: { enabled: boolean; threshold: number; windowMinutes: number };
    /** One export (a list screen's Export, or the Audit Log's) of `rows` rows or more. */
    largeExport: { enabled: boolean; rows: number };
    /** One person opened `records` or more in a day, and `timesUsual` times what they usually open (CRM-712). */
    recordsOpened: { enabled: boolean; records: number; timesUsual: number };
    /** A sign-in from a device and an address the person hasn't used before (CRM-712). The person is told whatever this says. */
    newDevice: { enabled: boolean };
    /** Someone gained admin areas (or full admin) they didn't hold. */
    adminGranted: { enabled: boolean };
    /** The virus scanner found a virus in an upload or a stored file (CRM-344). */
    virusFound: { enabled: boolean };
    /**
     * One alert per rule and subject (IP, user…) in this many minutes, or in the rule's window when that is longer (the
     * same events never alert twice).
     */
    cooldownMinutes: number;
    /** Email the alert to every Monitoring admin too (the bell always gets it). */
    emailAdmins: boolean;
}

/**
 * Allowed ranges. Failed sign-ins can't need more attempts than the sign-in limiter lets one IP make in its window
 * (LOGIN_RATE_LIMIT_MAX, 10 unless the server changed it): past that the limiter answers 429 and nothing is counted.
 * That bound is checked on save only: a stored threshold above it (saved while the server allowed more) reads clamped
 * to it, so lowering LOGIN_RATE_LIMIT_MAX never resets the admin's other choices to the built-in rules.
 */
export const ALERT_RULE_LIMITS = {
    failedSignInsThreshold: { min: 2, max: Math.max(2, ENV.RATE_LIMIT.LOGIN_MAX) },
    deletesThreshold: { min: 5, max: 10_000 },
    windowMinutes: { min: 1, max: 1440 },
    exportRows: { min: 100, max: 1_000_000 },
    recordsOpened: { min: 20, max: 100_000 },
    timesUsual: { min: 2, max: 50 },
    cooldownMinutes: { min: 5, max: 1440 },
} as const;

const int = (label: string, range: { min: number; max: number }) =>
    z
        .number({ error: `${label} must be a number.` })
        .int(`${label} must be a whole number.`)
        .min(range.min, `${label} must be at least ${range.min.toLocaleString('en-IN')}.`)
        .max(range.max, `${label} can be at most ${range.max.toLocaleString('en-IN')}.`);

const L = ALERT_RULE_LIMITS;

/** What a stored failed sign-ins threshold may hold whatever the limiter allows today (then clamped to its max). */
const STORED_SIGN_IN_THRESHOLD = { min: L.failedSignInsThreshold.min, max: 10_000 };

const RECORDS_OPENED: AlertRules['recordsOpened'] = { enabled: true, records: 100, timesUsual: 3 };

const rulesSchema = (signInThreshold: z.ZodType<number>) =>
    z.object({
        failedSignIns: z.object({
            enabled: z.boolean(),
            threshold: signInThreshold,
            windowMinutes: int('Failed sign-ins window', L.windowMinutes),
        }),
        deletes: z.object({
            enabled: z.boolean(),
            threshold: int('Deletes', L.deletesThreshold),
            windowMinutes: int('Deletes window', L.windowMinutes),
        }),
        largeExport: z.object({ enabled: z.boolean(), rows: int('Export rows', L.exportRows) }),
        // Rules saved before CRM-712 have neither of these two: as built in.
        recordsOpened: z
            .object({ enabled: z.boolean(), records: int('Records opened', L.recordsOpened), timesUsual: int('Times the usual', L.timesUsual) })
            .default(RECORDS_OPENED),
        newDevice: z.object({ enabled: z.boolean() }).default({ enabled: true }),
        adminGranted: z.object({ enabled: z.boolean() }),
        // Rules saved before CRM-344 have no virusFound: on.
        virusFound: z.object({ enabled: z.boolean() }).default({ enabled: true }),
        cooldownMinutes: int('Cooldown', L.cooldownMinutes),
        emailAdmins: z.boolean(),
    });

/** A save: failed sign-ins at most the sign-in limiter's max (a field error past it). */
export const alertRulesSaveSchema = rulesSchema(int('Failed sign-ins', L.failedSignInsThreshold)) satisfies z.ZodType<AlertRules>;

/**
 * A stored value (every read): a failed sign-ins threshold above today's limiter max is clamped to it instead of failing
 * the whole value, which would bring back the built-in rules (rules and emails the admin turned off).
 */
export const alertRulesSchema = rulesSchema(
    int('Failed sign-ins', STORED_SIGN_IN_THRESHOLD).transform((n) => Math.min(n, L.failedSignInsThreshold.max)),
) satisfies z.ZodType<AlertRules>;

/** The built-in rules: the plan's "5 failed sign-ins from one IP in 10 minutes, over 50 deletes in 10 minutes…". */
export function defaultAlertRules(): AlertRules {
    return {
        failedSignIns: { enabled: true, threshold: Math.min(5, L.failedSignInsThreshold.max), windowMinutes: 10 },
        deletes: { enabled: true, threshold: 50, windowMinutes: 10 },
        largeExport: { enabled: true, rows: 1000 },
        recordsOpened: { ...RECORDS_OPENED },
        newDevice: { enabled: true },
        adminGranted: { enabled: true },
        virusFound: { enabled: true },
        cooldownMinutes: 60,
        emailAdmins: true,
    };
}

export const ALERT_RULES_SETTING = defineSetting<AlertRules>({
    key: 'security.alertRules',
    area: 'monitoring',
    label: 'Security alert rules',
    schema: alertRulesSchema,
    saveSchema: alertRulesSaveSchema,
    defaultValue: defaultAlertRules,
});

/** The rules in force. Never throws: when they can't be read the built-in rules apply (alerts keep working). */
export async function loadAlertRules(): Promise<AlertRules> {
    try {
        return await settingsService.read(ALERT_RULES_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Security alert rules could not be read; using the built-in rules');
        return defaultAlertRules();
    }
}
