/**
 * SLA policies (admin plan AUT-04, Jira CRM-437): limits and the fixed parts of the timer. Free of database imports,
 * so the pure core and its tests can read it.
 */

export const MAX_SLA_POLICIES = 50;
/** The longest target: 2,000 business hours. */
export const MAX_TARGET_MINUTES = 120_000;
export const MAX_PAUSE_STATUSES = 20;

/** A warning goes out when this share of a target has run. */
export const SLA_WARN_SHARE = 0.75;

/** The status of a ticket nobody has answered yet (a system option of the Ticket Status dropdown): leaving it is the first response. */
export const SLA_UNANSWERED_STATUS = 'New';

/** The condition field that reads the Contract Type of the organization's running contracts. */
export const SLA_CONTRACT_TYPE_FIELD = 'organizationContractType';

/** Timers one sweep handles at most; the rest wait for the next run. */
export const SLA_SWEEP_BATCH = 200;
/** Open tickets re-matched per transaction after the policies change. */
export const SLA_REAPPLY_BATCH = 100;

export const SLA_CLOCKS = ['response', 'resolve'] as const;
export type SlaClockKey = (typeof SLA_CLOCKS)[number];

export const SLA_CLOCK_LABELS: Readonly<Record<SlaClockKey, string>> = { response: 'First response', resolve: 'Resolution' };
