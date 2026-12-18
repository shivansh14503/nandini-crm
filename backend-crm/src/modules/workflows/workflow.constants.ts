import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { WORKFLOW_USER } from '../audit/auditUsers.js';
import { MASS_MODULE_KEYS, type MassModuleKey } from '../mass-actions/massAction.modules.js';
import type { AuthUser } from '../../types/user.types.js';

/**
 * Workflow rules (admin plan AUT-01, Jira CRM-341): the modules, triggers, actions and limits. Free of database
 * imports, so the pure core and its tests can read it.
 */

/** Modules a workflow can watch: the Mass Update modules (their services make every write, with the record's rules). */
export const WORKFLOW_MODULES = MASS_MODULE_KEYS;
export type WorkflowModule = MassModuleKey;

/**
 * What can set a rule off (CRM-630 added owner changes, lead converted, deleted, restored and the schedule). Record
 * events come from the outbox (F-03); `date` and `schedule` rules from the 15-minute sweep.
 */
export const WORKFLOW_TRIGGERS = ['created', 'updated', 'saved', 'fieldChanged', 'ownerChanged', 'converted', 'deleted', 'restored', 'date', 'schedule'] as const;
export type WorkflowTriggerType = (typeof WORKFLOW_TRIGGERS)[number];

/** Triggers the sweep runs (the rest come from record events). */
export const TIMED_TRIGGERS = ['date', 'schedule'] as const satisfies readonly WorkflowTriggerType[];

/** Modules whose records are converted (Convert Lead). */
export const CONVERT_MODULES = ['leads'] as const;

/** What a rule on a deleted record may do: the record is in the recycle bin, so nothing writes to it or emails from it. */
export const DELETED_RECORD_ACTIONS = ['notify', 'webhook'] as const;

/** How often a scheduled rule runs: the scheduled reports' choices (RPT-04), with their timing rules. */
export { LAST_DAY_OF_MONTH, MAX_MONTH_DAY, SCHEDULE_FREQUENCIES, type ScheduleFrequency, type ScheduleTiming } from '../report-schedules/schedule.core.js';

export const WORKFLOW_ACTIONS = ['setField', 'assign', 'createActivity', 'sendEmail', 'notify', 'webhook'] as const;
export type WorkflowActionType = (typeof WORKFLOW_ACTIONS)[number];

export const DATE_DIRECTIONS = ['before', 'after'] as const;
export type DateDirection = (typeof DATE_DIRECTIONS)[number];

/** Rules per module, actions per rule, fields a "field changed" trigger watches. */
export const MAX_RULES_PER_MODULE = 100;
export const MAX_ACTIONS = 10;
export const MAX_WATCHED_FIELDS = 20;
/** A date rule fires up to this many days before / after its date. */
export const MAX_DATE_OFFSET_DAYS = 365;
/** A workflow's change may set off other rules, at most this many steps deep (the first rule is step 1). */
export const MAX_CHAIN_DEPTH = 3;
export const DEFAULT_DAILY_CAP = 500;
export const MAX_DAILY_CAP = 10_000;
/** Records one date or scheduled rule handles per sweep (the rest wait for the next sweep the same day). */
export const DATE_SWEEP_BATCH = 500;
/** Records a scheduled rule looks at in one day: the first this many that meet its conditions. */
export const SCHEDULE_MAX_RECORDS = 10_000;
/** People a "Notify people" action names directly, and roles. */
export const MAX_NOTIFY_USERS = 50;
export const MAX_NOTIFY_ROLES = 20;
/** An activity a workflow creates is due up to this many days after the run. */
export const MAX_DUE_DAYS = 365;
export const WEBHOOK_TIMEOUT_MS = 10_000;
export const WEBHOOK_URL_MAX = 2000;

/** Every change a workflow makes is this user's (audit `changedBy`); it reads records with full access. */
export const WORKFLOW_ACTOR: AuthUser = { id: 0, username: WORKFLOW_USER, role: SUPER_ADMIN_ROLE };

/** The run log engine name (RuleRun.engine). */
export const WORKFLOW_ENGINE = 'workflow';

export const RUN_OUTCOMES = ['done', 'partial', 'failed', 'capped'] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];
